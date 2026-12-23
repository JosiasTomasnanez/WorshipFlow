//! El hilo que trabaja por adelantado.
//!
//! Lee los archivos y deja audio listo en los dos platos del motor. Puede atrasarse un segundo sin
//! que se note, porque eso es lo que hay guardado; el hilo de audio, en cambio, no espera a nadie.

mod order;

use std::sync::Arc;

use wf_decode::{DecodeError, Source, StemReader};
use wf_engine::{DECKS, READY_FRAMES};

use crate::order::Piece;
pub use crate::order::{Cut, Order};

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
    order: Order,
    chunk: Vec<f32>,
    /// Pistas que en algún momento no se pudieron leer, enteras o en parte.
    failed: Vec<bool>,
}

#[derive(Default)]
struct Deck {
    /// `None` si la pista no se pudo abrir: en su lugar hay silencio.
    stems: Vec<Option<Stem>>,
    generation: u32,
    origin: i64,
    filled: u64,
}

struct Stem {
    reader: StemReader,
    /// Dónde termina la pista. Se aprende al llegar si el archivo no lo dice.
    end: Option<u64>,
    /// Cuánto dura el cruce entre dos partes, en cuadros.
    fade: i64,
    /// Corte que ya está cruzado en `mix`.
    seam: Option<usize>,
    mix: Vec<f32>,
    incoming: Vec<f32>,
}

impl Feeder {
    /// Abre todas las pistas, para tocarlas en ese orden. El error indica cuál falló.
    pub fn open(sources: Vec<Arc<dyn Source>>, order: Order) -> Result<Self, (usize, DecodeError)> {
        let mut feeder = Self::empty(order);
        for (index, source) in sources.into_iter().enumerate() {
            feeder.add(source).map_err(|error| (index, error))?;
        }
        Ok(feeder)
    }

    /// Lo mismo, pero sin las que no se puedan abrir: van en silencio, y con las demás se toca igual.
    pub fn open_what_works(sources: Vec<Arc<dyn Source>>, order: Order) -> Self {
        let mut feeder = Self::empty(order);
        for source in sources {
            if feeder.add(source).is_err() {
                feeder.decks.iter_mut().for_each(|deck| deck.stems.push(None));
                feeder.failed.push(true);
            }
        }
        feeder
    }

    fn empty(order: Order) -> Self {
        Self { decks: Default::default(), order, chunk: vec![0.0; CHUNK * 2], failed: Vec::new() }
    }

    fn add(&mut self, source: Arc<dyn Source>) -> Result<(), DecodeError> {
        let first = StemReader::open(source)?;
        let readers = [first.reopen()?, first];
        for (deck, reader) in self.decks.iter_mut().zip(readers) {
            deck.stems.push(Some(Stem::new(reader)));
        }
        self.failed.push(false);
        Ok(())
    }

    pub fn stem_failed(&self, stem: usize) -> bool {
        self.failed.get(stem).copied().unwrap_or(false)
    }

    /// La primera pista que no está entera, como la dejó la app al guardarla.
    pub fn first_broken(&self) -> Option<usize> {
        let broken =
            |stem: &Option<Stem>| !stem.as_ref().is_some_and(|stem| stem.reader.is_whole());
        self.decks[0].stems.iter().position(broken)
    }

    /// Hace una porción chica de trabajo, para poder enterarse enseguida de un pedido nuevo.
    /// Devuelve `false` si está todo lleno.
    pub fn step(&mut self, rings: &mut impl Rings) -> bool {
        for (index, deck) in self.decks.iter_mut().enumerate() {
            let (generation, origin) = rings.wanted(index);
            // No hace falta avisar que todavía no hay nada: el motor no mira lo que había para otro
            // pedido. Así, si este lector reemplaza a uno que se cayó, lo que aquel dejó listo sirve.
            if generation != deck.generation {
                (deck.generation, deck.origin, deck.filled) = (generation, origin, 0);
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
            match stem {
                Some(stem) => {
                    let read = stem.read_at(&self.order, from, &mut self.chunk);
                    self.failed[number] |= read.is_err() || stem.reader.damaged();
                }
                None => self.chunk.fill(0.0),
            }
            rings.write(index, number, deck.filled, &self.chunk);
        }
        deck.filled += CHUNK as u64;
        rings.publish(index, deck.generation, deck.filled);
    }
}

impl Stem {
    fn new(reader: StemReader) -> Self {
        let info = reader.info();
        Self {
            reader,
            end: info.frames,
            // Diez milisegundos, igual que los saltos del motor.
            fade: i64::from(info.sample_rate / 100).max(1),
            seam: None,
            mix: Vec::new(),
            incoming: Vec::new(),
        }
    }

    /// Llena `out` con lo que suena desde el cuadro `from` de la canción armada. Donde no se pueda
    /// leer va silencio, y sigue con lo que viene.
    fn read_at(&mut self, order: &Order, from: i64, out: &mut [f32]) -> Result<(), DecodeError> {
        let (mut at, mut result) = (from, Ok(()));
        let mut rest = &mut *out;
        while rest.len() > 1 {
            let (piece, until) = order.piece(at, self.fade);
            let left = until.saturating_sub(at);
            let frames = left.min(rest.len() as i64 / 2);
            let (part, after) = std::mem::take(&mut rest).split_at_mut(frames as usize * 2);
            let read = match piece {
                Piece::Silence => {
                    part.fill(0.0);
                    Ok(())
                }
                Piece::Recorded(shift) => self.recorded(at + shift, part),
                Piece::Seam(cut) => {
                    let read = self.join(order, cut);
                    let from = self.mix.len() - left as usize * 2;
                    part.copy_from_slice(&self.mix[from..from + part.len()]);
                    read
                }
            };
            result = result.and(read);
            at += frames;
            rest = after;
        }
        order.fade_out(from, out);
        result
    }

    /// Prepara entero el cruce entre lo que termina en un corte y lo que empieza ahí. Primero lee lo
    /// que termina, que es donde estaba el lector, y queda listo para seguir con lo nuevo.
    fn join(&mut self, order: &Order, cut: usize) -> Result<(), DecodeError> {
        if self.seam == Some(cut) {
            return Ok(());
        }
        let start = order.seam_start(cut, self.fade);
        let samples = (order.cuts[cut].at - start) as usize * 2;
        let (mut mix, mut incoming) =
            (std::mem::take(&mut self.mix), std::mem::take(&mut self.incoming));
        mix.resize(samples, 0.0);
        incoming.resize(samples, 0.0);
        let leaving = match cut.checked_sub(1) {
            Some(before) => self.recorded(start + order.cuts[before].shift(), &mut mix),
            None => {
                mix.fill(0.0);
                Ok(())
            }
        };
        let arriving = self.recorded(start + order.cuts[cut].shift(), &mut incoming);
        let frames = mix.chunks_exact_mut(2).zip(incoming.chunks_exact(2));
        for (n, (old, new)) in frames.enumerate() {
            let turn = (n as f32 + 0.5) / (samples / 2) as f32 * std::f32::consts::FRAC_PI_2;
            let (up, down) = turn.sin_cos();
            old[0] = old[0] * down + new[0] * up;
            old[1] = old[1] * down + new[1] * up;
        }
        (self.mix, self.incoming, self.seam) = (mix, incoming, Some(cut));
        leaving.and(arriving)
    }

    /// Lo que hay en el archivo desde `from`. Antes del comienzo y después del final es silencio.
    fn recorded(&mut self, from: i64, out: &mut [f32]) -> Result<(), DecodeError> {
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
