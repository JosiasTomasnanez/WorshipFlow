use std::cell::RefCell;
use std::io;
use std::process::{Command, Stdio};
use std::rc::Rc;
use std::sync::Arc;

use wf_decode::StemReader;
use wf_encode::{FlacWriter, Sink};

fn signal(frames: usize, scale: f32) -> Vec<f32> {
    let mut noise = 0x1234_5678_u32;
    (0..frames * 2)
        .map(|n| {
            noise ^= noise << 13;
            noise ^= noise >> 17;
            noise ^= noise << 5;
            let t = (n / 2) as f32 / 44_100.0;
            let tone = (t * if n % 2 == 0 { 220.0 } else { 331.0 } * std::f32::consts::TAU).sin();
            let value = 0.6 * tone + 0.2 * (noise as f32 / u32::MAX as f32 - 0.5);
            // Redondeado a la resolución del archivo: así se puede exigir igualdad exacta.
            (value * scale).round() / scale
        })
        .collect()
}

fn encode(samples: &[f32], bits: u32, expected: u64) -> Vec<u8> {
    let mut writer = FlacWriter::new(Vec::new(), 44_100, 2, bits, expected).unwrap();
    for chunk in samples.chunks(1000 * 2) {
        writer.write(chunk).unwrap();
    }
    writer.finish().unwrap()
}

fn decode(bytes: Vec<u8>) -> (StemReader, Vec<f32>) {
    let mut reader = StemReader::open(Arc::new(bytes)).unwrap();
    let mut all = Vec::new();
    let mut chunk = vec![0.0; 8192];
    loop {
        let got = reader.read(&mut chunk).unwrap();
        if got == 0 {
            return (reader, all);
        }
        all.extend_from_slice(&chunk[..got * 2]);
    }
}

/// Salta hacia adelante y hacia atrás y exige el audio exacto en cada punto.
fn assert_seeks_are_exact(reader: &mut StemReader, samples: &[f32], context: &str) {
    let frames = samples.len() / 2;
    let mut points = vec![0, frames / 2, frames.saturating_sub(5), frames - 1, 0];
    points.extend((0..60).map(|n| (n * 7_919_317) % frames));
    for frame in points {
        reader.seek(frame as u64).unwrap();
        let mut chunk = vec![9.0; 5000 * 2];
        let got = reader.read(&mut chunk).unwrap();
        assert_eq!(got, 5000.min(frames - frame), "{context}, salto a {frame}");
        let expected = &samples[frame * 2..(frame + got) * 2];
        assert!(chunk[..got * 2] == *expected, "{context}, salto a {frame}");
    }
}

#[test]
fn nothing_is_lost() {
    for (bits, frames) in [(16, 100_000), (24, 100_000), (16, 4096 * 3), (16, 1), (24, 4097)] {
        let samples = signal(frames, (1 << (bits - 1)) as f32);
        let (mut reader, decoded) = decode(encode(&samples, bits, frames as u64));
        assert_eq!(reader.info().frames, Some(frames as u64));
        assert!(decoded == samples, "{bits} bits, {frames} cuadros");
        assert_seeks_are_exact(&mut reader, &samples, &format!("{bits} bits, {frames} cuadros"));
    }
}

#[test]
fn peaks_that_do_not_fit_come_back_whole() {
    let samples: Vec<f32> = signal(50_000, 16_384.0).iter().map(|sample| sample * 2.0).collect();
    assert!(samples.iter().any(|sample| *sample > 1.3));
    let writer = FlacWriter::new(Vec::new(), 44_100, 2, 16, 50_000).unwrap();
    let mut writer = writer.with_room(2);
    writer.write(&samples).unwrap();
    let (mut reader, decoded) = decode(writer.finish().unwrap());
    assert!(reader.is_whole());
    assert!(decoded == samples);
    assert_seeks_are_exact(&mut reader, &samples, "con lugar para los picos");
}

/// Posición de la tabla de saltos en los archivos de este módulo.
const SEEK_TABLE: usize = 4 + 4 + 34 + 4;

/// Los FLAC de otros programas marcan un punto cada diez segundos, no cada bloque.
#[test]
fn files_with_few_seek_points_are_exact_too() {
    // Una pista que arranca callada, como casi todas las de un multitrack: el silencio comprimido
    // casi no ocupa y es el caso en el que más fácil se pierde el lector de Symphonia.
    let frames = 600_000;
    let mut samples = signal(frames, 32768.0);
    samples[..300_000 * 2].fill(0.0);
    let mut bytes = encode(&samples, 16, frames as u64);
    let points = frames.div_ceil(4096);
    let table = bytes[SEEK_TABLE..SEEK_TABLE + points * 18].to_vec();
    let mut sparse: Vec<u8> = table.chunks(18).step_by(50).flatten().copied().collect();
    while sparse.len() < table.len() {
        sparse.extend_from_slice(&[0xff; 8]);
        sparse.extend_from_slice(&[0; 10]);
    }
    bytes[SEEK_TABLE..SEEK_TABLE + table.len()].copy_from_slice(&sparse);

    let (mut reader, decoded) = decode(bytes);
    assert!(decoded == samples);
    assert_seeks_are_exact(&mut reader, &samples, "pocos puntos");
}

