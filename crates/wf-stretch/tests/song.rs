//! Una canción entera en otro tono y otro tempo: cada cosa tiene que quedar en su lugar, hasta el final.

use std::f32::consts::TAU;
use std::sync::Arc;

use wf_decode::{Source, StemReader};
use wf_encode::FlacWriter;
use wf_stretch::{change, lasting, listen, Cut, Has, Manner, Refused};

const RATE: u32 = 44_100;

fn save(samples: &[f32], channels: usize) -> Arc<dyn Source> {
    let frames = (samples.len() / channels) as u64;
    let mut writer = FlacWriter::new(Vec::new(), RATE, channels, 16, frames).unwrap();
    writer.write(samples).unwrap();
    Arc::new(writer.finish().unwrap())
}

/// La pista cambiada, siempre en estéreo, y cuántos canales tiene.
fn play(source: &Arc<dyn Source>, semitones: f32, speed: f64, has: Has<'_>) -> (Vec<f32>, u16) {
    let mut file = Vec::new();
    let mut told = Vec::new();
    let manner = Manner { semitones, speed };
    change(source.clone(), &mut file, manner, has, &mut |part| told.push(part)).unwrap();
    assert!(told.is_sorted() && told.last() == Some(&1.0));
    read(Arc::new(file))
}

fn read(file: Arc<dyn Source>) -> (Vec<f32>, u16) {
    let mut reader = StemReader::open(file).unwrap();
    assert!(reader.is_whole());
    let info = reader.info();
    let mut all = vec![0.0; info.frames.unwrap() as usize * 2];
    assert_eq!(reader.read(&mut all).unwrap() * 2, all.len());
    (all, info.channels)
}

/// Notas sueltas, una por vez: cuándo empieza cada una, en cuadros, y con qué frecuencia.
fn melody(minutes: usize) -> (Vec<(usize, f32)>, Vec<f32>) {
    let second = RATE as usize;
    let mut notes = Vec::new();
    let mut at = second;
    while at < minutes * 60 * second {
        let n = notes.len();
        notes.push((at, 196.0 * 2.0_f32.powi((n * 5 % 12) as i32).powf(1.0 / 12.0)));
        // Cada tanto, un silencio largo: la librería deja de calcular, y después tiene que retomar justo.
        at += second * 9 / 10 + n * 1_237 % 20_000 + if n % 20 == 19 { second * 7 } else { 0 };
    }
    let mut mono = vec![0.0; at + second];
    for (at, pitch) in &notes {
        for n in 0..second * 6 / 10 {
            let time = n as f32 / RATE as f32;
            let shape = (time / 0.004).min(1.0) * (1.0 - time / 0.6);
            let tone: f32 =
                (1..6).map(|k| (TAU * pitch * k as f32 * time).sin() / (k * k) as f32).sum();
            mono[at + n] += 0.4 * shape * tone;
        }
    }
    (notes, mono)
}

fn loudness(stereo: &[f32], from: usize, frames: usize) -> f32 {
    let piece = &stereo[from * 2..(from + frames) * 2];
    (piece.iter().map(|x| x * x).sum::<f32>() / piece.len() as f32).sqrt()
}

/// Cuánto suena una frecuencia en un pedazo.
fn tuned(stereo: &[f32], from: usize, frames: usize, pitch: f32) -> f32 {
    let (mut real, mut imaginary) = (0.0, 0.0);
    for n in 0..frames {
        let turn = TAU * pitch * n as f32 / RATE as f32;
        let window = 0.5 - 0.5 * (TAU * n as f32 / frames as f32).cos();
        real += stereo[(from + n) * 2] * window * turn.cos();
        imaginary += stereo[(from + n) * 2] * window * turn.sin();
    }
    real.hypot(imaginary)
}

