//! Lo que se entiende de una pista de click y una de voz guía.
//! `cargo run --release -p wf-intake --example hear -- <click o -> <guía o ->`
use std::sync::Arc;

use wf_intake::{keep, listen, FOR_GUIDES};

fn main() {
    const RATE: u32 = 44_100;
    let [click, guide] = [1, 2].map(|n| match std::env::args().nth(n).as_deref() {
        None | Some("-") => Vec::new(),
        Some(path) => {
            let audio = Arc::new(std::fs::read(path).expect("no se pudo leer"));
            keep(audio, &mut Vec::new(), RATE, FOR_GUIDES, &mut |_| ()).expect("no entró").small
        }
    });
    let heard = listen::guides(&click, &guide, RATE / FOR_GUIDES);
    if let Some(click) = heard.click {
        println!("{:?} {:?} acento: {}", click.segments, click.warnings, click.downbeat_known);
    }
    if let Some(guide) = heard.guide {
        for (n, group) in guide.groups.iter().enumerate() {
            println!(
                "grupo {n}: {:?} x{} desde {:.2}",
                group.labels, group.occurrences, group.first_start_seconds
            );
        }
        for one in &guide.announcements {
            println!("{:.2} a {:.2}: grupo {}", one.start_seconds, one.end_seconds, one.group);
        }
    }
}
