//! Cuánto trabajo da mezclar. `cargo run --release -p wf-engine --example speed`
use std::hint::black_box;
use std::time::Instant;

use wf_engine::{Beat, Engine, Feed, Rest, Section, Song, When};

const RATE: u32 = 44_100;

/// Siempre tiene audio listo.
struct Ready(Vec<f32>);

impl Feed for Ready {
    fn request(&mut self, _: usize, _: u32, _: i64) {}
    fn filled(&self, _: usize, _: u32) -> u64 {
        u64::MAX
    }
    fn read(&mut self, _: usize, _: u64, out: &mut [f32]) {
        out.copy_from_slice(&self.0[..out.len()]);
    }
    fn consumed(&mut self, _: usize, _: u64) {}
}

fn main() {
    for stems in [8, 16, 32] {
        let song = Song {
            stems,
            length: i64::from(RATE) * 600,
            beats: (0..1200).map(|n| Beat { frame: n * 22_050, downbeat: n % 4 == 0 }).collect(),
            sections: vec![Section::at(0)],
        };
        let noise = (0..stems * 256).map(|n| ((n * 7919) % 2000) as f32 / 20_000.0 - 0.05);
        let mut feed = Ready(noise.collect());
        let mut engine = Engine::new(RATE, 2, song);
        let mut out = [0.0; 256];
        engine.play(0);

        let blocks = RATE * 60 / 128;
        let mut worst = 0.0_f64;
        let start = Instant::now();
        for n in 0..blocks {
            if n % 100 == 0 {
                engine.jump(i64::from(n) * 100, When::Now);
            }
            let block = Instant::now();
            engine.process(&mut feed, black_box(&mut out));
            worst = worst.max(block.elapsed().as_secs_f64());
        }
        let speed = 60.0 / start.elapsed().as_secs_f64();
        engine.stop(0, Rest::Start);
        println!(
            "{stems} pistas: {speed:.0} veces el tiempo real; el peor bloque, {:.0} µs de {:.0}",
            worst * 1e6,
            128e6 / f64::from(RATE)
        );
    }
}