#[test]
fn every_note_is_in_tune_and_in_its_place() {
    let (notes, mono) = melody(3);
    let source = save(&mono, 1);
    let ways = [(-2.0, 1.0, false), (3.0, 0.92, false), (0.0, 1.2, false), (-5.0, 0.8, true)];
    std::thread::scope(|scope| {
        for (semitones, speed, voices) in ways {
            let (notes, source, frames) = (&notes, &source, mono.len() as u64);
            scope.spawn(move || {
                let has = if voices { Has::Voices } else { Has::Notes };
                let (made, channels) = play(source, semitones, speed, has);
                let what = format!("{semitones} semitonos, a {speed}");
                assert_eq!(channels, 1, "{what}");
                assert_eq!(made.len() as u64 / 2, lasting(frames, speed), "{what}");
                let mut worst = 0.0_f32;
                for (at, pitch) in notes {
                    let at = lasting(*at as u64, speed) as usize;
                    // Desde bien antes, el primer pedacito que llega a la mitad de lo que va a sonar.
                    let step = RATE as usize / 1000;
                    let full = loudness(&made, at + step * 20, step * 30);
                    let start = (0..200)
                        .map(|n| at + n * step - 100 * step)
                        .find(|from| loudness(&made, *from, step * 2) > full / 2.0)
                        .unwrap();
                    let late = (start as f32 - at as f32) / step as f32;
                    worst = worst.max(late.abs());
                    let wanted = pitch * 2.0_f32.powf(semitones / 12.0);
                    let near = |cents: f32| {
                        let pitch = wanted * 2.0_f32.powf(cents / 1200.0);
                        tuned(&made, at + step * 40, step * 300, pitch)
                    };
                    let heard = (-30..=30).map(|n| n as f32 * 2.0);
                    let heard = heard.max_by(|a, b| near(*a).total_cmp(&near(*b))).unwrap();
                    assert!(heard == 0.0, "{what}: {pitch} salió {heard} centésimos afuera");
                }
                println!("{what}: la más corrida, {worst} ms");
                assert!(worst <= 6.0, "{what}: una nota está a {worst} ms de su lugar");
            });
        }
    });
}

/// Golpes de batería, y dónde está cada uno. `voice` elige qué instrumento.
fn kit(voice: usize, frames: usize) -> (Vec<usize>, Vec<f32>) {
    let mut state = 91 + voice as u32;
    let mut noise = move || {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        state as f32 / u32::MAX as f32 * 2.0 - 1.0
    };
    let beats: Vec<usize> =
        (0..).map(|n| 9_000 + (n * 2 + voice % 2) * 13_230).take_while(|at| *at < frames).collect();
    let mut stereo = vec![0.0; frames * 2];
    for at in &beats {
        let length = [30_000, 9_000, 50_000][voice % 3];
        for n in 0..length.min(frames - at) {
            let time = n as f32 / RATE as f32;
            let fall = (-time / [0.12, 0.03, 0.3][voice % 3]).exp();
            let tone = (TAU * (60.0 * time + 8.0 * (1.0 - (-time * 20.0).exp()))).sin();
            let sound = if voice == 0 { tone } else { noise() } * fall * 0.3;
            stereo[(at + n) * 2] += sound;
            stereo[(at + n) * 2 + 1] += sound * 0.7;
        }
    }
    (beats, stereo)
}

