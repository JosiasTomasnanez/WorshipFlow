//! El hilo que trabaja por adelantado.
//!
//! Lee los archivos y deja audio listo en los dos platos del motor. Puede atrasarse un segundo sin
//! que se note, porque eso es lo que hay guardado; el hilo de audio, en cambio, no espera a nadie.

use std::sync::Arc;

use wf_decode::{DecodeError, Source, StemReader};
use wf_engine::{DECKS, READY_FRAMES};

/// Cuadros que se preparan por vez. Es lo justo para que un plato pueda empezar a sonar.
pub const CHUNK: usize = READY_FRAMES as usize;

/// La memoria que se comparte con el hilo de audio: un buffer circular por pista y por plato.
pub trait Rings {
    /// Cuadros que entran en cada buffer.
    fn capacity(&self) -> u64;

    /// Lo último que pidió el motor para un plato: número de pedido y cuadro de origen.
    fn wanted(&self, deck: usize) -> (u32, i64);

    /// Cuadros que el motor ya usó, contados desde el origen.
    fn consumed(&self, deck: usize) -> u64;

    /// Guarda audio de una pista (estéreo entrelazado) desde el cuadro `at` contado desde el origen.
    fn write(&mut self, deck: usize, stem: usize, at: u64, samples: &[f32]);

    /// Avisa hasta dónde hay audio, ya guardado en todas las pistas.
    fn publish(&mut self, deck: usize, generation: u32, filled: u64);
}

pub struct Feeder {
    decks: [Deck; DECKS],
    chunk: Vec<f32>,
    /// Pistas que en algún momento no se pudieron leer.
    failed: Vec<bool>,
}

#[derive(Default)]
struct Deck {
    stems: Vec<Stem>,
    generation: u32,
    origin: i64,
    filled: u64,
}

struct Stem {
    reader: StemReader,
    /// Dónde termina la pista. Se aprende al llegar si el archivo no lo dice.
    end: Option<u64>,
}

impl Feeder {
    /// Abre todas las pistas. El error indica cuál falló.
    pub fn open(sources: Vec<Arc<dyn Source>>) -> Result<Self, (usize, DecodeError)> {
        let mut decks: [Deck; DECKS] = Default::default();
        let mut failed = Vec::new();
        for (index, source) in sources.into_iter().enumerate() {
            let first = StemReader::open(source).map_err(|error| (index, error))?;
            for deck in &mut decks {
                let reader = first.reopen().map_err(|error| (index, error))?;
                deck.stems.push(Stem { end: reader.info().frames, reader });
            }
            failed.push(false);
        }
        Ok(Self { decks, chunk: vec![0.0; CHUNK * 2], failed })
    }

    pub fn stem_failed(&self, stem: usize) -> bool {
        self.failed.get(stem).copied().unwrap_or(false)
    }

    /// Hace una porción chica de trabajo, para poder enterarse enseguida de un pedido nuevo.
    /// Devuelve `false` si está todo lleno.
    pub fn step(&mut self, rings: &mut impl Rings) -> bool {
        for (index, deck) in self.decks.iter_mut().enumerate() {
            let (generation, origin) = rings.wanted(index);
            if generation != deck.generation {
                (deck.generation, deck.origin, deck.filled) = (generation, origin, 0);
                rings.publish(index, generation, 0);
            }
        }
        // Primero el que tiene menos: el que se está por usar nunca espera a que el otro se llene.
        let emptiest = self
            .decks
            .iter()
            .enumerate()
            .filter(|(_, deck)| deck.generation > 0)
            .map(|(index, deck)| (deck.filled.saturating_sub(rings.consumed(index)), index))
            .min();
        match emptiest {
            Some((buffered, index)) if buffered + CHUNK as u64 <= rings.capacity() => {
                self.fill(index, rings);
                true
            }
            _ => false,
        }
    }

    fn fill(&mut self, index: usize, rings: &mut impl Rings) {
        let deck = &mut self.decks[index];
        // Si se quedó atrás, lo que ya pasó no sirve: retoma donde va la música.
        deck.filled = deck.filled.max(rings.consumed(index));
        let from = deck.origin + deck.filled as i64;
        for (number, stem) in deck.stems.iter_mut().enumerate() {
            if stem.read_at(from, &mut self.chunk).is_err() {
                self.failed[number] = true;
            }
            rings.write(index, number, deck.filled, &self.chunk);
        }
        deck.filled += CHUNK as u64;
        rings.publish(index, deck.generation, deck.filled);
    }
}

impl Stem {
    /// Llena `out` con lo que suena desde `from`. Antes del comienzo, después del final y donde no
    /// se pueda leer va silencio.
    fn read_at(&mut self, from: i64, out: &mut [f32]) -> Result<(), DecodeError> {
        let before = from.saturating_neg().clamp(0, (out.len() / 2) as i64) as usize;
        let (silence, music) = out.split_at_mut(before * 2);
        silence.fill(0.0);
        let start = from.max(0) as u64;
        if music.is_empty() || self.end.is_some_and(|end| start >= end) {
            music.fill(0.0);
            return Ok(());
        }
        let mut read = || {
            if self.reader.position() != start {
                self.reader.seek(start)?;
            }
            self.reader.read(music)
        };
        let result = read();
        let got = *result.as_ref().unwrap_or(&0);
        music[got * 2..].fill(0.0);
        if result.is_ok() && got * 2 < music.len() {
            self.end = Some(start + got as u64);
        }
        result.map(|_| ())
    }
}
