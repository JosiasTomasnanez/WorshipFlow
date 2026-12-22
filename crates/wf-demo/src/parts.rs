//! El arreglo: qué toca cada instrumento en cada sección.

use std::collections::HashMap;

use crate::synth::{drum, ensemble, hiss, mix, pitch, plucked, struck};
use crate::synth::{Filter, Noise, Partial, Track};
use crate::{Bar, Chord, Demo, Kind};

/// Cada compás se divide en 16 pasos.
const STEPS: usize = 16;

/// En qué pasos toca un instrumento, y con cuánta fuerza.
type Pattern = &'static [(usize, f32)];

pub fn render(demo: &Demo, stem: &str) -> Vec<f32> {
    match stem {
        "click" => click(demo),
        "kick" => kick(demo),
        "snare" => snare(demo),
        "hats" => hats(demo),
        "shaker" => shaker(demo),
        "cymbals" => cymbals(demo),
        "bass" => bass(demo),
        "acoustic" => acoustic(demo),
        "electric" => electric(demo),
        "piano" => piano(demo),
        "rhodes" => rhodes(demo),
        "organ" => organ(demo),
        "strings" => strings(demo),
        "pad" => pad(demo),
        "choir" => choir(demo),
        "bells" => bells(demo),
        _ => vec![0.0; demo.length * 2],
    }
}

impl Bar {
    /// Cuánta banda suena, de 1 (casi nada) a 4 (todos).
    fn energy(&self) -> u8 {
        match self.kind {
            Kind::Intro => 1,
            Kind::Verse if self.section < 2 => 2,
            Kind::Verse | Kind::Interlude => 3,
            Kind::Chorus => 4,
            Kind::Ending => 2,
        }
    }

    /// El último acorde, que se deja sonar.
    fn is_final(&self) -> bool {
        self.kind == Kind::Ending && self.last
    }
}

/// Un golpe del patrón, ya ubicado en la canción.
struct Hit<'a> {
    at: usize,
    step: usize,
    gain: f32,
    bar: &'a Bar,
    chord: &'a Chord,
}

/// Recorre la canción y toca cada golpe del patrón, con fuerza un poco despareja: a mano nadie
/// toca dos veces igual.
fn perform(
    demo: &Demo,
    pattern: impl Fn(&Bar) -> Pattern,
    mut play: impl FnMut(&mut Track, Hit),
) -> Track {
    let mut track = Track::new(demo.length);
    let mut hand = Noise::new(demo.length as u32);
    let bar_length = demo.beat * demo.beats_per_bar;
    for bar in &demo.bars {
        for (step, gain) in pattern(bar) {
            if bar.is_final() && *step > 0 {
                break;
            }
            let at = bar.start + bar_length * step / STEPS;
            let gain = gain * (1.0 + 0.07 * hand.next());
            let chord = &bar.chords[step * 2 / STEPS];
            play(&mut track, Hit { at, step: *step, gain, bar, chord });
        }
    }
    track
}

/// Acordes tenidos: cada medio compás, o entero si el acorde no cambia.
fn sustained(
    demo: &Demo,
    level: impl Fn(&Bar) -> f32,
    mut play: impl FnMut(&mut Track, &Chord, usize, usize, f32),
) -> Track {
    let mut track = Track::new(demo.length);
    let half = demo.beat * demo.beats_per_bar / 2;
    for bar in &demo.bars {
        let gain = level(bar);
        if gain == 0.0 {
            continue;
        }
        if bar.is_final() {
            play(&mut track, &bar.chords[0], bar.start, half * 3, gain);
        } else if bar.chords[0] == bar.chords[1] {
            play(&mut track, &bar.chords[0], bar.start, half * 2, gain);
        } else {
            play(&mut track, &bar.chords[0], bar.start, half, gain);
            play(&mut track, &bar.chords[1], bar.start + half, half, gain);
        }
    }
    track
}

/// Las notas ya sintetizadas: la misma se toca muchas veces.
struct Notes<F> {
    make: F,
    made: HashMap<(u8, usize), Vec<f32>>,
}

impl<F: Fn(u8, usize) -> Vec<f32>> Notes<F> {
    fn new(make: F) -> Self {
        Self { make, made: HashMap::new() }
    }

    fn get(&mut self, note: u8, frames: usize) -> &[f32] {
        self.made.entry((note, frames)).or_insert_with(|| (self.make)(note, frames))
    }
}

