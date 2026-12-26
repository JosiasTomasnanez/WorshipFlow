//! Cada formato se prueba con archivos reales, hechos en el momento con ffmpeg: el repositorio no
//! guarda audio.

use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

use wf_decode::{DecodeError, Source, StemReader};

const RATE: u32 = 44_100;
/// Un número que no es múltiplo de ningún tamaño de bloque.
const FRAMES: usize = RATE as usize * 12 + 1234;

/// Música sintética: acordes distintos por canal, golpes y ruido, sin silencios ni repeticiones.
fn signal(frames: usize) -> Vec<f32> {
    let mut noise = 0x1234_5678_u32;
    (0..frames)
        .flat_map(|n| {
            let t = n as f32 / RATE as f32;
            let tone = |freq: f32| (t * freq * std::f32::consts::TAU).sin();
            noise ^= noise << 13;
            noise ^= noise >> 17;
            noise ^= noise << 5;
            let hit = (-(t % 0.37) * 30.0).exp() * (noise as f32 / u32::MAX as f32 - 0.5);
            let sweep = (t * (200.0 + 40.0 * t) * std::f32::consts::TAU).sin();
            [
                0.2 * tone(220.0) + 0.2 * sweep + 0.4 * hit,
                0.2 * tone(329.6) + 0.15 * sweep - 0.3 * hit,
            ]
        })
        .collect()
}

struct TempFile(PathBuf);

impl TempFile {
    fn new(extension: &str) -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let name = format!(
            "wf-decode-{}-{}.{extension}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        Self(std::env::temp_dir().join(name))
    }

