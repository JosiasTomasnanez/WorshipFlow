//! Cuánto tarda en entrar cada pista. `cargo run --release -p wf-intake --example speed -- <archivos>`
use std::sync::Arc;
use std::time::Instant;

use wf_intake::{keep, FOR_MUSIC, OUTLINE_PER_SECOND};

fn main() {
    for path in std::env::args().skip(1) {
        let audio = Arc::new(std::fs::read(&path).expect("no se pudo leer"));
        for rate in [44_100, 48_000] {
            let mut file = Vec::new();
            let start = Instant::now();
            let kept =
                keep(audio.clone(), &mut file, rate, FOR_MUSIC, &mut |_| ()).expect("no entró");
            let seconds = kept.outline.len() as f64 / f64::from(OUTLINE_PER_SECOND);
            println!(
                "{path} a {rate}: {:.0} veces el tiempo real, de {} a {} MB{}{}",
                seconds / start.elapsed().as_secs_f64(),
                audio.len() / 1_000_000,
                file.len() / 1_000_000,
                if kept.mono { ", un canal" } else { "" },
                if kept.damaged { ", dañada" } else { "" },
            );
        }
    }
}