fn click(demo: &Demo) -> Vec<f32> {
    let tick = |frequency: f64| {
        let partial =
            |ratio: f64, level, decay| Partial { frequency: frequency * ratio, level, decay };
        struck([partial(1.0, 1.0, 0.07), partial(2.0, 0.4, 0.03)], 0.09)
    };
    let (high, low) = (tick(1760.0), tick(1174.7));
    let mut track = Track::new(demo.length);
    for bar in &demo.bars {
        for beat in 0..demo.beats_per_bar {
            let (gain, sound) = if beat == 0 { (1.0, &high) } else { (0.55, &low) };
            track.play(bar.start + beat * demo.beat, gain, 0.0, sound);
        }
    }
    track.finish(0.5)
}

fn kick(demo: &Demo) -> Vec<f32> {
    let beater = hiss(Filter::band(3000.0, 0.8), 0.015, 0.04, 1);
    let sound = mix(drum(135.0, 48.0, 0.42), &beater, 0.5);
    let pattern = |bar: &Bar| -> Pattern {
        match (bar.energy(), bar.index % 2) {
            (1, _) => &[],
            (2, _) => &[(0, 0.8), (8, 0.7)],
            (3, _) => &[(0, 1.0), (6, 0.6), (8, 0.9)],
            (_, 0) => &[(0, 1.0), (6, 0.7), (8, 1.0)],
            _ => &[(0, 1.0), (8, 1.0), (10, 0.7), (14, 0.6)],
        }
    };
    perform(demo, pattern, |track, hit| track.play(hit.at, hit.gain, 0.0, &sound)).finish(0.5)
}

fn snare(demo: &Demo) -> Vec<f32> {
    let body = mix(drum(240.0, 185.0, 0.16), &drum(410.0, 330.0, 0.1), 0.5);
    let full = mix(body, &hiss(Filter::high(1500.0, 0.7), 0.22, 0.3, 2), 0.7);
    let rim = struck(
        [(820.0, 1.0, 0.05), (1710.0, 0.7, 0.04), (2630.0, 0.3, 0.02)]
            .map(|(frequency, level, decay)| Partial { frequency, level, decay }),
        0.08,
    );
    let pattern = |bar: &Bar| -> Pattern {
        match (bar.energy(), bar.last) {
            (1, _) => &[],
            (2, _) => &[(4, 0.4), (12, 0.4)],
            (_, true) => &[(4, 1.0), (12, 0.6), (13, 0.7), (14, 0.85), (15, 1.0)],
            (3, false) => &[(4, 0.8), (12, 0.85)],
            _ => &[(4, 1.0), (7, 0.15), (12, 1.0)],
        }
    };
    let play = |track: &mut Track, hit: Hit| {
        track.play(hit.at, hit.gain, 0.05, if hit.bar.energy() == 2 { &rim } else { &full });
    };
    perform(demo, pattern, play).reverb(0.12, 0.9).finish(0.5)
}

fn hats(demo: &Demo) -> Vec<f32> {
    let closed = hiss(Filter::high(7500.0, 0.9), 0.05, 0.07, 3);
    let open = hiss(Filter::high(6500.0, 0.9), 0.4, 0.32, 4);
    let pattern = |bar: &Bar| -> Pattern {
        match bar.energy() {
            1 => &[],
            2 => &[(0, 0.7), (4, 0.8), (8, 0.7), (12, 0.8)],
            _ => {
                &[(0, 0.9), (2, 0.5), (4, 1.0), (6, 0.5), (8, 0.9), (10, 0.5), (12, 1.0), (14, 0.7)]
            }
        }
    };
    let play = |track: &mut Track, hit: Hit| {
        let opens = hit.step == 14 && hit.bar.index % 2 == 1;
        track.play(hit.at, hit.gain, 0.3, if opens { &open } else { &closed });
    };
    perform(demo, pattern, play).finish(0.26)
}

fn shaker(demo: &Demo) -> Vec<f32> {
    let sound = hiss(Filter::band(6200.0, 1.2), 0.07, 0.09, 5);
    let pattern = |bar: &Bar| -> Pattern {
        const LIGHT: Pattern =
            &[(0, 0.6), (2, 0.4), (4, 0.7), (6, 0.4), (8, 0.6), (10, 0.4), (12, 0.7), (14, 0.4)];
        const FULL: Pattern = &[
            (0, 0.9),
            (1, 0.3),
            (2, 0.6),
            (3, 0.35),
            (4, 1.0),
            (5, 0.3),
            (6, 0.6),
            (7, 0.35),
            (8, 0.9),
            (9, 0.3),
            (10, 0.6),
            (11, 0.35),
            (12, 1.0),
            (13, 0.3),
            (14, 0.6),
            (15, 0.35),
        ];
        if bar.energy() <= 2 {
            LIGHT
        } else {
            FULL
        }
    };
    perform(demo, pattern, |track, hit| track.play(hit.at, hit.gain, -0.45, &sound)).finish(0.18)
}

