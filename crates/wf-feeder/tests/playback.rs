//! El motor y el lector juntos, con archivos FLAC de verdad.

mod common;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use common::{flac, peak, stem_audio, Dice, Stage, BEAT, LENGTH, RATE};
use wf_decode::Source;
use wf_encode::FlacWriter;
use wf_engine::{Phase, Rest, When};
use wf_feeder::{Feeder, Order};

/// Dieciséis archivos, la mitad con la fase invertida: juntos dan silencio. Si después de un salto
/// una pista quedara corrida aunque sea un cuadro, se oiría.
#[test]
fn sixteen_files_stay_in_sync_through_random_jumps() {
    let sources =
        (0..16).map(|n| flac(&stem_audio(n % 8, if n < 8 { 1.0 } else { -1.0 }))).collect();
    let mut stage = Stage::new(sources);
    stage.blocks(20, 2);
    stage.engine.play(0);

    let mut dice = Dice(31);
    let (mut worst, mut loudest, mut jumps) = (0.0_f32, 0.0_f32, 0);
    for n in 0..12_000 {
        if n % 60 == 0 {
            let when = [When::Now, When::Beat, When::Bar][dice.roll(3) as usize];
            stage.engine.jump(i64::from(dice.roll(LENGTH as u32)), when);
            stage.engine.play(0);
            jumps += 1;
        }
        worst = worst.max(peak(&stage.block(1)));
        loudest = loudest.max(stage.engine.stem_level(3, 0));
    }
    assert_eq!(jumps, 200);
    assert_eq!(stage.engine.status().dropouts, 0);
    assert!(loudest > 0.05, "las pistas estaban calladas");
    assert!(worst < 1e-6, "residuo de {worst}");
}

#[test]
fn what_sounds_is_what_the_file_has_at_that_point() {
    let original = stem_audio(4, 1.0);
    let mut stage = Stage::new(vec![flac(&original)]);
    stage.blocks(20, 2);
    stage.engine.play(0);
    let mut dice = Dice(8);
    let latency = stage.engine.latency();
    for _ in 0..100 {
        stage.engine.jump(i64::from(dice.roll(LENGTH as u32 - 60_000)), When::Now);
        stage.blocks(30, 1);
        let position = stage.engine.status().position as usize - latency;
        let out = stage.block(1);
        let expected = &original[position * 2..(position + 128) * 2];
        for (n, frame) in expected.chunks_exact(2).enumerate() {
            assert_eq!([out[n], out[128 + n]], [frame[0], frame[1]]);
        }
    }
}

#[test]
fn after_a_disk_hiccup_everything_comes_back_in_place() {
    let original = stem_audio(2, 1.0);
    let mut stage = Stage::new(vec![flac(&original)]);
    stage.blocks(20, 2);
    stage.engine.play(0);
    stage.blocks(100, 1);
    // El disco no responde durante un segundo y medio.
    stage.blocks(500, 0);
    assert_eq!(stage.engine.status().dropouts, 1);
    stage.blocks(50, 1);
    assert_eq!(stage.engine.status().dropouts, 1);

    let position = stage.engine.status().position as usize - stage.engine.latency();
    let out = stage.block(1);
    let expected: Vec<f32> = original[position * 2..].chunks(2).take(128).map(|f| f[0]).collect();
    assert_eq!(out[..128], expected);
}

/// Una pista de otro largo, o que deja de poder leerse, no arrastra a las demás.
#[test]
fn a_bad_stem_does_not_take_the_others_down() {
    struct Unplugged(Vec<u8>, Arc<AtomicBool>);
    impl Source for Unplugged {
        fn len(&self) -> u64 {
            self.0.len() as u64
        }
        fn read_at(&self, offset: u64, buf: &mut [u8]) -> std::io::Result<usize> {
            if self.1.load(Ordering::Relaxed) {
                return Err(std::io::Error::other("no responde"));
            }
            self.0.read_at(offset, buf)
        }
    }
    let original = stem_audio(1, 1.0);
    let short = &original[..BEAT as usize * 2 * 6];
    let mut writer = FlacWriter::new(Vec::new(), RATE, 2, 16, LENGTH as u64).unwrap();
    writer.write(&stem_audio(5, 1.0)).unwrap();
    let broken = Arc::new(AtomicBool::new(false));
    let bad = Arc::new(Unplugged(writer.finish().unwrap(), broken.clone()));
    let mut stage = Stage::new(vec![flac(&original), flac(short), bad]);
    stage.blocks(20, 2);
    stage.engine.play(0);
    stage.blocks(100, 1);
    assert!(!stage.feeder.stem_failed(2));
    broken.store(true, Ordering::Relaxed);
    stage.engine.jump(LENGTH / 2, When::Now);
    stage.blocks(400, 1);

    let position = stage.engine.status().position as usize - stage.engine.latency();
    let out = stage.block(1);
    // A esa altura solo queda la primera.
    let expected: Vec<f32> = original[position * 2..].chunks(2).take(128).map(|f| f[0]).collect();
    assert_eq!(out[..128], expected);
    assert_eq!(stage.engine.status().dropouts, 0);
    assert_eq!([0, 1, 2].map(|stem| stage.feeder.stem_failed(stem)), [false, false, true]);
}

