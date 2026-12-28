#![allow(dead_code)]

use wf_engine::{Beat, Engine, Feed, Phase, Section, Song, DECKS};

pub const RATE: u32 = 44_100;
/// Lo que dura el fundido de un salto.
pub const FADE: i64 = 441;

/// Qué suena en cada pista, en cada cuadro y de cada lado.
pub type Content = fn(stem: usize, frame: i64, side: usize) -> f32;

#[derive(Default, Clone, Copy)]
struct Deck {
    generation: u32,
    origin: i64,
    filled: u64,
    consumed: u64,
    /// Cuánto falta para que el otro hilo se entere del pedido.
    wait: u32,
}

/// Imita al hilo que lee los archivos, con demoras a elección.
pub struct FakeFeed {
    content: Content,
    stems: usize,
    length: i64,
    /// Bloques de audio que tarda en reaccionar a un pedido.
    pub delay: u32,
    /// Cuadros que logra preparar por bloque de audio. Tocar de corrido consume 128.
    pub speed: u64,
    capacity: u64,
    decks: [Deck; DECKS],
}

impl FakeFeed {
    fn new(content: Content, song: &Song) -> Self {
        Self {
            content,
            stems: song.stems,
            length: song.length,
            delay: 0,
            speed: 8192,
            capacity: 65_536,
            decks: Default::default(),
        }
    }

    /// Lo que hace el otro hilo mientras suena un bloque.
    pub fn work(&mut self) {
        for deck in &mut self.decks {
            if deck.wait > 0 {
                deck.wait -= 1;
            } else if deck.generation > 0 {
                // Si se quedó atrás, retoma donde va la música.
                deck.filled = deck.filled.max(deck.consumed);
                deck.filled = (deck.filled + self.speed).min(deck.consumed + self.capacity);
            }
        }
    }
}

impl Feed for FakeFeed {
    fn request(&mut self, deck: usize, generation: u32, origin: i64) {
        assert_ne!(generation, self.decks[deck].generation);
        self.decks[deck] = Deck { generation, origin, wait: self.delay, ..Deck::default() };
    }

    fn filled(&self, deck: usize, generation: u32) -> u64 {
        let deck = &self.decks[deck];
        if deck.generation == generation && deck.wait == 0 {
            deck.filled
        } else {
            0
        }
    }

    fn read(&mut self, deck: usize, from: u64, out: &mut [f32]) {
        let state = self.decks[deck];
        let frames = out.len() / 2 / self.stems.max(1);
        assert!(from + frames as u64 <= state.filled, "leyó algo que no estaba listo");
        assert!(from >= state.consumed, "leyó algo que ya se pudo haber pisado");
        for (n, sample) in out.iter_mut().enumerate() {
            let (stem, rest) = (n / (frames * 2), n % (frames * 2));
            let frame = state.origin + from as i64 + (rest / 2) as i64;
            let inside = (0..self.length).contains(&frame);
            *sample = if inside { (self.content)(stem, frame, rest % 2) } else { 0.0 };
        }
    }

    fn consumed(&mut self, deck: usize, frames: u64) {
        self.decks[deck].consumed = frames;
    }
}

/// Un motor con su lector de mentira y todo lo que fue sonando.
pub struct Rig {
    pub engine: Engine,
    pub feed: FakeFeed,
    pub left: Vec<f32>,
    pub right: Vec<f32>,
}

impl Rig {
    pub fn new(song: Song, content: Content) -> Self {
        let feed = FakeFeed::new(content, &song);
        let engine = Engine::new(RATE, 2, song);
        Self { engine, feed, left: Vec::new(), right: Vec::new() }
    }

    pub fn block(&mut self) {
        let mut out = [9.0; 256];
        self.engine.process(&mut self.feed, &mut out);
        self.left.extend_from_slice(&out[..128]);
        self.right.extend_from_slice(&out[128..]);
        self.feed.work();
    }

    pub fn blocks(&mut self, count: usize) {
        (0..count).for_each(|_| self.block());
    }

    /// Avanza hasta que se cumpla algo. Falla si no pasa nunca.
    pub fn until(&mut self, mut done: impl FnMut(&Engine) -> bool) {
        for _ in 0..60_000 {
            if done(&self.engine) {
                return;
            }
            self.block();
        }
        panic!("no pasó nunca: {:?}", self.engine.status());
    }

    /// Avanza hasta pasar por un punto de la canción.
    pub fn until_position(&mut self, position: i64) {
        self.until(|engine| {
            let status = engine.status();
            status.phase == Phase::Playing && status.position >= position
        });
    }

    pub fn play(&mut self) {
        self.engine.play(0);
        self.until(|engine| engine.status().phase == Phase::Playing);
    }

    pub fn heard(&self) -> Vec<i64> {
        decode(&self.left)
    }
}

/// Compás de 4 a 120 pulsos por minuto, con secciones de cuatro compases.
pub fn song(stems: usize, bars: i64) -> Song {
    Song {
        stems,
        length: bars * 4 * BEAT,
        beats: (0..bars * 4).map(|n| Beat { frame: n * BEAT, downbeat: n % 4 == 0 }).collect(),
        sections: (0..bars / 4).map(|n| Section::at(n * SECTION)).collect(),
    }
}

pub const BEAT: i64 = 22_050;
pub const BAR: i64 = 4 * BEAT;
pub const SECTION: i64 = 4 * BAR;

/// Cada muestra dice qué cuadro de la canción es: escuchando se sabe dónde está parado el motor.
pub fn frame_number(_: usize, frame: i64, _: usize) -> f32 {
    (frame + 1) as f32 / (1 << 25) as f32
}

/// Lo inverso de [`frame_number`]: el cuadro que sonó, o -1 si hubo silencio.
pub fn decode(samples: &[f32]) -> Vec<i64> {
    samples.iter().map(|sample| (sample * (1 << 25) as f32).round() as i64 - 1).collect()
}

/// Números al azar, siempre los mismos para poder repetir una falla.
pub struct Dice(pub u32);

impl Dice {
    pub fn roll(&mut self, below: u32) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 % below
    }
}

/// Ruido distinto en cada pista y cuadro.
pub fn noise(stem: usize, frame: i64, side: usize) -> f32 {
    let mut hash = (frame as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15)
        ^ (stem as u64 * 2 + side as u64 + 1).wrapping_mul(0xc2b2_ae3d_27d4_eb4f);
    hash ^= hash >> 31;
    hash = hash.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    hash ^= hash >> 29;
    (hash >> 40) as f32 / (1 << 24) as f32 - 0.5
}
