//! Cuánto tardan guardar, leer y saltar. `cargo run --release -p wf-encode --example speed`
use std::hint::black_box;
use std::sync::Arc;
use std::time::Instant;

use wf_decode::StemReader;
use wf_encode::FlacWriter;

const RATE: usize = 44_100;
const SECONDS: usize = 300;

fn main() {
    let mut noise = 1_u32;
    let samples: Vec<f32> = (0..RATE * SECONDS * 2)
        .map(|n| {
            noise ^= noise << 13;
            noise ^= noise >> 17;
            noise ^= noise << 5;
            let t = (n / 2) as f32 / RATE as f32;
            0.4 * (t * 220.0 * std::f32::consts::TAU).sin()
                + 0.05 * (noise as f32 / u32::MAX as f32 - 0.5)
        })
        .collect();

    let start = Instant::now();
    let frames = (samples.len() / 2) as u64;
    let mut writer = FlacWriter::new(Vec::new(), RATE as u32, 2, 16, frames).unwrap();
    writer.write(&samples).unwrap();
    let bytes = writer.finish().unwrap();
    let speed = SECONDS as f64 / start.elapsed().as_secs_f64();
    println!("guardar: {speed:.0} veces el tiempo real, {} MB", bytes.len() / 1_000_000);

    let mut reader = StemReader::open(Arc::new(bytes)).unwrap();
    let mut chunk = vec![0.0; 8192];
    let start = Instant::now();
    while reader.read(&mut chunk).unwrap() > 0 {
        black_box(&chunk);
    }
    println!("leer: {:.0} veces el tiempo real", SECONDS as f64 / start.elapsed().as_secs_f64());

    let mut times: Vec<f64> = (0..500_u64)
        .map(|n| {
            let start = Instant::now();
            reader.seek(n * 7_919_317 % frames).unwrap();
            reader.read(&mut chunk).unwrap();
            start.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    times.sort_by(f64::total_cmp);
    println!("saltar: {:.2} ms típico, {:.2} ms el peor", times[250], times[499]);
}
