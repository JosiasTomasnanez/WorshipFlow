//! Un multitrack puede traer cualquier cosa. Si esto falla, la canción no se carga: tiene que contestar siempre,
//! aunque sea que no sabe.

use std::f32::consts::TAU;

const RATE: u32 = 14_700;

/// Un azar que da siempre lo mismo.
fn chance(seed: u32) -> impl FnMut() -> f32 {
    let mut state = seed;
    move || {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (state >> 8) as f32 / (1 << 23) as f32 - 1.0
    }
}

fn listen_to_everything(sound: &[f32], what: &str) {
    let mut pulses = vec![wf_listen::tempo(sound, RATE)];
    let (alone, _) = wf_listen::guides(sound, &[], RATE);
    let (with_voice, _) = wf_listen::guides(sound, sound, RATE);
    let (together, said) = wf_listen::guides_together(sound, RATE);
    pulses
        .extend([alone, with_voice, together, wf_listen::click(sound, RATE)].into_iter().flatten());
    let lasts = sound.len() as f64 / f64::from(RATE);
    for segment in pulses.iter().flat_map(|pulse| &pulse.segments) {
        assert!((10.0..1000.0).contains(&segment.bpm), "{what}: {segment:?}");
        assert!((0.0..=lasts).contains(&segment.start), "{what}: {segment:?}");
        assert!(segment.bars > 0 && segment.beats_per_bar > 0, "{what}: {segment:?}");
    }
    for pulse in &pulses {
        assert!(pulse.segments.windows(2).all(|two| two[0].start < two[1].start), "{what}");
    }
    for phrase in &said.phrases {
        assert!(phrase.start >= 0.0 && phrase.start < phrase.end, "{what}: {phrase:?}");
    }
    let key = wf_listen::key(sound, RATE);
    assert!(key.confidence.is_finite(), "{what}: {key:?}");
}

#[test]
fn any_length_is_answered() {
    let mut next = chance(5);
    for length in [0, 1, 2, 7, 100, 146, 147, 148, 1000, 4096, 14_700, 30_000, 60_000] {
        let sound: Vec<f32> = (0..length).map(|_| 0.3 * next()).collect();
        listen_to_everything(&sound, &format!("{length} muestras"));
    }
}

#[test]
fn strange_sounds_are_answered() {
    let long = 30 * RATE as usize;
    let mut next = chance(9);
    let time = |n: usize| n as f32 / RATE as f32;
    let one = |at: usize| (0..long).map(|n| f32::from(u8::from(n == at))).collect::<Vec<_>>();
    let sounds: Vec<(&str, Vec<f32>)> = vec![
        ("silencio", vec![0.0; long]),
        ("corrido del cero", vec![0.7; long]),
        ("ruido", (0..long).map(|_| next()).collect()),
        ("casi nada", (0..long).map(|n| 1e-20 * (TAU * 440.0 * time(n)).sin()).collect()),
        ("demasiado fuerte", (0..long).map(|n| 1e12 * (TAU * 440.0 * time(n)).sin()).collect()),
        ("un solo golpe", one(long / 2)),
        ("un golpe al final", one(long - 1)),
        ("saturado", (0..long).map(|n| (TAU * 3.0 * time(n)).sin().signum()).collect()),
        ("golpes muy seguidos", (0..long).map(|n| f32::from(u8::from(n % 300 == 0))).collect()),
        ("golpes muy separados", (0..long).map(|n| f32::from(u8::from(n % 90_000 == 9))).collect()),
        ("lo más agudo", (0..long).map(|n| if n % 2 == 0 { 0.5 } else { -0.5 }).collect()),
    ];
    for (what, sound) in &sounds {
        listen_to_everything(sound, what);
    }
}

/// Un archivo de 32 bits puede traer valores que no son números.
#[test]
fn what_is_not_a_number_is_answered() {
    for broken in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, f32::MAX] {
        let mut sound: Vec<f32> =
            (0..20 * RATE as usize).map(|n| if n % 7350 < 200 { 0.5 } else { 0.0 }).collect();
        sound[50_000] = broken;
        listen_to_everything(&sound, &format!("{broken}"));
        sound[60_000..90_000].fill(broken);
        listen_to_everything(&sound, &format!("muchos {broken}"));
    }
}