fn cymbals(demo: &Demo) -> Vec<f32> {
    let wash = hiss(Filter::high(3200.0, 0.7), 2.6, 2.8, 6);
    let ring = [(3127.0, 1.6), (4211.0, 1.3), (5483.0, 1.1), (6907.0, 0.8)]
        .map(|(frequency, decay)| Partial { frequency, level: 0.12, decay });
    let crash = mix(wash, &struck(ring, 2.0), 1.0);
    let swell: Vec<f32> = crash.iter().rev().copied().collect();
    let mut track = Track::new(demo.length);
    let bar_length = demo.beat * demo.beats_per_bar;
    for (index, bar) in demo.bars.iter().enumerate() {
        if bar.is_final() || bar.index == 0 && bar.energy() >= 3 {
            track.play(bar.start, 1.0, -0.25, &crash);
        }
        let next = demo.bars.get(index + 1);
        if next.is_some_and(|next| next.index == 0 && next.kind == Kind::Chorus) {
            track.play((bar.start + bar_length).saturating_sub(swell.len()), 0.5, 0.35, &swell);
        }
    }
    track.finish(0.24)
}

fn bass(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, frames| {
        let length = frames as f64 / f64::from(crate::SAMPLE_RATE);
        let partial =
            |ratio: f64, level, decay| Partial { frequency: pitch(note) * ratio, level, decay };
        let deep = struck([partial(1.0, 0.6, 2.4), partial(2.0, 0.2, 1.2)], length);
        mix(deep, &plucked(note, 0.18, length, 7), 0.7)
    });
    let eighth = demo.beat / 2;
    let pattern = |bar: &Bar| -> Pattern {
        match bar.energy() {
            1 if bar.last => &[(0, 0.7), (8, 0.7)],
            1 => &[],
            2 => &[(0, 0.9), (8, 0.8)],
            3 => &[(0, 1.0), (6, 0.6), (8, 0.9), (14, 0.6)],
            _ => {
                &[(0, 1.0), (2, 0.6), (4, 0.8), (6, 0.7), (8, 1.0), (10, 0.6), (12, 0.8), (14, 0.7)]
            }
        }
    };
    let play = |track: &mut Track, hit: Hit| {
        let length = match (hit.bar.is_final(), hit.bar.energy(), hit.step % 8) {
            (true, _, _) => demo.beat * 6,
            (_, 1 | 2, _) => demo.beat * 2,
            (_, 3, 0) => eighth * 3,
            _ => eighth,
        };
        track.play(hit.at, hit.gain, 0.0, notes.get(hit.chord.bass(33), length));
    };
    perform(demo, pattern, play).finish(0.4)
}

fn acoustic(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, _| plucked(note, 0.55, 2.4, u32::from(note)));
    let pattern = |bar: &Bar| -> Pattern {
        match bar.energy() {
            1 | 2 => &[(0, 0.9), (4, 0.5), (6, 0.4), (8, 0.8), (12, 0.5), (14, 0.4)],
            _ => &[
                (0, 1.0),
                (4, 0.8),
                (6, 0.55),
                (8, 0.5),
                (10, 0.6),
                (12, 0.9),
                (14, 0.6),
                (15, 0.35),
            ],
        }
    };
    let play = |track: &mut Track, hit: Hit| {
        let mut strings = hit.chord.notes(50, 5);
        // Hacia abajo se tocan todas; hacia arriba, solo las agudas y al revés.
        let up = !hit.step.is_multiple_of(4);
        if up {
            strings.reverse();
            strings.truncate(3);
        }
        for (n, note) in strings.into_iter().enumerate() {
            track.play(hit.at + n * if up { 260 } else { 420 }, hit.gain, -0.4, notes.get(note, 0));
        }
    };
    perform(demo, pattern, play).reverb(0.08, 1.1).finish(0.34)
}

