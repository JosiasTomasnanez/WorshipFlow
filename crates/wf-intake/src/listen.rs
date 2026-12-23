//! Reconoce el tempo, el tono y lo que anuncia la voz guía. Lo sabe hacer LibreTracks: acá se elige qué
//! darle a escuchar. Todo llega en un canal y ya achicado.

use libretracks_analysis::{
    analyze_click, analyze_click_with_guide, analyze_guide, analyze_key, analyze_music_tempo,
    split_click_and_speech,
};
pub use libretracks_analysis::{ClickAnalysis, GuideAnalysis, KeyAnalysis};

/// Compás que se supone cuando nada lo dice.
const BEATS_PER_BAR: u32 = 4;

/// Lo que se saca de las pistas que orientan a los músicos.
#[derive(Debug, Clone, Default)]
pub struct Heard {
    pub click: Option<ClickAnalysis>,
    pub guide: Option<GuideAnalysis>,
}

/// Escucha el click y la voz guía, si están. Un click sin acento no dice cuál es el uno: lo dice la voz,
/// que anuncia cada parte justo antes.
pub fn guides(click: &[f32], guide: &[f32], rate: u32) -> Heard {
    let guide = (!guide.is_empty()).then(|| analyze_guide(guide, rate, &[], None));
    let click = (!click.is_empty()).then(|| {
        guide
            .as_ref()
            .and_then(|guide| analyze_click_with_guide(click, rate, BEATS_PER_BAR, false, guide))
            .unwrap_or_else(|| analyze_click(click, rate, BEATS_PER_BAR))
    });
    Heard { click, guide }
}

/// Lo mismo, cuando el click y la voz vienen en un solo archivo.
pub fn guides_together(both: &[f32], rate: u32) -> Heard {
    let split = split_click_and_speech(both, rate);
    guides(&split.click, &split.speech, rate)
}

/// El tempo de una canción sin click, por lo que toca la banda.
pub fn tempo(band: &[f32], rate: u32) -> ClickAnalysis {
    analyze_music_tempo(band, rate, BEATS_PER_BAR)
}

/// El tono, por los instrumentos que dan notas.
pub fn key(harmony: &[f32], rate: u32) -> KeyAnalysis {
    analyze_key(harmony, rate)
}