#[test]
fn a_kit_in_several_tracks_is_still_one_kit() {
    let frames = RATE as usize * 40;
    let kits: Vec<_> = (0..3).map(|voice| kit(voice, frames)).collect();
    let files: Vec<_> = kits.iter().map(|(_, stereo)| save(stereo, 2)).collect();
    let recorded: Vec<_> = files.iter().map(|file| read(file.clone()).0).collect();
    let together: Vec<f32> =
        (0..frames * 2).map(|n| kits.iter().map(|(_, stereo)| stereo[n]).sum()).collect();
    for speed in [0.85, 1.1] {
        let cuts = listen(files.clone(), speed, &mut |_| ());
        assert!(cuts.len() > 100);
        let mut sum = vec![0.0; lasting(frames as u64, speed) as usize * 2];
        for (((beats, _), original), file) in kits.iter().zip(&recorded).zip(&files) {
            // Aunque se pida otro tono, el ritmo no lo cambia.
            let (made, channels) = play(file, -3.0, speed, Has::Rhythm(&cuts));
            assert_eq!(channels, 2);
            for at in beats {
                let to = lasting(*at as u64, speed) as usize;
                // El golpe es el de la grabación, muestra por muestra, a menos de un milisegundo de su lugar.
                let hit = &original[at * 2..(at + 700) * 2];
                let same = |from: usize| made[from * 2..].starts_with(hit);
                assert!((to - 40..to + 40).any(same), "{speed}: no está el golpe de {at}");
            }
            sum.iter_mut().zip(&made).for_each(|(sum, one)| *sum += one);
        }
        // Cortarlas por separado da lo mismo que cortar la batería ya mezclada, salvo dentro de un fundido.
        let (whole, _) = play(&save(&together, 2), 0.0, speed, Has::Rhythm(&cuts));
        let fading = |frame: usize| {
            cuts.iter()
                .any(|Cut { at, fade, .. }| (*at..at + u64::from(*fade)).contains(&(frame as u64)))
        };
        let apart = (0..sum.len()).filter(|n| (sum[*n] - whole[*n]).abs() > 3.0 / 32_768.0);
        assert_eq!(apart.filter(|n| !fading(n / 2)).count(), 0, "{speed}");
    }
}

#[test]
fn the_same_track_always_comes_out_the_same() {
    let (_, mono) = melody(1);
    let source = save(&mono[..RATE as usize * 12], 1);
    let once = || play(&source, 2.0, 0.9, Has::Notes).0;
    assert!(once() == once());
}

#[test]
fn very_short_tracks_keep_their_length() {
    let (_, stereo) = kit(0, 40_000);
    for frames in [1, 7, 900, 6_000, 12_000, 40_000] {
        let source = save(&stereo[..frames * 2], 2);
        for speed in [0.8, 1.0, 1.25] {
            let cuts = listen(vec![source.clone()], speed, &mut |_| ());
            for has in [Has::Notes, Has::Voices, Has::Rhythm(&cuts)] {
                let (made, _) = play(&source, 1.0, speed, has);
                let wanted = lasting(frames as u64, speed).max(1) as usize;
                assert_eq!(made.len() / 2, wanted, "{frames} a {speed}, {has:?}");
            }
        }
    }
}

#[test]
fn a_track_recorded_at_the_limit_is_not_crushed() {
    // Lo más fuerte que entra en un archivo, como una canción ya masterizada.
    let chord = |n: usize| {
        let time = n as f32 / RATE as f32;
        let sum: f32 =
            [110.0, 164.8, 220.0, 277.2, 329.6].map(|f| (TAU * f * time).sin()).iter().sum();
        (sum * 1.5).tanh()
    };
    let mono: Vec<f32> = (0..RATE as usize * 6).map(chord).collect();
    let (made, _) = play(&save(&mono, 1), 1.0, 0.95, Has::Notes);
    let left: Vec<f32> = made.iter().step_by(2).copied().collect();
    let power = |samples: &[f32]| samples.iter().map(|x| x * x).sum::<f32>() / samples.len() as f32;
    let change = 10.0 * (power(&left) / power(&mono)).log10();
    println!("cambió {change} dB");
    // Menos de un decibel no se nota.
    assert!(change.abs() < 1.0, "cambió {change} dB");
}

#[test]
fn what_cannot_be_read_does_not_stop_the_rest() {
    let garbage: Arc<dyn Source> = Arc::new(vec![7_u8; 9_000]);
    let manner = Manner { semitones: 1.0, speed: 1.0 };
    let refused = change(garbage.clone(), &mut Vec::new(), manner, Has::Notes, &mut |_| ());
    assert!(matches!(refused, Err(Refused::Read(_))));
    let drums = save(&kit(1, 200_000).1, 2);
    let alone = listen(vec![drums.clone()], 0.9, &mut |_| ());
    assert_eq!(listen(vec![garbage, drums], 0.9, &mut |_| ()), alone);
    assert_eq!(listen(Vec::new(), 0.9, &mut |_| ()).len(), 1);
}