fn electric(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, _| plucked(note, 0.8, 1.6, 40 + u32::from(note)));
    let pattern = |bar: &Bar| -> Pattern {
        match bar.energy() {
            1 | 2 => &[],
            _ => &[(0, 1.0), (3, 0.8), (6, 0.9), (8, 1.0), (11, 0.8), (14, 0.9)],
        }
    };
    let echo = demo.beat * 3 / 4;
    let play = |track: &mut Track, hit: Hit| {
        const ORDER: [usize; 8] = [0, 2, 1, 3, 1, 2, 3, 0];
        let chord = hit.chord.notes(62, 4);
        let sound = notes.get(chord[ORDER[hit.step / 2 % ORDER.len()]], 0);
        for (repeat, (gain, pan)) in [(1.0, 0.45), (0.45, -0.6), (0.2, 0.6)].into_iter().enumerate()
        {
            track.play(hit.at + repeat * echo, hit.gain * gain, pan, sound);
        }
    };
    perform(demo, pattern, play).reverb(0.2, 1.8).finish(0.24)
}

fn piano(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, _| {
        let base = pitch(note);
        let ring = 3.6 * (261.6 / base).sqrt();
        let partials = (1..=12).map(|n| {
            let n = f64::from(n);
            Partial {
                // Las cuerdas reales son rígidas: los armónicos quedan un poco altos.
                frequency: base * n * (1.0 + 0.0004 * n * n).sqrt(),
                level: (std::f64::consts::PI * n / 8.0).sin().abs() / n.powf(1.1),
                decay: ring / (1.0 + 0.3 * (n - 1.0)),
            }
        });
        let hammer = hiss(Filter::band(1800.0, 0.7), 0.02, 0.05, u32::from(note));
        mix(struck(partials, 2.6), &hammer, 0.12)
    });
    let pattern = |bar: &Bar| -> Pattern {
        match bar.energy() {
            1 | 2 => &[(0, 0.8), (2, 0.4), (4, 0.5), (6, 0.45), (8, 0.7), (10, 0.4), (12, 0.5)],
            _ => &[(0, 1.0), (4, 0.7), (6, 0.5), (8, 0.9), (12, 0.7), (14, 0.5)],
        }
    };
    let play = |track: &mut Track, hit: Hit| {
        let chord = hit.chord.notes(60, 4);
        let pan = |note: u8| (f32::from(note) - 62.0) / 40.0;
        if hit.step.is_multiple_of(8) {
            let low = hit.chord.bass(38);
            track.play(hit.at, hit.gain * 0.9, pan(low), notes.get(low, 0));
        }
        // Al principio se abre el acorde nota por nota; con la banda completa va entero.
        let broken = hit.bar.energy() <= 2 && hit.step > 0;
        for (n, note) in chord.into_iter().enumerate() {
            if !broken || n == hit.step / 2 % 4 {
                track.play(hit.at, hit.gain * 0.7, pan(note), notes.get(note, 0));
            }
        }
    };
    perform(demo, pattern, play).reverb(0.12, 1.6).finish(0.42)
}

fn rhodes(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, _| {
        let partial =
            |ratio: f64, level, decay| Partial { frequency: pitch(note) * ratio, level, decay };
        let tines = [partial(1.0, 1.0, 2.8), partial(2.0, 0.18, 1.6), partial(14.0, 0.09, 0.2)];
        struck(tines, 2.0)
    });
    let pattern = |bar: &Bar| -> Pattern {
        match bar.energy() {
            1 => &[],
            2 => &[(0, 0.8), (8, 0.7)],
            _ => &[(0, 0.9), (6, 0.6), (10, 0.7)],
        }
    };
    let play = |track: &mut Track, hit: Hit| {
        for note in hit.chord.notes(57, 4) {
            track.play(hit.at, hit.gain, 0.0, notes.get(note, 0));
        }
    };
    perform(demo, pattern, play).tremolo(4.2, 0.3).finish(0.2)
}

fn organ(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, frames| {
        // Los registros de un órgano: tonos puros que duran lo que se aprieta la tecla.
        let bars = [(0.5, 0.5), (1.0, 1.0), (1.5, 0.35), (2.0, 0.6), (3.0, 0.3), (4.0, 0.25)];
        let partials = bars.map(|(ratio, level)| Partial {
            frequency: pitch(note) * ratio,
            level,
            decay: f64::MAX,
        });
        let length = frames as f64 / f64::from(crate::SAMPLE_RATE);
        let mut sound = struck(partials, length);
        crate::synth::shape(&mut sound, 0.03, 0.09);
        sound
    });
    let level = |bar: &Bar| match bar.energy() {
        1 => 0.0,
        2 => 0.35,
        3 => 0.7,
        _ => 1.0,
    };
    let play = |track: &mut Track, chord: &Chord, at: usize, frames: usize, gain: f32| {
        for note in chord.notes(55, 3) {
            track.play(at, gain, 0.0, notes.get(note, frames + 3000));
        }
    };
    sustained(demo, level, play).tremolo(5.9, 0.35).reverb(0.1, 1.4).finish(0.16)
}