#[test]
fn a_wrong_index_is_ignored() {
    let samples = signal(100_000, 32768.0);
    let good = encode(&samples, 16, 100_000);
    // Rompe la posición, el primer cuadro y la cantidad de cuadros del tercer punto.
    for (at, value) in [(9, 0x40), (15, 0x03), (0, 0x01), (7, 0x11), (16, 0x00), (17, 0x07)] {
        let mut bad = good.clone();
        bad[SEEK_TABLE + 2 * 18 + at] ^= value;
        let mut reader = StemReader::open(Arc::new(bad)).unwrap();
        let mut start = vec![0.0; 4096 * 2];
        reader.read(&mut start).unwrap();
        assert!(start == samples[..4096 * 2], "byte {at}");
    }
}

#[test]
fn a_damaged_block_is_silent_and_nothing_moves() {
    let samples = signal(200_000, 32768.0);
    let mut bytes = encode(&samples, 16, 200_000);
    let middle = bytes.len() / 2;
    bytes[middle] ^= 0x10;
    let (_, decoded) = decode(bytes);
    assert_eq!(decoded.len(), samples.len());
    let blocks = decoded.chunks(4096 * 2).zip(samples.chunks(4096 * 2));
    let damaged: Vec<_> = blocks.filter(|(got, expected)| got != expected).collect();
    assert_eq!(damaged.len(), 1);
    assert!(damaged[0].0.iter().all(|sample| *sample == 0.0));
}

#[test]
fn it_works_when_the_length_was_a_bad_guess() {
    let samples = signal(50_000, 32768.0);
    for expected in [0, 10_000, 5_000_000] {
        let (mut reader, decoded) = decode(encode(&samples, 16, expected));
        assert!(decoded == samples, "se esperaban {expected}");
        assert_seeks_are_exact(&mut reader, &samples, &format!("se esperaban {expected}"));
    }
}

#[test]
fn an_empty_track_is_an_error() {
    assert!(FlacWriter::new(Vec::new(), 44_100, 2, 16, 0).unwrap().finish().is_err());
}

/// Si la app se cierra mientras guarda, lo que quedó no puede pasar por una pista completa.
#[test]
fn an_unfinished_file_does_not_open() {
    #[derive(Clone)]
    struct Shared(Rc<RefCell<Vec<u8>>>);
    impl Sink for Shared {
        fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()> {
            self.0.borrow_mut().write_at(offset, data)
        }
    }

    let samples = signal(50_000, 32768.0);
    for before in [Vec::new(), encode(&samples, 16, 50_000)] {
        let file = Shared(Rc::new(RefCell::new(before)));
        let mut writer = FlacWriter::new(file.clone(), 44_100, 2, 16, 50_000).unwrap();
        writer.write(&samples[..60_000]).unwrap();
        drop(writer);
        let bytes = file.0.borrow().clone();
        assert!(bytes.len() > 10_000);
        assert!(StemReader::open(Arc::new(bytes)).is_err());
    }
}

#[test]
fn loud_audio_is_clipped_not_wrapped() {
    let (_, decoded) = decode(encode(&[1.5, -1.5, 1.0, -1.0], 16, 2));
    let top = 32767.0 / 32768.0;
    assert_eq!(decoded, [top, -1.0, top, -1.0]);
}

/// Otro programa tiene que poder abrirlo y su suma de control tiene que coincidir.
#[test]
fn ffmpeg_accepts_the_file() {
    let samples = signal(200_000, 32768.0);
    let mut child = Command::new("ffmpeg")
        .args(["-v", "warning", "-xerror", "-f", "flac", "-i", "-", "-f", "f32le", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("esta prueba necesita ffmpeg instalado");
    let bytes = encode(&samples, 16, 200_000);
    let mut stdin = child.stdin.take().unwrap();
    let feeder = std::thread::spawn(move || std::io::Write::write_all(&mut stdin, &bytes));
    let output = child.wait_with_output().unwrap();
    feeder.join().unwrap().unwrap();
    assert!(output.status.success());
    assert_eq!(String::from_utf8_lossy(&output.stderr), "");
    let decoded: Vec<f32> = output
        .stdout
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
        .collect();
    assert!(decoded == samples);
}
