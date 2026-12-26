//! Las partes de una canción tocadas en otro orden que el grabado.

mod common;

use std::f32::consts::{FRAC_PI_2, TAU};
use std::ops::Range;
use std::sync::Arc;

use common::{flac, peak, stem_audio, Dice, Stage, BEAT, LENGTH, RATE};
use wf_decode::Source;
use wf_engine::{Beat, Phase, Section, Song, When};
use wf_feeder::{Cut, Feeder, Order, Rings, CHUNK};

const BAR: i64 = BEAT * 4;
/// Lo que dura el cruce entre dos partes.
const FADE: i64 = RATE as i64 / 100;

/// Seis partes de dos compases, tocadas así: repite, vuelve para atrás, saltea y no llega al final.
const PARTS: i64 = 6;
const PART: i64 = LENGTH / PARTS;
const FORM: [i64; 7] = [1, 1, 4, 0, 1, 5, 3];
const ARRANGED: i64 = FORM.len() as i64 * PART + BAR;

/// Los cortes de `FORM`: entre dos partes que ya estaban seguidas no hace falta ninguno.
fn cuts() -> Vec<Cut> {
    let mut cuts = Vec::new();
    for (turn, part) in FORM.iter().enumerate() {
        if turn == 0 || FORM[turn - 1] + 1 != *part {
            cuts.push(Cut { at: turn as i64 * PART, from: part * PART });
        }
    }
    cuts
}

/// Al final se deja sonar un compás más, apagándose.
fn order() -> Order {
    Order::new(cuts(), Vec::new(), ARRANGED - BAR..ARRANGED)
}

/// Guarda todo lo que el lector entrega desde un punto, sin apuro.
struct Tape {
    origin: i64,
    frames: u64,
    filled: u64,
    samples: Vec<f32>,
}

impl Rings for Tape {
    fn capacity(&self) -> u64 {
        self.frames
    }
    fn wanted(&self, deck: usize) -> (u32, i64) {
        (u32::from(deck == 0), self.origin)
    }
    fn consumed(&self, _deck: usize) -> u64 {
        0
    }
    fn write(&mut self, _deck: usize, _stem: usize, at: u64, samples: &[f32]) {
        let at = at as usize * 2;
        self.samples[at..at + samples.len()].copy_from_slice(samples);
    }
    fn publish(&mut self, _deck: usize, _generation: u32, filled: u64) {
        self.filled = filled;
    }
}

fn record(source: Arc<dyn Source>, order: Order, range: Range<i64>) -> Vec<f32> {
    let chunks = ((range.end - range.start) as usize).div_ceil(CHUNK);
    let frames = chunks * CHUNK;
    let mut tape = Tape {
        origin: range.start,
        frames: frames as u64,
        filled: 0,
        samples: vec![f32::NAN; frames * 2],
    };
    let mut feeder = Feeder::open(vec![source], order).map_err(|(_, error)| error).unwrap();
    while feeder.step(&mut tape) {}
    assert_eq!(tape.filled, frames as u64);
    assert!(!feeder.stem_failed(0));
    tape.samples.truncate((range.end - range.start) as usize * 2);
    tape.samples
}

/// Lo que tendría que sonar, calculado sin apuro con la canción entera a la vista.
fn expected(original: &[f32], at: i64) -> [f32; 2] {
    let recorded = |frame: i64| match usize::try_from(frame) {
        Ok(frame) if (frame as i64) < LENGTH => [original[frame * 2], original[frame * 2 + 1]],
        _ => [0.0; 2],
    };
    let cuts = cuts();
    let playing = |cut: Option<&Cut>| cut.map_or([0.0; 2], |cut| recorded(at + cut.from - cut.at));
    let next = cuts.iter().position(|cut| cut.at > at);
    let now = playing(next.map_or(cuts.last(), |next| next.checked_sub(1).map(|n| &cuts[n])));
    let mut frame = now;
    if let Some(cut) = next.map(|next| &cuts[next]).filter(|cut| cut.at - at <= FADE) {
        let turn = ((FADE - (cut.at - at)) as f32 + 0.5) / FADE as f32 * FRAC_PI_2;
        let new = playing(Some(cut));
        frame = [0, 1].map(|side| now[side] * turn.cos() + new[side] * turn.sin());
    }
    let left = (ARRANGED - at).clamp(0, BAR) as f32 / BAR as f32;
    frame.map(|sample| sample * left.powi(3))
}