/// Una pista con un pedazo ilegible sigue en su lugar, y se sabe cuál es.
#[test]
fn a_damaged_stem_is_reported() {
    let original = stem_audio(1, 1.0);
    let mut writer = FlacWriter::new(Vec::new(), RATE, 2, 16, LENGTH as u64).unwrap();
    writer.write(&original).unwrap();
    let mut bytes = writer.finish().unwrap();
    let middle = bytes.len() / 2;
    bytes[middle..middle + 40].fill(0);
    let mut stage = Stage::new(vec![flac(&original), Arc::new(bytes)]);
    stage.blocks(20, 2);
    stage.engine.play(0);
    stage.blocks(100, 1);
    assert_eq!([0, 1].map(|stem| stage.feeder.stem_failed(stem)), [false, false]);
    stage.engine.jump(LENGTH / 2 - BEAT, When::Now);
    stage.blocks(400, 1);
    assert_eq!([0, 1].map(|stem| stage.feeder.stem_failed(stem)), [false, true]);
    assert_eq!(stage.engine.status().dropouts, 0);
}

/// Un archivo a medio guardar se abre igual, pero se sabe antes de tocar.
#[test]
fn half_saved_files_are_noticed_before_playing() {
    let mut writer = FlacWriter::new(Vec::new(), RATE, 2, 16, LENGTH as u64).unwrap();
    writer.write(&stem_audio(1, 1.0)).unwrap();
    let good = writer.finish().unwrap();
    let mut blank = good.clone();
    blank[good.len() / 2..].fill(0);
    let cases = [
        ("está sano", good.clone(), None),
        ("le falta la mitad", good[..good.len() / 2].to_vec(), Some(1)),
        ("le falta un byte", good[..good.len() - 1].to_vec(), Some(1)),
        ("la mitad quedó en blanco", blank, Some(1)),
    ];
    for (case, bytes, broken) in cases {
        let sources: Vec<Arc<dyn Source>> = vec![Arc::new(good.clone()), Arc::new(bytes)];
        let feeder = Feeder::open(sources, Order::default()).expect(case);
        assert_eq!(feeder.first_broken(), broken, "{case}");
    }
}

/// Si el lector se cae tocando, uno nuevo sigue por donde iba y no se nota.
#[test]
fn a_new_reader_takes_over_without_a_gap() {
    let sources = || vec![flac(&stem_audio(3, 1.0)), flac(&stem_audio(3, -1.0))];
    let mut stage = Stage::new(sources());
    stage.blocks(20, 2);
    stage.engine.play(0);
    let mut worst = 0.0_f32;
    let mut played = 0;
    for round in 0..12 {
        for _ in 0..60 {
            worst = worst.max(peak(&stage.block(1)));
            played += u32::from(stage.engine.status().phase == Phase::Playing);
        }
        // Un rato sin nadie que lea: lo que ya estaba listo tiene que alcanzar.
        for _ in 0..15 {
            worst = worst.max(peak(&stage.block(0)));
        }
        stage.feeder = Feeder::open(sources(), Order::default()).ok().unwrap();
        if round % 3 == 2 {
            stage.engine.jump(i64::from(round) * BEAT, When::Now);
        }
    }
    assert!(played > 600);
    assert_eq!(stage.engine.status().dropouts, 0);
    assert!(worst < 1e-6, "residuo de {worst}");
}

#[test]
fn a_file_that_cannot_be_opened_is_named() {
    let good = flac(&stem_audio(0, 1.0));
    let bad: Arc<dyn Source> = Arc::new(b"esto no es audio".repeat(100));
    let error =
        Feeder::open(vec![good.clone(), good, bad], Order::default()).err().map(|(stem, _)| stem);
    assert_eq!(error, Some(2));
}

/// Un multitrack propio no se puede volver a generar: si un archivo se perdió, se toca con los demás.
#[test]
fn what_cannot_be_opened_is_left_in_silence() {
    let original = stem_audio(1, 1.0);
    let lost: Arc<dyn Source> = Arc::new(Vec::new());
    let mut stage = Stage::new(vec![flac(&original)]);
    stage.feeder = Feeder::open_what_works(vec![lost], Order::default());
    stage.blocks(20, 2);
    stage.engine.play(0);
    stage.blocks(100, 1);
    assert!(stage.feeder.stem_failed(0));
    assert_eq!(stage.engine.status().phase, Phase::Playing);
    assert_eq!(stage.engine.status().dropouts, 0);
    assert_eq!(peak(&stage.block(1)), 0.0);
}

/// Los dos hilos a la vez y a velocidad real, como en vivo.
#[test]
fn two_real_threads_do_not_step_on_each_other() {
    let sources: Vec<_> =
        (0..8).map(|n| flac(&stem_audio(n % 4, if n < 4 { 1.0 } else { -1.0 }))).collect();
    let Stage { mut engine, mut audio, mut disk, mut feeder } = Stage::new(sources);
    let finished = Arc::new(AtomicBool::new(false));
    let stop = finished.clone();
    let reader = std::thread::spawn(move || {
        while !stop.load(Ordering::Relaxed) {
            if !feeder.step(&mut disk) {
                std::thread::sleep(Duration::from_millis(2));
            }
        }
    });

    let mut dice = Dice(77);
    let mut out = [0.0; 256];
    let mut worst = 0.0_f32;
    let mut played = 0;
    let start = Instant::now();
    for block in 0_u32..1400 {
        if block % 100 == 20 {
            engine.jump(i64::from(dice.roll(LENGTH as u32)), When::Now);
            engine.play(0);
        }
        engine.process(&mut audio, &mut out);
        worst = worst.max(peak(&out));
        played += u32::from(engine.status().phase == Phase::Playing);
        let due = Duration::from_secs_f64(f64::from(block * 128) / f64::from(RATE));
        std::thread::sleep(due.saturating_sub(start.elapsed()));
    }
    engine.stop(0, Rest::Start);
    finished.store(true, Ordering::Relaxed);
    reader.join().unwrap();
    assert!(played > 1200);
    assert!(worst < 1e-6, "residuo de {worst}");
}
