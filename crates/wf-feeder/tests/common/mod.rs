//! El motor y el lector compartiendo memoria, como en el navegador.
#![allow(dead_code, reason = "cada archivo de pruebas usa una parte")]

use std::sync::atomic::{AtomicI64, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

use wf_decode::Source;
use wf_encode::FlacWriter;
use wf_engine::{Beat, Engine, Feed, Route, Section, Song, DECKS};
use wf_feeder::{Feeder, Order, Rings};

pub const RATE: u32 = 44_100;
pub const BEAT: i64 = 22_050;
pub const LENGTH: i64 = BEAT * 4 * 12;
pub const CAPACITY: usize = 32_768;

/// La memoria compartida, igual que la del navegador.
pub struct Shared {
    stems: usize,
    audio: Vec<AtomicU32>,
    decks: [Counters; DECKS],
}

#[derive(Default)]
struct Counters {
    wanted: AtomicU32,
    origin: AtomicI64,
    ready: AtomicU32,
    filled: AtomicU64,
    consumed: AtomicU64,
}

impl Shared {
    pub fn new(stems: usize) -> Arc<Self> {
        let size = stems * DECKS * CAPACITY * 2;
        let audio = (0..size).map(|_| AtomicU32::new(0)).collect();
        Arc::new(Self { stems, audio, decks: Default::default() })
    }

    fn cell(&self, deck: usize, stem: usize, frame: u64, side: usize) -> &AtomicU32 {
        let ring = (deck * self.stems + stem) * CAPACITY;
        &self.audio[(ring + frame as usize % CAPACITY) * 2 + side]
    }
}

pub struct AudioSide(pub Arc<Shared>);

impl Feed for AudioSide {
    fn request(&mut self, deck: usize, generation: u32, origin: i64) {
        let deck = &self.0.decks[deck];
        deck.consumed.store(0, Ordering::SeqCst);
        deck.origin.store(origin, Ordering::SeqCst);
        deck.wanted.store(generation, Ordering::SeqCst);
    }

    fn filled(&self, deck: usize, generation: u32) -> u64 {
        let deck = &self.0.decks[deck];
        if deck.ready.load(Ordering::SeqCst) == generation {
            deck.filled.load(Ordering::SeqCst)
        } else {
            0
        }
    }

    fn read(&mut self, deck: usize, from: u64, out: &mut [f32]) {
        let frames = out.len() / 2 / self.0.stems;
        for (n, sample) in out.iter_mut().enumerate() {
            let (stem, rest) = (n / (frames * 2), n % (frames * 2));
            let cell = self.0.cell(deck, stem, from + rest as u64 / 2, rest % 2);
            *sample = f32::from_bits(cell.load(Ordering::Relaxed));
        }
    }

    fn consumed(&mut self, deck: usize, frames: u64) {
        self.0.decks[deck].consumed.store(frames, Ordering::SeqCst);
    }
}

pub struct DiskSide(pub Arc<Shared>);

impl Rings for DiskSide {
    fn capacity(&self) -> u64 {
        CAPACITY as u64
    }

    fn wanted(&self, deck: usize) -> (u32, i64) {
        let deck = &self.0.decks[deck];
        (deck.wanted.load(Ordering::SeqCst), deck.origin.load(Ordering::SeqCst))
    }

    fn consumed(&self, deck: usize) -> u64 {
        self.0.decks[deck].consumed.load(Ordering::SeqCst)
    }

    fn write(&mut self, deck: usize, stem: usize, at: u64, samples: &[f32]) {
        for (n, sample) in samples.iter().enumerate() {
            let cell = self.0.cell(deck, stem, at + n as u64 / 2, n % 2);
            cell.store(sample.to_bits(), Ordering::Relaxed);
        }
    }

    fn publish(&mut self, deck: usize, generation: u32, filled: u64) {
        let deck = &self.0.decks[deck];
        deck.filled.store(filled, Ordering::SeqCst);
        deck.ready.store(generation, Ordering::SeqCst);
    }
}

pub struct Dice(pub u32);

impl Dice {
    pub fn roll(&mut self, below: u32) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 % below
    }
}

/// Ruido con forma de música, a la resolución de un archivo de 16 bits.
pub fn stem_audio(seed: u32, sign: f32) -> Vec<f32> {
    let mut dice = Dice(seed * 7717 + 1);
    (0..LENGTH * 2)
        .map(|n| {
            let t = (n / 2) as f32 / RATE as f32;
            let tone = (t * (110.0 * (seed + 1) as f32) * std::f32::consts::TAU).sin();
            let noise = dice.roll(2000) as f32 / 1000.0 - 1.0;
            sign * ((0.06 * tone + 0.03 * noise) * 32768.0).round() / 32768.0
        })
        .collect()
}

pub fn flac(samples: &[f32]) -> Arc<dyn Source> {
    let frames = samples.len() as u64 / 2;
    let mut writer = FlacWriter::new(Vec::new(), RATE, 2, 16, frames).unwrap();
    writer.write(samples).unwrap();
    Arc::new(writer.finish().unwrap())
}

pub fn song(stems: usize) -> Song {
    Song {
        stems,
        length: LENGTH,
        beats: (0..LENGTH / BEAT).map(|n| Beat { frame: n * BEAT, downbeat: n % 4 == 0 }).collect(),
        sections: (0..3).map(|n| Section::at(n * LENGTH / 3)).collect(),
    }
}

pub struct Stage {
    pub engine: Engine,
    pub audio: AudioSide,
    pub disk: DiskSide,
    pub feeder: Feeder,
}

impl Stage {
    /// La canción como se grabó.
    pub fn new(sources: Vec<Arc<dyn Source>>) -> Self {
        let recorded = song(sources.len());
        Self::arranged(sources, recorded, Order::default())
    }

    pub fn arranged(sources: Vec<Arc<dyn Source>>, song: Song, order: Order) -> Self {
        let shared = Shared::new(sources.len());
        let mut engine = Engine::new(RATE, 2, song);
        engine.set_click(0.0, Route::STEREO);
        let feeder =
            Feeder::open(sources, order).map_err(|(stem, error)| format!("{stem}: {error}"));
        Self {
            engine,
            audio: AudioSide(shared.clone()),
            disk: DiskSide(shared),
            feeder: feeder.unwrap(),
        }
    }

    /// Un bloque de audio, y lo que el otro hilo llega a hacer mientras tanto.
    pub fn block(&mut self, steps: usize) -> [f32; 256] {
        let mut out = [0.0; 256];
        self.engine.process(&mut self.audio, &mut out);
        (0..steps).any(|_| !self.feeder.step(&mut self.disk));
        out
    }

    pub fn blocks(&mut self, count: usize, steps: usize) {
        for _ in 0..count {
            self.block(steps);
        }
    }
}

pub fn peak(samples: &[f32]) -> f32 {
    samples.iter().fold(0.0, |peak, sample| peak.max(sample.abs()))
}
