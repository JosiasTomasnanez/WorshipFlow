//! El himno de ejemplo, exportado como un multitrack cualquiera, tiene que volver a entrar igual.

use std::io::Cursor;
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock};

use wf_decode::StemReader;
use wf_demo::{Demo, SAMPLE_RATE};
use wf_intake::{keep, listen, piece, small, Kept, Refused};
use wf_intake::{FOR_GUIDES, FOR_MUSIC, OUTLINE_PER_SECOND};

const CLICK: usize = 0;
const BASS: usize = 6;
const PIANO: usize = 9;
const CHOIR: usize = 14;

static DEMO: LazyLock<Demo> = LazyLock::new(|| Demo::new(true));

fn wav(samples: &[f32], channels: u16, bits: u16, rate: u32) -> Vec<u8> {
    let spec = hound::WavSpec {
        channels,
        sample_rate: rate,
        bits_per_sample: bits,
        sample_format: hound::SampleFormat::Int,
    };
    let mut bytes = Cursor::new(Vec::new());
    let mut writer = hound::WavWriter::new(&mut bytes, spec).unwrap();
    let scale = (1_i64 << (bits - 1)) as f32;
    for sample in samples {
        let value = (sample * scale).round().clamp(-scale, scale - 1.0);
        writer.write_sample(value as i32).unwrap();
    }
    writer.finalize().unwrap();
    bytes.into_inner()
}

/// Pasa un audio por ffmpeg, como si viniera de otro programa.
fn convert(audio: &[u8], extension: &str, options: &[&str]) -> Vec<u8> {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let number = NEXT.fetch_add(1, Ordering::Relaxed);
    let name = format!("wf-intake-{}-{number}", std::process::id());
    let from = std::env::temp_dir().join(format!("{name}-antes.wav"));
    let to = std::env::temp_dir().join(format!("{name}.{extension}"));
    std::fs::write(&from, audio).unwrap();
    let done = Command::new("ffmpeg")
        .args(["-v", "error", "-y", "-i"])
        .arg(&from)
        .args(options)
        .arg(&to)
        .status()
        .expect("hace falta ffmpeg");
    assert!(done.success());
    let bytes = std::fs::read(&to).unwrap();
    std::fs::remove_file(from).unwrap();
    std::fs::remove_file(to).unwrap();
    bytes
}

fn load(audio: Vec<u8>, rate: u32) -> (Kept, Vec<u8>) {
    let mut file = Vec::new();
    let kept = keep(Arc::new(audio), &mut file, rate, FOR_MUSIC, &mut |_| ()).unwrap();
    (kept, file)
}

fn play(file: Vec<u8>) -> Vec<f32> {
    let mut reader = StemReader::open(Arc::new(file)).unwrap();
    assert!(reader.is_whole());
    let mut all = vec![0.0; reader.info().frames.unwrap() as usize * 2];
    assert_eq!(reader.read(&mut all).unwrap() * 2, all.len());
    all
}

/// Cuántos cuadros más tarde está `heard`, y cuánto se parecen ahí.
fn delay(original: &[f32], heard: &[f32]) -> (i64, f64) {
    let middle = original.len() / 4;
    let piece = |samples: &[f32], shift: i64| -> Vec<f32> {
        let from = middle.strict_add_signed(shift as isize);
        samples[from * 2..(from + 40_000) * 2].iter().step_by(2).copied().collect()
    };
    let product = |a: &[f32], b: &[f32]| -> f64 {
        a.iter().zip(b).map(|(a, b)| f64::from(a * b)).sum::<f64>()
    };
    let model = piece(original, 0);
    let (alike, shift) = (-3000..3000)
        .map(|shift| {
            let other = piece(heard, shift);
            (product(&model, &other) / product(&other, &other).max(1e-9).sqrt(), shift)
        })
        .max_by(|a, b| a.0.total_cmp(&b.0))
        .unwrap();
    (shift, alike / product(&model, &model).sqrt())
}

#[test]
fn a_studio_file_comes_out_the_same() {
    let samples = DEMO.render(CHOIR);
    for bits in [16, 24] {
        let (kept, file) = load(wav(&samples, 2, bits, SAMPLE_RATE), SAMPLE_RATE);
        assert_eq!(kept.frames as usize * 2, samples.len());
        assert!(!kept.damaged && !kept.mono);
        let played = play(file);
        let worst = samples.iter().zip(&played).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(worst < 1.01 / 32_768.0, "{bits} bits: {worst}");
        assert!((kept.peak - samples.iter().fold(0.0_f32, |max, x| max.max(x.abs()))).abs() < 1e-3);
    }
}