#[test]
fn each_part_sounds_as_recorded_in_its_new_place() {
    let original = stem_audio(3, 1.0);
    let from = -1000;
    let sounds = record(flac(&original), order(), from..ARRANGED + 5000);
    for (n, frame) in sounds.chunks_exact(2).enumerate() {
        let at = from + n as i64;
        let expected = expected(&original, at);
        for side in [0, 1] {
            let gap = (frame[side] - expected[side]).abs();
            assert!(gap < 1e-6, "cuadro {at}: {frame:?} en vez de {expected:?}");
        }
    }
}

/// La regla de siempre, también con los cruces: no importa por dónde se llegue.
#[test]
fn every_frame_is_the_same_no_matter_how_you_get_there() {
    let source = flac(&stem_audio(5, 1.0));
    let straight = record(source.clone(), order(), 0..ARRANGED);
    let mut dice = Dice(91);
    for turn in 0..60 {
        // Un tercio cae justo en un cruce, que es donde podría haber diferencias.
        let at = match turn % 3 {
            0 => cuts()[dice.roll(5) as usize + 1].at - i64::from(dice.roll(FADE as u32 * 2)),
            _ => i64::from(dice.roll(ARRANGED as u32 - 9000)),
        };
        let jumped = record(source.clone(), order(), at..at + 9000);
        assert!(straight[at as usize * 2..][..18_000] == jumped, "distinto desde {at}");
    }
}

/// Dieciséis pistas que juntas dan silencio, en otro orden y con saltos para los dos lados.
#[test]
fn sixteen_files_stay_in_sync_in_any_order() {
    let sources: Vec<_> =
        (0..16).map(|n| flac(&stem_audio(n % 8, if n < 8 { 1.0 } else { -1.0 }))).collect();
    let song = Song {
        stems: sources.len(),
        length: ARRANGED,
        beats: (0..ARRANGED / BEAT)
            .map(|n| Beat { frame: n * BEAT, downbeat: n % 4 == 0 })
            .collect(),
        sections: (0..FORM.len() as i64)
            .map(|n| Section { early: n % 3 * BEAT, ..Section::at(n * PART) })
            .collect(),
    };
    let mut stage = Stage::arranged(sources, song, order());
    stage.blocks(20, 2);
    stage.engine.play(0);

    // Primero de corrido: pasa sola por todas las uniones.
    let (mut worst, mut loudest) = (0.0_f32, 0.0_f32);
    for _ in 0..ARRANGED / 128 {
        worst = worst.max(peak(&stage.block(1)));
        loudest = loudest.max(stage.engine.stem_level(3, 0));
    }
    stage.blocks(20, 1);
    assert_eq!(stage.engine.status().phase, Phase::Stopped);
    let mut dice = Dice(17);
    for n in 0..9000 {
        if n % 60 == 0 {
            let target = i64::from(dice.roll(FORM.len() as u32)) * PART;
            let when = [When::Now, When::Bar, When::SectionEnd][dice.roll(3) as usize];
            stage.engine.jump(target, when);
            stage.engine.play(0);
        }
        worst = worst.max(peak(&stage.block(1)));
    }
    assert_eq!(stage.engine.status().dropouts, 0);
    assert!(loudest > 0.05, "las pistas estaban calladas");
    assert!(worst < 1e-6, "residuo de {worst}");
}

