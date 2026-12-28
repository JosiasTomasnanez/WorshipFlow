//! Separa una canción y dice cuánto tarda. Deja cada parte en la carpeta que se le diga.
//!
//! `cargo run --release -p wf-split --example split <canción> <carpeta>`

use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Instant;

use wf_decode::Source;
use wf_split::{hear, looks, share, Net, PARTS};

const MODEL: &str =
    concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/web/src/audio/wasm/split-net.bin");

fn main() {
    let mut arguments = std::env::args().skip(1);
    let (Some(song), Some(folder)) = (arguments.next(), arguments.next()) else {
        eprintln!("Faltan la canción y la carpeta.");
        return;
    };
    let song: Arc<dyn Source> = Arc::new(fs::read(song).expect("se puede leer"));
    let model = fs::read(MODEL).expect("falta `npm run wasm`");
    let net = Net::open(&model).expect("el modelo está sano");
    let start = Instant::now();
    let count = looks(song.clone()).expect("se puede escuchar").len();
    let next = AtomicUsize::new(0);
    let notes = Mutex::new(vec![Vec::new(); count]);
    let hands = thread::available_parallelism().map_or(1, |cores| cores.get());
    thread::scope(|scope| {
        for _ in 0..hands {
            scope.spawn(|| loop {
                let which = next.fetch_add(1, Ordering::Relaxed);
                if which >= count {
                    break;
                }
                let mut heard = Vec::new();
                hear(song.clone(), &net, which, &mut heard, &mut |_| {})
                    .expect("se puede escuchar");
                notes.lock().expect("nadie falló")[which] = heard;
            });
        }
    });
    println!("escuchar: {:.1} s, {count} miradas", start.elapsed().as_secs_f32());
    let notes = notes.into_inner().expect("nadie falló").into_iter();
    let notes: Vec<Arc<dyn Source>> = notes.map(|one| Arc::new(one) as Arc<dyn Source>).collect();
    let mut files: [Vec<u8>; PARTS] = Default::default();
    let shared = share(song, &notes, files.each_mut(), &mut |_| {}).expect("se reparte");
    println!("todo: {:.1} s, {} cuadros", start.elapsed().as_secs_f32(), shared.frames);
    for ((name, file), part) in
        ["voice", "drums", "bass", "rest"].iter().zip(&files).zip(&shared.parts)
    {
        println!("  {name}: pico {:.3}, {} KB", part.peak, file.len() / 1024);
        fs::write(format!("{folder}/{name}.flac"), file).expect("se puede guardar");
    }
}
