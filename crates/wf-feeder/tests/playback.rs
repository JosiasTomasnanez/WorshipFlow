//! El motor y el lector juntos, con archivos FLAC de verdad.

use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use wf_decode::Source;
use wf_encode::FlacWriter;
use wf_engine::{Beat, Engine, Feed, Phase, Rest, Route, Song, When, DECKS};
use wf_feeder::{Feeder, Rings};

const RATE: u32 = 44_100;
const BEAT: i64 = 22_050;
const LENGTH: i64 = BEAT * 4 * 12;
const CAPACITY: usize = 32_768;

/// La memoria compartida, igual que la del navegador.
struct Shared {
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
    fn new(stems: usize) -> Arc<Self> {
        let size = stems * DECKS * CAPACITY * 2;
        let audio = (0..size).map(|_| AtomicU32::new(0)).collect();
        Arc::new(Self { stems, audio, decks: Default::default() })
    }

    fn cell(&self, deck: usize, stem: usize, frame: u64, side: usize) -> &AtomicU32 {
        let ring = (deck * self.stems + stem) * CAPACITY;
        &self.audio[(ring + frame as usize % CAPACITY) * 2 + side]
    }
}

struct AudioSide(Arc<Shared>);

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

struct DiskSide(Arc<Shared>);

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

struct Dice(u32);

impl Dice {
    fn roll(&mut self, below: u32) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 % below
    }
}

