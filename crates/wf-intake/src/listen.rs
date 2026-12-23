//! Reconoce el tempo, el tono y lo que anuncia la voz guía. Lo sabe hacer LibreTracks: acá se elige qué
//! darle a escuchar.

use libretracks_analysis::{
    analyze_click, analyze_click_with_guide, analyze_guide, analyze_key, analyze_music_tempo,
    split_click_and_speech,
};
pub use libretracks_analysis::{ClickAnalysis, GuideAnalysis, KeyAnalysis};

/// Compás que se supone cuando nada lo dice.
const BEATS_PER_BAR: u32 = 4;

/// Lo que se saca de la pista del click, o de la voz guía.
#[derive(Debug, Clone, Default)]
pub struct Heard {
    pub click: Option<ClickAnalysis>,
    pub guide: Option<GuideAnalysis>,
}

/// Qué trae una pista de las que orientan a los músicos.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Click,
    Guide,
    /// El click y la voz en un mismo archivo.
    Both,
}

/// Escucha una pista de click o de guía, en un canal y con todos sus cuadros.
pub fn closely(whole: &[f32], rate: u32, role: Role) -> Heard {
    match role {
        Role::Click => {
            Heard { click: Some(analyze_click(whole, rate, BEATS_PER_BAR)), guide: None }
        }
        Role::Guide => Heard { click: None, guide: Some(analyze_guide(whole, rate, &[], None)) },
        Role::Both => {
            let split = split_click_and_speech(whole, rate);
            let guide = analyze_guide(&split.speech, rate, &[], None);
            let click = analyze_click_with_guide(&split.click, rate, BEATS_PER_BAR, false, &guide)
                .unwrap_or_else(|| analyze_click(&split.click, rate, BEATS_PER_BAR));
            Heard { click: Some(click), guide: Some(guide) }
        }
    }
}

/// El tempo de una canción sin click, por lo que toca la banda.
pub fn tempo(band: &[f32], rate: u32) -> ClickAnalysis {
    analyze_music_tempo(band, rate, BEATS_PER_BAR)
}

/// El tono, por los instrumentos que dan notas.
pub fn key(harmony: &[f32], rate: u32) -> KeyAnalysis {
    analyze_key(harmony, rate)
}
