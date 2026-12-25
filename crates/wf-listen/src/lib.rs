//! Escucha una canción y dice a qué tempo va, en qué compás, en qué tono y qué anuncia la voz guía.
//!
//! Todo llega en un canal y achicado: con unas 15.000 muestras por segundo alcanza para el click y la voz, y con
//! 11.000 para lo demás. Lo que no se puede saber se dice: la pantalla después lo pregunta.

mod bars;
mod click;
mod guide;
mod hits;
mod key;
mod spectrum;
mod tempo;
#[cfg(test)]
mod testing;

pub use bars::Segment;
pub use guide::{Announcement, Guide};
pub use key::Key;
use serde::Serialize;

/// El pulso de la canción.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pulse {
    /// Los tramos, en orden. Cada uno llega hasta donde empieza el próximo.
    pub segments: Vec<Segment>,
    /// Cuántos golpes se escucharon. Con pocos, puede ser cualquier cosa.
    pub beat_count: usize,
    /// Se sabe cuál es el uno. Si no, es una suposición.
    pub downbeat_known: bool,
}

/// El tempo, el compás y dónde cae el uno, por la pista del click.
pub fn click(sound: &[f32], rate: u32) -> Option<Pulse> {
    click::pulse(&click::ticks(sound, rate), &[])
}

/// El click y la voz guía. Un click que suena siempre igual no dice cuál es el uno: lo dice la voz, que anuncia
/// cada parte justo antes de que empiece.
pub fn guides(click: &[f32], voice: &[f32], rate: u32) -> (Option<Pulse>, Guide) {
    let guide = guide::listen(voice, rate, &[]);
    (click::pulse(&click::ticks(click, rate), &spoken(&guide)), guide)
}

/// Lo mismo, cuando vienen en una sola pista.
pub fn guides_together(both: &[f32], rate: u32) -> (Option<Pulse>, Guide) {
    let ticks = click::ticks(both, rate);
    let guide = guide::listen(both, rate, &click::covered(both, rate, &ticks));
    (click::pulse(&ticks, &spoken(&guide)), guide)
}

fn spoken(guide: &Guide) -> Vec<(f64, f64)> {
    guide.announcements.iter().map(|one| (one.start_seconds, one.end_seconds)).collect()
}

/// El tempo de una canción sin click, por lo que toca la banda. Cuál es el uno es siempre una suposición.
pub fn tempo(band: &[f32], rate: u32) -> Pulse {
    tempo::listen(band, rate)
}

/// El tono, por los instrumentos que dan notas.
pub fn key(harmony: &[f32], rate: u32) -> Key {
    key::listen(harmony, rate)
}
