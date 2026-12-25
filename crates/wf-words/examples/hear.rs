//! Dice qué parte nombra cada archivo de sonido crudo de una carpeta, como si fueran de una misma canción. Los que
//! se llaman igual hasta el último «_» son la misma frase, dicha varias veces.
//! `cargo run --release -p wf-words --example hear -- words.pack 16000 frases/*.f32`
use std::collections::BTreeMap;
use std::time::Instant;

use wf_words::Words;

fn main() {
    let mut args = std::env::args().skip(1);
    let words = Words::open(&std::fs::read(args.next().unwrap()).unwrap()).unwrap();
    let rate: u32 = args.next().unwrap().parse().unwrap();
    let mut sound = Vec::new();
    let mut groups: BTreeMap<String, Vec<(f64, f64)>> = BTreeMap::new();
    for file in args {
        let start = sound.len() as f64 / f64::from(rate);
        let bytes = std::fs::read(&file).unwrap();
        sound.extend(bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])));
        let end = sound.len() as f64 / f64::from(rate);
        let name = file.rsplit('/').next().unwrap().rsplit_once('_').unwrap().0.to_string();
        groups.entry(name).or_default().push((start, end));
    }
    let said: Vec<_> = groups.values().cloned().collect();
    let begun = Instant::now();
    let names = words.name(&sound, rate, &said, |_| ());
    eprintln!("{} frases en {:.1} s", said.len(), begun.elapsed().as_secs_f32());
    for (name, part) in groups.keys().zip(names) {
        println!("{name}\t{}", part.unwrap_or("?".into()));
    }
}
