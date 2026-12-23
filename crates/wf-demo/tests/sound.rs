//! Nadie escucha estas pistas antes de publicarlas, así que se controlan midiendo.

use libretracks_analysis::{analyze_click, analyze_key, analyze_music_tempo};
use wf_demo::{Demo, SAMPLE_RATE};

fn mono(samples: &[f32]) -> Vec<f32> {
    samples.chunks_exact(2).map(|frame| (frame[0] + frame[1]) / 2.0).collect()
}

fn peak(samples: &[f32]) -> f32 {
    samples.iter().fold(0.0, |peak, sample| peak.max(sample.abs()))
}

fn loudness(samples: &[f32]) -> f32 {
    let power = samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32;
    10.0 * power.log10()
}

fn stem(demo: &Demo, id: &str) -> Vec<f32> {
    demo.render(demo.stem_ids().position(|name| name == id).unwrap())
}

#[test]
fn every_stem_sounds_and_none_is_broken() {
    let demo = Demo::new(true);
    let mut mix = vec![0.0; demo.length() * 2];
    for (index, id) in demo.stem_ids().enumerate() {
        let samples = demo.render(index);
        assert_eq!(samples.len(), demo.length() * 2, "{id}");
        assert!(samples.iter().all(|sample| sample.is_finite()), "{id}");
        assert!((0.05..=0.7).contains(&peak(&samples)), "{id}: pico {}", peak(&samples));
        assert!(loudness(&samples) > -60.0, "{id}: {} dB", loudness(&samples));
        let offset = samples.iter().sum::<f32>() / samples.len() as f32;
        assert!(offset.abs() < 0.002, "{id}: corrimiento de {offset}");
        // Termina en silencio: si no, el final se cortaría de golpe.
        let end = &samples[samples.len() - 200..];
        assert!(peak(end) < 0.01, "{id}: termina en {}", peak(end));
        mix.iter_mut().zip(&samples).for_each(|(total, sample)| *total += sample);
    }
    // Todo junto suena fuerte pero casi sin pasarse: del resto se ocupa el limitador.
    assert!((0.7..0.95).contains(&peak(&mix)), "pico de la mezcla: {}", peak(&mix));
    assert!((-24.0..-12.0).contains(&loudness(&mix)), "mezcla: {} dB", loudness(&mix));
}

#[test]
fn sounds_like_what_the_sheet_says() {
    let demo = Demo::new(true);
    let click = analyze_click(&mono(&stem(&demo, "click")), SAMPLE_RATE, 4);
    assert!(click.warnings.is_empty(), "{:?}", click.warnings);
    assert_eq!(click.segments.len(), 1);
    assert!((click.segments[0].bpm - 84.0).abs() < 0.05, "{}", click.segments[0].bpm);
    assert_eq!(click.segments[0].signature(), "4/4");

    for id in ["piano", "strings", "acoustic", "organ"] {
        let key = analyze_key(&mono(&stem(&demo, id)), SAMPLE_RATE);
        assert_eq!(key.key.as_deref(), Some("D"), "{id}");
    }

    let mut drums = stem(&demo, "kick");
    for id in ["snare", "hats"] {
        drums.iter_mut().zip(stem(&demo, id)).for_each(|(total, sample)| *total += sample);
    }
    let tempo = analyze_music_tempo(&mono(&drums), SAMPLE_RATE, 4);
    assert!((tempo.segments[0].bpm - 84.0).abs() < 0.5, "{}", tempo.segments[0].bpm);
}

#[test]
fn sounds_the_same_every_time() {
    let demo = Demo::new(true);
    for id in ["shaker", "acoustic", "choir"] {
        assert!(stem(&demo, id) == stem(&demo, id), "{id}");
    }
}

/// La interfaz dibuja la canción con esos números: tienen que ser los de lo que suena.
#[test]
fn the_saved_outline_is_what_it_sounds_like() {
    let saved: Vec<u8> = serde_json::from_str(include_str!("../wave.json")).unwrap();
    let outline = Demo::new(false).outline();
    assert_eq!(saved.len(), outline.len());
    for (at, (saved, now)) in saved.iter().zip(&outline).enumerate() {
        assert!(saved.abs_diff(*now) <= 1, "valor {at}: {saved} contra {now}");
    }
}
