//! Separa una canción y dice cuánto tarda. Deja cada parte en la carpeta que se le diga.
//!
//! `cargo run --release -p wf-split --example split <canción> <carpeta>`

use std::fs;
use std::sync::Arc;
use std::time::Instant;

use wf_decode::Source;
use wf_split::{hear, share, Net};

const MODELS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/web/src/audio/wasm/split-");

fn main() {
    let mut arguments = std::env::args().skip(1);
    let (Some(song), Some(folder)) = (arguments.next(), arguments.next()) else {
        eprintln!("Faltan la canción y la carpeta.");
        return;
    };
    let song: Arc<dyn Source> = Arc::new(fs::read(song).expect("se puede leer"));
    let names = ["voice", "drums", "bass", "rest"];
    let start = Instant::now();
    let notes: Vec<Arc<dyn Source>> = names
        .iter()
        .map(|name| {
            let model = fs::read(format!("{MODELS}{name}.bin")).expect("falta `npm run wasm`");
            let net = Net::open(&model).expect("el modelo está sano");
            let mut notes = Vec::new();
            hear(song.clone(), &net, &mut notes, 0, &mut |_| {}).expect("se puede escuchar");
            println!("{name}: {:.1} s", start.elapsed().as_secs_f32());
            Arc::new(notes) as Arc<dyn Source>
        })
        .collect();
    let mut files = vec![Vec::new(); names.len()];
    let shared = share(song, &notes, files.iter_mut().collect(), &mut |_| {}).expect("se reparte");
    println!("todo: {:.1} s, {} cuadros", start.elapsed().as_secs_f32(), shared.frames);
    for ((name, file), part) in names.iter().zip(&files).zip(&shared.parts) {
        println!("  {name}: pico {:.2}, {} KB", part.peak, file.len() / 1024);
        fs::write(format!("{folder}/{name}.flac"), file).expect("se puede guardar");
    }
}