    fn bytes(&self) -> Vec<u8> {
        std::fs::read(&self.0).unwrap()
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn wav(samples: &[f32], channels: u16) -> TempFile {
    let file = TempFile::new("wav");
    let spec = hound::WavSpec {
        channels,
        sample_rate: RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&file.0, spec).unwrap();
    for sample in samples {
        writer.write_sample((sample * 32767.0).round() as i16).unwrap();
    }
    writer.finalize().unwrap();
    file
}

fn ffmpeg(input: &TempFile, extension: &str, args: &[&str]) -> Vec<u8> {
    let output = TempFile::new(extension);
    let status = Command::new("ffmpeg")
        .args(["-v", "error", "-y", "-i"])
        .arg(&input.0)
        .args(args)
        .arg(&output.0)
        .status()
        .expect("estas pruebas necesitan ffmpeg instalado");
    assert!(status.success());
    output.bytes()
}

fn open(bytes: Vec<u8>) -> StemReader {
    StemReader::open(Arc::new(bytes)).unwrap()
}

/// Lee todo lo que queda, de a pedazos de tamaño irregular como en la vida real.
fn read_all(reader: &mut StemReader) -> Vec<f32> {
    let mut all = Vec::new();
    for size in [128, 4096, 1000, 777].into_iter().cycle() {
        let mut chunk = vec![9.0; size * 2];
        let got = reader.read(&mut chunk).unwrap();
        all.extend_from_slice(&chunk[..got * 2]);
        if got < size {
            break;
        }
    }
    all
}

fn largest_difference(a: &[f32], b: &[f32]) -> f32 {
    assert_eq!(a.len(), b.len());
    a.iter().zip(b).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max)
}

/// Corrimiento, en cuadros, con el que `decoded` se parece más a `original`.
fn best_lag(original: &[f32], decoded: &[f32]) -> i64 {
    let at = |samples: &[f32], frame: i64| {
        usize::try_from(frame * 2).ok().and_then(|i| samples.get(i)).copied().unwrap_or(0.0)
    };
    (-3000..=3000)
        .min_by(|a, b| {
            let error = |lag: i64| -> f32 {
                (100_000..108_000)
                    .map(|frame| (at(original, frame) - at(decoded, frame + lag)).powi(2))
                    .sum()
            };
            error(*a).total_cmp(&error(*b))
        })
        .unwrap()
}

/// Saltar a cualquier punto tiene que dar exactamente lo mismo que llegar tocando, también hacia
/// atrás: repetir el coro es lo que más se hace en vivo.
fn assert_seeks_are_exact(reader: &mut StemReader, reference: &[f32], tolerance: f32) {
    let total = reference.len() / 2;
    let mut points = vec![0, 1, 1151, 1152, 4095, 4096, 4097, total - 1, total / 2, 0, total - 9];
    points.extend((0..40).map(|n| (n * 7_919_317) % total));
    for frame in points {
        reader.seek(frame as u64).unwrap();
        assert_eq!(reader.position(), frame as u64);
        let count = 3000.min(total - frame);
        let mut chunk = vec![9.0; count * 2];
        assert_eq!(reader.read(&mut chunk).unwrap(), count, "salto a {frame}");
        let expected = &reference[frame * 2..(frame + count) * 2];
        let difference = largest_difference(&chunk, expected);
        assert!(difference <= tolerance, "salto a {frame}: diferencia {difference}");
    }
}

#[test]
fn wav_and_flac_are_bit_exact() {
    let original = wav(&signal(FRAMES), 2);
    let expected: Vec<f32> = hound::WavReader::open(&original.0)
        .unwrap()
        .into_samples::<i16>()
        .map(|sample| f32::from(sample.unwrap()) / 32768.0)
        .collect();
    let cases = [
        ("wav de 16 bits", original.bytes()),
        ("wav de 24 bits", ffmpeg(&original, "wav", &["-c:a", "pcm_s24le"])),
        ("wav de coma flotante", ffmpeg(&original, "wav", &["-c:a", "pcm_f32le"])),
        ("aiff", ffmpeg(&original, "aiff", &[])),
        ("flac", ffmpeg(&original, "flac", &[])),
        ("flac de 24 bits", ffmpeg(&original, "flac", &["-sample_fmt", "s32"])),
        ("alac", ffmpeg(&original, "m4a", &["-c:a", "alac"])),
    ];
    for (name, bytes) in cases {
        let mut reader = open(bytes);
        assert_eq!(reader.info().sample_rate, RATE, "{name}");
        assert_eq!(reader.info().frames, Some(FRAMES as u64), "{name}");
        let decoded = read_all(&mut reader);
        assert_eq!(largest_difference(&decoded, &expected), 0.0, "{name}");
        assert_seeks_are_exact(&mut reader, &decoded, 0.0);
    }
}

#[test]
fn mp3_starts_exactly_where_the_original_does() {
    let samples = signal(FRAMES);
    let original = wav(&samples, 2);
    let cases: [(&str, &[&str]); 4] = [
        ("constante de 320", &["-b:a", "320k"]),
        ("constante de 128", &["-b:a", "128k"]),
        ("variable", &["-q:a", "4"]),
        ("48 kHz", &["-ar", "48000", "-b:a", "192k"]),
    ];
    for (name, args) in cases {
        let mut reader = open(ffmpeg(&original, "mp3", args));
        let decoded = read_all(&mut reader);
        assert_eq!(reader.info().frames, Some(decoded.len() as u64 / 2), "{name}");
        assert_seeks_are_exact(&mut reader, &decoded, 1e-6);
        if reader.info().sample_rate == RATE {
            assert_eq!(reader.info().frames, Some(FRAMES as u64), "{name}");
            assert_eq!(best_lag(&samples, &decoded), 0, "{name}");
        }
    }
}

#[test]
fn m4a_starts_exactly_where_the_original_does() {
    let samples = signal(FRAMES);
    let original = wav(&samples, 2);
    // A bitrates bajos el codificador reemplaza el ruido por azar: cada lectura da un ruido
    // distinto, y es correcto. Para comparar muestra por muestra hay que apagarlo (`aac_pns`).
    let cases: [(&str, bool, &[&str]); 4] = [
        ("256", true, &["-aac_pns", "0", "-b:a", "256k"]),
        ("96", true, &["-aac_pns", "0", "-b:a", "96k"]),
        ("índice al principio", true, &["-aac_pns", "0", "-movflags", "+faststart"]),
        ("con ruido al azar", false, &["-b:a", "128k"]),
    ];
    for (name, exact, args) in cases {
        let mut reader = open(ffmpeg(&original, "m4a", args));
        let decoded = read_all(&mut reader);
        assert_eq!(best_lag(&samples, &decoded), 0, "{name}");
        // AAC trabaja de a 1024 cuadros: puede sobrar silencio al final, nunca faltar música.
        let extra = decoded.len() / 2 - FRAMES;
        assert!(extra < 1024, "{name}: sobran {extra} cuadros");
        if exact {
            assert_seeks_are_exact(&mut reader, &decoded, 1e-6);
        }
    }
}

#[test]
fn mono_files_sound_on_both_sides() {
    let mono: Vec<f32> = signal(RATE as usize).chunks_exact(2).map(|frame| frame[0]).collect();
    let original = wav(&mono, 1);
    for bytes in [
        original.bytes(),
        ffmpeg(&original, "flac", &[]),
        ffmpeg(&original, "mp3", &[]),
        ffmpeg(&original, "m4a", &[]),
    ] {
        let mut reader = open(bytes);
        assert_eq!(reader.info().channels, 1);
        let decoded = read_all(&mut reader);
        assert!(decoded.len() / 2 >= mono.len());
        assert!(decoded.chunks_exact(2).all(|frame| frame[0] == frame[1]));
        assert!(decoded.iter().any(|sample| sample.abs() > 0.1));
    }
}

#[test]
fn a_cover_image_does_not_confuse_the_mp3_index() {
    let original = wav(&signal(FRAMES), 2);
    let plain = ffmpeg(&original, "mp3", &["-b:a", "192k"]);
    let expected = read_all(&mut open(plain.clone()));

    // Etiqueta ID3 de 300 KB con bytes que imitan cabeceras de MP3.
    let picture: Vec<u8> = [0xff, 0xfb, 0x90, 0x44, 0x01].repeat(60_000);
    let size = picture.len() as u32;
    let mut tagged = b"ID3\x04\x00\x00".to_vec();
    tagged.extend([21, 14, 7, 0].map(|shift| ((size >> shift) & 0x7f) as u8));
    tagged.extend(&picture);
    let audio = plain.windows(4).position(|bytes| bytes[..2] == [0xff, 0xfb]).unwrap();
    tagged.extend(&plain[audio..]);
    // Y una etiqueta vieja al final.
    tagged.extend(b"TAG");
    tagged.extend([b'x'; 125]);

    let decoded = read_all(&mut open(tagged));
    assert_eq!(largest_difference(&decoded, &expected), 0.0);
}

#[test]
fn damage_in_the_middle_does_not_shift_the_rest() {
    let original = wav(&signal(FRAMES), 2);
    let cases = [
        ("flac", ffmpeg(&original, "flac", &[])),
        ("mp3", ffmpeg(&original, "mp3", &["-b:a", "256k"])),
        ("m4a", ffmpeg(&original, "m4a", &["-b:a", "256k", "-aac_pns", "0"])),
    ];
    for (name, good) in cases {
        let mut intact = open(good.clone());
        let expected = read_all(&mut intact);
        assert!(!intact.damaged(), "{name}: un archivo sano no se da por dañado");
        let mut bad = good.clone();
        let middle = bad.len() / 2;
        for (n, byte) in bad[middle..middle + 6000].iter_mut().enumerate() {
            *byte = byte.wrapping_mul(31).wrapping_add(n as u8) & 0x7f;
        }
        let mut reader = open(bad);
        let decoded = read_all(&mut reader);
        assert!(reader.damaged(), "{name}: no avisa que falta un pedazo");
        assert_eq!(decoded.len(), expected.len(), "{name}");
        let tail = RATE as usize * 2 * 2;
        let difference = largest_difference(
            &decoded[decoded.len() - tail..],
            &expected[expected.len() - tail..],
        );
        assert!(difference < 1e-6, "{name}: el final quedó corrido ({difference})");
    }
}

#[test]
fn truncated_files_end_early_without_failing() {
    let original = wav(&signal(FRAMES), 2);
    for (name, bytes) in [
        ("wav", original.bytes()),
        ("flac", ffmpeg(&original, "flac", &[])),
        ("mp3", ffmpeg(&original, "mp3", &[])),
    ] {
        let expected = read_all(&mut open(bytes.clone()));
        let mut reader = open(bytes[..bytes.len() * 2 / 3].to_vec());
        let decoded = read_all(&mut reader);
        let share = decoded.len() as f32 / expected.len() as f32;
        assert!((0.5..0.8).contains(&share), "{name}: quedó {share}");
        // Lo que se pudo leer es bueno.
        let safe = decoded.len() - 20_000;
        assert!(largest_difference(&decoded[..safe], &expected[..safe]) < 1e-6, "{name}");
    }

    // De un M4A cortado no se rescata nada, pero tampoco se rompe: la importación lo detecta
    // porque entrega menos cuadros de los que anuncia.
    let cut = ffmpeg(&original, "m4a", &["-movflags", "+faststart"]);
    let mut reader = open(cut[..cut.len() * 2 / 3].to_vec());
    assert!((read_all(&mut reader).len() as u64) < reader.info().frames.unwrap());

    // Lo común es que el índice vaya al final: sin él no se puede ni empezar. Es un archivo dañado, no de
    // un tipo desconocido, y a quien lo carga se le dice otra cosa.
    let headless = ffmpeg(&original, "m4a", &[]);
    let half = headless[..headless.len() / 2].to_vec();
    assert!(matches!(StemReader::open(Arc::new(half)), Err(DecodeError::Damaged(_))));
}

#[test]
fn seeking_past_the_end_leaves_nothing_to_read() {
    let original = wav(&signal(RATE as usize), 2);
    for bytes in [
        original.bytes(),
        ffmpeg(&original, "flac", &[]),
        ffmpeg(&original, "mp3", &[]),
        ffmpeg(&original, "m4a", &[]),
    ] {
        let mut reader = open(bytes);
        let mut chunk = [9.0; 256];
        for frame in [u64::from(RATE) * 100, u64::from(u32::MAX)] {
            reader.seek(frame).unwrap();
            assert_eq!(reader.read(&mut chunk).unwrap(), 0);
        }
        // Y se puede volver.
        reader.seek(10).unwrap();
        assert_eq!(reader.read(&mut chunk).unwrap(), 128);
    }
}

#[test]
fn two_readers_of_the_same_file_do_not_disturb_each_other() {
    let original = wav(&signal(FRAMES), 2);
    for bytes in [ffmpeg(&original, "flac", &[]), ffmpeg(&original, "mp3", &[])] {
        let mut playing = open(bytes);
        let expected = read_all(&mut playing);
        playing.seek(0).unwrap();
        let mut preparing = playing.reopen().unwrap();

        let mut heard = Vec::new();
        let mut chunk = vec![0.0; 2048 * 2];
        for step in 0..60 {
            playing.read(&mut chunk).unwrap();
            heard.extend_from_slice(&chunk);
            preparing.seek(step * 5003).unwrap();
            preparing.read(&mut chunk).unwrap();
        }
        assert_eq!(largest_difference(&heard, &expected[..heard.len()]), 0.0);
    }
}

#[test]
fn other_files_are_rejected() {
    let text = b"Verso 1\nEsto es una letra, no una pista. ".repeat(200);
    let image = [&b"\x89PNG\r\n\x1a\n"[..], &[0; 4000]].concat();
    for bytes in [Vec::new(), b"RIFF".to_vec(), text, image] {
        assert!(matches!(
            StemReader::open(Arc::new(bytes)),
            Err(DecodeError::Unsupported | DecodeError::Damaged(_) | DecodeError::Io(_))
        ));
    }
}

/// El disco puede fallar en vivo: el error tiene que llegar, no colgar el programa.
#[test]
fn a_disk_error_is_reported() {
    struct Failing(Vec<u8>, std::sync::atomic::AtomicBool);
    impl Source for Failing {
        fn len(&self) -> u64 {
            self.0.len() as u64
        }
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> std::io::Result<usize> {
            if self.1.load(Ordering::Relaxed) {
                return Err(std::io::Error::other("disco desconectado"));
            }
            self.0.read_at(offset, buf)
        }
    }
    let original = wav(&signal(FRAMES), 2);
    for bytes in [original.bytes(), ffmpeg(&original, "mp3", &[]), ffmpeg(&original, "flac", &[])] {
        let source = Arc::new(Failing(bytes, false.into()));
        let mut reader = StemReader::open(source.clone()).unwrap();
        source.1.store(true, Ordering::Relaxed);
        let mut chunk = vec![0.0; 4096 * 2];
        let failed = (0..200).any(|_| matches!(reader.read(&mut chunk), Err(DecodeError::Io(_))));
        assert!(failed);
    }
}
