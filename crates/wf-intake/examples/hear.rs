//! Lo que se entiende de una pista de click y una de voz guía. Con una sola, si trae las dos cosas, `juntos`.
//! `cargo run --release -p wf-intake --example hear -- <click o -> <guía, - o juntos>`
use std::sync::Arc;

use wf_intake::{keep, FOR_GUIDES};

fn main() {
    const RATE: u32 = 44_100;
    let given = |n: usize| std::env::args().nth(n).unwrap_or("-".into());
    let small = |path: String| {
        if path == "-" || path == "juntos" {
            return Vec::new();
        }
        let audio = Arc::new(std::fs::read(path).expect("no se pudo leer"));
        keep(audio, &mut Vec::new(), RATE, FOR_GUIDES, &mut |_| ()).expect("no entró").small
    };
    let (click, guide) = (small(given(1)), small(given(2)));
    let (pulse, said) = if given(2) == "juntos" {
        wf_listen::guides_together(&click, RATE / FOR_GUIDES)
    } else {
        wf_listen::guides(&click, &guide, RATE / FOR_GUIDES)
    };
    if let Some(pulse) = pulse {
        println!("{:#?} acento: {}", pulse.segments, pulse.downbeat_known);
    }
    for one in said.announcements {
        println!("{:.2} a {:.2}: grupo {}", one.start_seconds, one.end_seconds, one.group);
    }
}
