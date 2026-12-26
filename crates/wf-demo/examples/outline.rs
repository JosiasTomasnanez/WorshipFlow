//! Actualiza el dibujo de la canción de ejemplo. Hace falta cuando cambia el sintetizador.
//!
//!     cargo run --release -p wf-demo --example outline > crates/wf-demo/wave.json

use wf_demo::{Demo, OUTLINE_PER_BAR};

fn main() {
    println!("[");
    let outline = Demo::new(false).outline();
    let bars: Vec<_> = outline
        .chunks(OUTLINE_PER_BAR)
        .map(|bar| format!("  {}", bar.iter().map(u8::to_string).collect::<Vec<_>>().join(", ")))
        .collect();
    println!("{}\n]", bars.join(",\n"));
}