/// Ruido con forma de música, a la resolución de un archivo de 16 bits.
fn stem_audio(seed: u32, sign: f32) -> Vec<f32> {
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

fn flac(samples: &[f32]) -> Arc<dyn Source> {
    let frames = samples.len() as u64 / 2;
    let mut writer = FlacWriter::new(Vec::new(), RATE, 2, 16, frames).unwrap();
    writer.write(samples).unwrap();
    Arc::new(writer.finish().unwrap())
}

fn song(stems: usize) -> Song {
    Song {
        stems,
        length: LENGTH,
        beats: (0..LENGTH / BEAT).map(|n| Beat { frame: n * BEAT, downbeat: n % 4 == 0 }).collect(),
        sections: (0..3).map(|n| n * LENGTH / 3).collect(),
    }
}

struct Stage {
    engine: Engine,
    audio: AudioSide,
    disk: DiskSide,
    feeder: Feeder,
}

impl Stage {
    fn new(sources: Vec<Arc<dyn Source>>) -> Self {
        let shared = Shared::new(sources.len());
        let mut engine = Engine::new(RATE, 2, song(sources.len()));
        engine.set_click(0.0, Route::STEREO);
        let feeder = Feeder::open(sources).map_err(|(stem, error)| format!("{stem}: {error}"));
        Self {
            engine,
            audio: AudioSide(shared.clone()),
            disk: DiskSide(shared),
            feeder: feeder.unwrap(),
        }
    }

    /// Un bloque de audio, y lo que el otro hilo llega a hacer mientras tanto.
    fn block(&mut self, steps: usize) -> [f32; 256] {
        let mut out = [0.0; 256];
        self.engine.process(&mut self.audio, &mut out);
        (0..steps).any(|_| !self.feeder.step(&mut self.disk));
        out
    }

    fn blocks(&mut self, count: usize, steps: usize) {
        for _ in 0..count {
            self.block(steps);
        }
    }
}

fn peak(samples: &[f32]) -> f32 {
    samples.iter().fold(0.0, |peak, sample| peak.max(sample.abs()))
}

/// Dieciséis archivos, la mitad con la fase invertida: juntos dan silencio. Si después de un salto
/// una pista quedara corrida aunque sea un cuadro, se oiría.
#[test]
fn sixteen_files_stay_in_sync_through_random_jumps() {
    let sources =
        (0..16).map(|n| flac(&stem_audio(n % 8, if n < 8 { 1.0 } else { -1.0 }))).collect();
    let mut stage = Stage::new(sources);
    stage.blocks(20, 2);
    stage.engine.play(0);

    let mut dice = Dice(31);
    let (mut worst, mut loudest, mut jumps) = (0.0_f32, 0.0_f32, 0);
    for n in 0..12_000 {
        if n % 60 == 0 {
            let when = [When::Now, When::Beat, When::Bar][dice.roll(3) as usize];
            stage.engine.jump(i64::from(dice.roll(LENGTH as u32)), when);
            stage.engine.play(0);
            jumps += 1;
        }
        worst = worst.max(peak(&stage.block(1)));
        loudest = loudest.max(stage.engine.stem_level(3));
    }
    assert_eq!(jumps, 200);
    assert_eq!(stage.engine.status().dropouts, 0);
    assert!(loudest > 0.05, "las pistas estaban calladas");
    assert!(worst < 1e-6, "residuo de {worst}");
}

#[test]
fn what_sounds_is_what_the_file_has_at_that_point() {
    let original = stem_audio(4, 1.0);
    let mut stage = Stage::new(vec![flac(&original)]);
    stage.blocks(20, 2);
    stage.engine.play(0);
    let mut dice = Dice(8);
    let latency = stage.engine.latency();
    for _ in 0..100 {
        stage.engine.jump(i64::from(dice.roll(LENGTH as u32 - 60_000)), When::Now);
        stage.blocks(30, 1);
        let position = stage.engine.status().position as usize - latency;
        let out = stage.block(1);
        let expected = &original[position * 2..(position + 128) * 2];
        for (n, frame) in expected.chunks_exact(2).enumerate() {
            assert_eq!([out[n], out[128 + n]], [frame[0], frame[1]]);
        }
    }
}

#[test]
fn after_a_disk_hiccup_everything_comes_back_in_place() {
    let original = stem_audio(2, 1.0);
    let mut stage = Stage::new(vec![flac(&original)]);
    stage.blocks(20, 2);
    stage.engine.play(0);
    stage.blocks(100, 1);
    // El disco no responde durante un segundo y medio.
    stage.blocks(500, 0);
    assert_eq!(stage.engine.status().dropouts, 1);
    stage.blocks(50, 1);
    assert_eq!(stage.engine.status().dropouts, 1);

    let position = stage.engine.status().position as usize - stage.engine.latency();
    let out = stage.block(1);
    let expected: Vec<f32> = original[position * 2..].chunks(2).take(128).map(|f| f[0]).collect();
    assert_eq!(out[..128], expected);
}

/// Una pista de otro largo, o que deja de poder leerse, no arrastra a las demás.
#[test]
fn a_bad_stem_does_not_take_the_others_down() {
    struct Unplugged(Vec<u8>, Arc<AtomicBool>);
    impl Source for Unplugged {
        fn len(&self) -> u64 {
            self.0.len() as u64
        }
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> std::io::Result<usize> {
            if self.1.load(Ordering::Relaxed) {
                return Err(std::io::Error::other("no responde"));
            }
            self.0.read_at(offset, buf)
        }
    }
    let original = stem_audio(1, 1.0);
    let short = &original[..BEAT as usize * 2 * 6];
    let mut writer = FlacWriter::new(Vec::new(), RATE, 2, 16, LENGTH as u64).unwrap();
    writer.write(&stem_audio(5, 1.0)).unwrap();
    let broken = Arc::new(AtomicBool::new(false));
    let bad = Arc::new(Unplugged(writer.finish().unwrap(), broken.clone()));
    let mut stage = Stage::new(vec![flac(&original), flac(short), bad]);
    stage.blocks(20, 2);
    stage.engine.play(0);
    stage.blocks(100, 1);
    assert!(!stage.feeder.stem_failed(2));
    broken.store(true, Ordering::Relaxed);
    stage.engine.jump(LENGTH / 2, When::Now);
    stage.blocks(400, 1);

    let position = stage.engine.status().position as usize - stage.engine.latency();
    let out = stage.block(1);
    // A esa altura solo queda la primera.
    let expected: Vec<f32> = original[position * 2..].chunks(2).take(128).map(|f| f[0]).collect();
    assert_eq!(out[..128], expected);
    assert_eq!(stage.engine.status().dropouts, 0);
    assert_eq!([0, 1, 2].map(|stem| stage.feeder.stem_failed(stem)), [false, false, true]);
}

#[test]
fn a_file_that_cannot_be_opened_is_named() {
    let good = flac(&stem_audio(0, 1.0));
    let bad: Arc<dyn Source> = Arc::new(b"esto no es audio".repeat(100));
    let error = Feeder::open(vec![good.clone(), good, bad]).err().map(|(stem, _)| stem);
    assert_eq!(error, Some(2));
}

/// Los dos hilos a la vez y a velocidad real, como en vivo.
#[test]
fn two_real_threads_do_not_step_on_each_other() {
    let sources: Vec<_> =
        (0..8).map(|n| flac(&stem_audio(n % 4, if n < 4 { 1.0 } else { -1.0 }))).collect();
    let Stage { mut engine, mut audio, mut disk, mut feeder } = Stage::new(sources);
    let finished = Arc::new(AtomicBool::new(false));
    let stop = finished.clone();
    let reader = std::thread::spawn(move || {
        while !stop.load(Ordering::Relaxed) {
            if !feeder.step(&mut disk) {
                std::thread::sleep(Duration::from_millis(2));
            }
        }
    });

    let mut dice = Dice(77);
    let mut out = [0.0; 256];
    let mut worst = 0.0_f32;
    let mut played = 0;
    let start = Instant::now();
    for block in 0_u32..1400 {
        if block % 100 == 20 {
            engine.jump(i64::from(dice.roll(LENGTH as u32)), When::Now);
            engine.play(0);
        }
        engine.process(&mut audio, &mut out);
        worst = worst.max(peak(&out));
        played += u32::from(engine.status().phase == Phase::Playing);
        let due = Duration::from_secs_f64(f64::from(block * 128) / f64::from(RATE));
        std::thread::sleep(due.saturating_sub(start.elapsed()));
    }
    engine.stop(0, Rest::Start);
    finished.store(true, Ordering::Relaxed);
    reader.join().unwrap();
    assert!(played > 1200);
    assert!(worst < 1e-6, "residuo de {worst}");
}