#[test]
fn two_equal_channels_are_kept_as_one() {
    let left: Vec<f32> = DEMO.render(BASS).iter().step_by(2).copied().collect();
    let both: Vec<f32> = left.iter().flat_map(|x| [*x, *x]).collect();
    let (kept, file) = load(wav(&both, 2, 16, SAMPLE_RATE), SAMPLE_RATE);
    let (alone, same) = load(wav(&left, 1, 16, SAMPLE_RATE), SAMPLE_RATE);
    assert!(kept.mono && alone.mono);
    assert!(file == same);
    assert!(play(file).chunks_exact(2).all(|frame| frame[0] == frame[1]));

    // Se separan recién al final: no alcanza con mirar el comienzo.
    let mut late = both.clone();
    let last = late.len() - 101;
    late[last] = 0.5;
    let (kept, file) = load(wav(&late, 2, 16, SAMPLE_RATE), SAMPLE_RATE);
    assert!(!kept.mono);
    assert_eq!(play(file)[last], 0.5);
}

#[test]
fn whatever_the_format_everything_stays_in_its_place() {
    let samples = DEMO.render(PIANO);
    let original = wav(&samples, 2, 16, SAMPLE_RATE);
    for (extension, options) in [
        ("mp3", &["-b:a", "192k"][..]),
        ("mp3", &["-q:a", "4"]),
        ("m4a", &["-b:a", "192k"]),
        ("flac", &[]),
        ("aiff", &[]),
        ("wav", &["-ar", "48000"]),
        ("wav", &["-ar", "96000", "-c:a", "pcm_s24le"]),
        ("m4a", &["-ar", "48000", "-b:a", "192k"]),
        ("mp3", &["-ar", "22050"]),
    ] {
        let (kept, file) = load(convert(&original, extension, options), SAMPLE_RATE);
        let what = format!("{extension} {options:?}");
        assert!(!kept.damaged, "{what}");
        let played = play(file);
        let longer = played.len() as i64 / 2 - samples.len() as i64 / 2;
        let (shift, alike) = delay(&samples, &played);
        println!("{what}: {shift} cuadros, {alike:.4}, {longer} de más");
        assert!(alike > 0.98, "{what}: {alike}");
        assert!(shift.abs() <= 1, "{what}: corrido {shift}");
        assert!((-1..4000).contains(&longer), "{what}: {longer} cuadros de más");
    }
}

/// Un M4A en fragmentos no dice cuánto silencio trae al principio. Todas las pistas de la canción quedan
/// corridas lo mismo, y el click se busca en esas mismas pistas: no se nota.
#[test]
fn what_is_not_said_moves_all_the_song_the_same() {
    let options = ["-b:a", "160k", "-movflags", "frag_keyframe+empty_moov"];
    let shifts = [CLICK, PIANO, BASS].map(|stem| {
        let samples = DEMO.render(stem);
        let audio = convert(&wav(&samples, 2, 16, SAMPLE_RATE), "m4a", &options);
        let (kept, file) = load(audio, SAMPLE_RATE);
        assert!(!kept.damaged);
        delay(&samples, &play(file)).0
    });
    assert_eq!(shifts, [1024; 3]);
}

#[test]
fn a_file_cut_short_is_noticed() {
    let samples = DEMO.render(PIANO);
    let original = wav(&samples, 2, 16, SAMPLE_RATE);
    for (extension, options) in [("wav", &[][..]), ("mp3", &["-b:a", "192k"]), ("flac", &[])] {
        let whole = convert(&original, extension, options);
        let part = whole[..whole.len() * 6 / 10].to_vec();
        let (kept, _) = load(part, SAMPLE_RATE);
        assert!(kept.damaged, "{extension}");
        assert!(kept.frames as usize * 2 > samples.len() / 2, "{extension}");
    }
}