fn strings(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, frames| {
        soft_edges(ensemble(note, &[-9.0, -4.0, 1.0, 5.0, 10.0], 0.0024, frames), 0.28, 0.45)
    });
    let level = |bar: &Bar| match bar.energy() {
        1 | 2 => 0.0,
        3 => 0.6,
        _ => 1.0,
    };
    let play = |track: &mut Track, chord: &Chord, at: usize, frames: usize, gain: f32| {
        for (n, note) in chord.notes(62, 4).into_iter().enumerate() {
            let pan = [-0.6, -0.2, 0.2, 0.6][n];
            track.play(at, gain, pan, notes.get(note, frames + demo.beat));
        }
    };
    let filter = || Filter::low(2800.0, 0.7);
    sustained(demo, level, play).filter(filter).reverb(0.3, 2.4).finish(0.16)
}

fn pad(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, frames| {
        soft_edges(ensemble(note, &[-7.0, 0.0, 8.0], 0.0, frames), 0.5, 0.7)
    });
    let level = |bar: &Bar| if bar.energy() <= 2 { 1.0 } else { 0.75 };
    let play = |track: &mut Track, chord: &Chord, at: usize, frames: usize, gain: f32| {
        for (n, note) in chord.notes(50, 4).into_iter().enumerate() {
            let pan = [0.0, -0.5, 0.5, 0.0][n];
            track.play(at, gain, pan, notes.get(note, frames + demo.beat));
        }
    };
    let filter = || Filter::low(850.0, 0.8);
    sustained(demo, level, play).filter(filter).reverb(0.4, 3.6).finish(0.17)
}

fn choir(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, frames| {
        let throat = ensemble(note, &[-13.0, -6.0, 1.0, 7.0, 14.0], 0.004, frames);
        // La boca abierta en "a": tres zonas que resaltan.
        let mut voice = vec![0.0; throat.len()];
        for (frequency, q, gain) in [(730.0, 4.0, 1.0), (1090.0, 6.0, 0.6), (2440.0, 8.0, 0.25)] {
            let mut part = throat.clone();
            Filter::band(frequency, q).run(&mut part);
            voice = mix(voice, &part, gain);
        }
        soft_edges(voice, 0.2, 0.35)
    });
    let level = |bar: &Bar| if bar.energy() == 4 { 1.0 } else { 0.0 };
    let play = |track: &mut Track, chord: &Chord, at: usize, frames: usize, gain: f32| {
        for (n, note) in chord.notes(57, 3).into_iter().enumerate() {
            let pan = [-0.5, 0.5, 0.0][n];
            track.play(at, gain, pan, notes.get(note, frames + demo.beat / 2));
        }
    };
    sustained(demo, level, play).reverb(0.35, 2.6).finish(0.15)
}

fn bells(demo: &Demo) -> Vec<f32> {
    let mut notes = Notes::new(|note, _| {
        let ratios = [(1.0, 1.0, 2.4), (2.0, 0.5, 1.5), (3.01, 0.22, 0.9), (5.43, 0.14, 0.4)];
        let base = pitch(note);
        let partials =
            ratios.map(|(ratio, level, decay)| Partial { frequency: base * ratio, level, decay });
        struck(partials, 2.2)
    });
    let pattern = |bar: &Bar| -> Pattern {
        match (bar.kind, bar.energy()) {
            (Kind::Intro | Kind::Interlude, _) => &[(0, 1.0), (4, 0.7), (8, 0.9), (12, 0.7)],
            (Kind::Chorus | Kind::Ending, _) => &[(0, 0.8), (8, 0.6)],
            _ => &[],
        }
    };
    let play = |track: &mut Track, hit: Hit| {
        let chord = hit.chord.notes(74, 3);
        let note = chord[(hit.step / 4 + hit.bar.index) % chord.len()];
        let pan = if hit.step.is_multiple_of(8) { 0.5 } else { -0.5 };
        track.play(hit.at, hit.gain, pan, notes.get(note, 0));
    };
    perform(demo, pattern, play).reverb(0.3, 2.2).finish(0.15)
}

fn soft_edges(mut sound: Vec<f32>, attack: f64, release: f64) -> Vec<f32> {
    crate::synth::shape(&mut sound, attack, release);
    sound
}