/// Un tono grave y sostenido delata cualquier corte brusco. Arranca de cero, como una grabación.
#[test]
fn seams_do_not_click() {
    const SLOPE: f32 = TAU * 110.3 / RATE as f32;
    let tone: Vec<f32> = (0..LENGTH * 2).map(|n| 0.4 * ((n / 2) as f32 * SLOPE).sin()).collect();
    let sounds = record(flac(&tone), order(), 0..ARRANGED);
    let left: Vec<f32> = sounds.iter().step_by(2).copied().collect();
    let worst = left.windows(2).fold(0.0_f32, |worst, two| worst.max((two[1] - two[0]).abs()));
    // Cortando sin cruzar, el escalón sería de hasta 0,8.
    assert!(worst < 0.4 * SLOPE * 2.0, "escalón de {worst}");
}

#[test]
fn a_badly_built_order_never_stops_the_music() {
    let original = stem_audio(1, 1.0);
    let odd = vec![
        Cut { at: 90_000, from: LENGTH - 500 },
        Cut { at: 60_000, from: 10 },
        Cut { at: 60_100, from: 5000 },
        Cut { at: 60_100, from: 70_000 },
        Cut { at: -40, from: 9 },
    ];
    let backwards = Range { start: 95_000, end: 70_000 };
    for ending in [0..0, 80_000..80_000, backwards.clone(), i64::MIN..i64::MAX] {
        let fades = vec![backwards.clone(), ending.clone(), i64::MIN..5, 9..9];
        let order = Order::new(odd.clone(), fades, ending);
        let sounds = record(flac(&original), order, -500..100_000);
        assert!(sounds.iter().all(|sample| sample.is_finite()));
    }
    let never = i64::MAX..i64::MAX;
    let sounds = record(flac(&original), Order::new(odd, vec![backwards], never), 0..100_000);
    // Hasta el primer corte va como se grabó, y pasado el final del archivo no hay nada.
    assert_eq!(sounds[..100_000], original[..100_000]);
    assert!(sounds[91_000 * 2..].iter().all(|sample| *sample == 0.0));
}

/// El primer compás puede empezar antes que los archivos, si se grabó a partir del tercer golpe.
#[test]
fn before_the_files_start_there_is_silence() {
    let original = stem_audio(1, 1.0);
    let late = Order::new(vec![Cut { at: 0, from: -7000 }], Vec::new(), i64::MAX..i64::MAX);
    let sounds = record(flac(&original), late, -500..60_000);
    let (silence, music) = sounds.split_at(7500 * 2);
    assert!(silence.iter().all(|sample| *sample == 0.0));
    assert_eq!(music, &original[..music.len()]);
}

/// En una parte libre la banda no toca. Lo último que tocó no se corta: se apaga en un compás.
#[test]
fn a_free_part_lets_the_last_chord_ring() {
    let original = stem_audio(2, 1.0);
    let free = PART..PART + 3 * BAR;
    let cuts = vec![
        Cut { at: 0, from: 0 },
        Cut { at: free.start + BAR, from: -2 * BAR },
        Cut { at: free.end, from: 3 * PART },
    ];
    let ring = free.start..free.start + BAR;
    let order = Order::new(cuts, vec![ring.clone()], i64::MAX..i64::MAX);
    let sounds = record(flac(&original), order.clone(), 0..free.end + BAR);
    let heard = |at: i64| sounds[at as usize * 2];
    let recorded = |at: i64| original[at as usize * 2];
    for at in 0..ring.end - FADE {
        let left = (ring.end - at).min(BAR) as f32 / BAR as f32;
        assert!((heard(at) - recorded(at) * left.powi(3)).abs() < 1e-6, "cuadro {at}");
    }
    assert!((ring.end..free.end - FADE).all(|at| heard(at) == 0.0));
    // Lo que sigue entra entero, con el mismo cruce de siempre.
    for at in free.end..free.end + BAR {
        assert_eq!(heard(at), recorded(at - free.end + 3 * PART));
    }
    // Y como en todo lo demás, da igual por dónde se llegue.
    for at in [ring.start - 100, ring.start + 7000, ring.end - 200, free.end - 300] {
        let jumped = record(flac(&original), order.clone(), at..at + 9000);
        assert!(sounds[at as usize * 2..][..18_000] == jumped, "distinto desde {at}");
    }
}