#[test]
fn a_bad_piece_is_noticed_and_moves_nothing() {
    let samples = DEMO.render(PIANO);
    let original = wav(&samples, 2, 16, SAMPLE_RATE);
    for (extension, options) in [("mp3", &["-b:a", "192k"][..]), ("flac", &[])] {
        let mut audio = convert(&original, extension, options);
        let middle = audio.len() / 4;
        for (n, byte) in audio[middle..middle + 9000].iter_mut().enumerate() {
            *byte = (n * 37) as u8;
        }
        let (kept, file) = load(audio, SAMPLE_RATE);
        assert!(kept.damaged, "{extension}");
        let (shift, alike) = delay(&samples, &play(file));
        assert!(shift.abs() <= 1 && alike > 0.98, "{extension}: {shift}, {alike}");
    }
}

#[test]
fn what_is_not_audio_is_refused() {
    for bytes in [vec![], b"hola".to_vec(), vec![7; 50_000], wav(&[], 2, 16, 44_100)] {
        let refused = keep(Arc::new(bytes), &mut Vec::new(), SAMPLE_RATE, FOR_MUSIC, &mut |_| ());
        assert!(matches!(refused, Err(Refused::Read(_))));
    }
}

#[test]
fn draws_what_it_hears() {
    let second = SAMPLE_RATE as usize;
    let samples: Vec<f32> =
        (0..second * 4).flat_map(|n| [if n / second % 2 == 1 { 0.5 } else { 0.0 }, 0.0]).collect();
    let mut told = Vec::new();
    let mut file = Vec::new();
    let audio = Arc::new(wav(&samples, 2, 16, SAMPLE_RATE));
    let kept = keep(audio, &mut file, SAMPLE_RATE, FOR_MUSIC, &mut |part| told.push(part)).unwrap();
    assert_eq!(kept.outline.len(), OUTLINE_PER_SECOND as usize * 4);
    for (n, level) in kept.outline.iter().enumerate() {
        let expected =
            if n / OUTLINE_PER_SECOND as usize % 2 == 1 { 0.125_f32.sqrt() } else { 0.0 };
        assert!((level - expected).abs() < 1e-3, "{n}: {level}");
    }
    assert_eq!(kept.small.len(), second);
    let saved = Arc::new(file);
    assert_eq!(small(saved.clone(), FOR_MUSIC).unwrap(), kept.small);
    let middle = piece(saved.clone(), second as u64 - 100, 300).unwrap();
    assert!(middle[..100].iter().all(|x| *x == 0.0) && middle[100..].iter().all(|x| *x == 0.25));
    assert_eq!(piece(saved, second as u64 * 4 - 10, 300).unwrap().len(), 10);
    assert!(told.is_sorted() && told.last() == Some(&1.0));

    let (silent, _) = load(wav(&vec![0.0; second], 1, 16, SAMPLE_RATE), SAMPLE_RATE);
    assert_eq!(silent.peak, 0.0);
}

#[test]
fn recognizes_the_example() {
    let click = wav(&DEMO.render(CLICK), 2, 16, SAMPLE_RATE);
    let kept =
        keep(Arc::new(click), &mut Vec::new(), SAMPLE_RATE, FOR_GUIDES, &mut |_| ()).unwrap();
    let heard = listen::guides(&kept.small, &[], SAMPLE_RATE / FOR_GUIDES);
    println!("{heard:?}");
    let click = heard.click.unwrap();
    assert!(click.downbeat_known);
    assert_eq!(click.segments.len(), 1);
    let segment = &click.segments[0];
    assert_eq!((segment.bpm, segment.beats_per_bar, segment.beat_unit), (84.0, 4, 4));
    assert!(segment.start_seconds < 0.002, "{}", segment.start_seconds);

    let mix = |stems: &[usize]| {
        let mut sum = Vec::new();
        for stem in stems {
            let (kept, _) = load(wav(&DEMO.render(*stem), 2, 16, SAMPLE_RATE), SAMPLE_RATE);
            sum.resize(kept.small.len().max(sum.len()), 0.0);
            sum.iter_mut().zip(&kept.small).for_each(|(all, one)| *all += one);
        }
        sum
    };
    let key = listen::key(&mix(&[BASS, 7, 8, PIANO, CHOIR]), SAMPLE_RATE / FOR_MUSIC);
    println!("{key:?}");
    assert_eq!(key.key.as_deref(), Some("D"));

    let tempo = listen::tempo(&mix(&[1, 2, 3, 4, BASS, PIANO]), SAMPLE_RATE / FOR_MUSIC);
    println!("{tempo:?}");
    let segment = &tempo.segments[0];
    assert!((segment.bpm - 84.0).abs() < 0.1, "{}", segment.bpm);
}
