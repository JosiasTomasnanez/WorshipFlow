//! Guarda la canción de ejemplo en FLAC, para escucharla o armar la maqueta.
//!
//!     cargo run --release -p wf-demo --example render -- <carpeta> [--corta]

use std::time::Instant;

use wf_demo::{Demo, SAMPLE_RATE};
use wf_encode::FlacWriter;

fn main() -> std::io::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let folder = args.first().expect("falta la carpeta de destino");
    let demo = Demo::new(args.iter().any(|arg| arg == "--corta"));
    std::fs::create_dir_all(folder)?;
    for (index, name) in demo.stem_ids().enumerate() {
        let start = Instant::now();
        let samples = demo.render(index);
        let made = start.elapsed();
        let mut writer = FlacWriter::new(Vec::new(), SAMPLE_RATE, 2, 16, demo.length() as u64)?;
        writer.write(&samples)?;
        std::fs::write(format!("{folder}/{index:02}-{name}.flac"), writer.finish()?)?;
        println!(
            "{name}: {} ms y {} ms en guardar",
            made.as_millis(),
            (start.elapsed() - made).as_millis()
        );
    }
    Ok(())
}
