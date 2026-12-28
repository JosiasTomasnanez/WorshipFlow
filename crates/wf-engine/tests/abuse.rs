//! Lo que no debería pasar nunca en vivo, y que igual no puede dejar a la banda sin pistas.

mod common;

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

use common::{frame_number, noise, song, Dice, Rig, BAR, BEAT, RATE, SECTION};
use wf_engine::{
    Beat, Engine, Marking, Pace, Phase, Rest, Role, Route, Section, Song, Sound, Speech, Telling,
    When,
};

thread_local! {
    static WATCHING: Cell<bool> = const { Cell::new(false) };
    static ALLOCATIONS: Cell<u32> = const { Cell::new(0) };
}

/// Cuenta los pedidos de memoria del hilo que se está mirando.
struct Watcher;

unsafe impl GlobalAlloc for Watcher {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if WATCHING.get() {
            ALLOCATIONS.set(ALLOCATIONS.get() + 1);
        }
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, block: *mut u8, layout: Layout) {
        if WATCHING.get() {
            ALLOCATIONS.set(ALLOCATIONS.get() + 1);
        }
        unsafe { System.dealloc(block, layout) }
    }
}

#[global_allocator]
static WATCHER: Watcher = Watcher;

fn random_order(engine: &mut Engine, dice: &mut Dice, length: i64) {
    let place = i64::from(dice.roll(length.max(1) as u32 + 1000)) - 500;
    let when = [When::Now, When::Beat, When::Bar, When::SectionEnd][dice.roll(4) as usize];
    match dice.roll(23) {
        0..=3 => engine.jump(place, when),
        4 | 5 => engine.play(dice.roll(9)),
        6 => engine.stop(dice.roll(20_000), Rest::Start),
        7 => engine.stop(0, Rest::Here),
        8 => engine.set_loop((dice.roll(3) > 0).then_some(dice.roll(5) as usize)),
        9 => engine.cancel_jump(),
        10 => {
            let route = Route { left: dice.roll(4) as u8, right: dice.roll(4) as u8 };
            engine.set_stem(dice.roll(20) as usize, dice.roll(200) as f32 / 100.0, route);
        }
        11 => engine.set_click(dice.roll(200) as f32 / 100.0, Route::LEFT),
        12 => engine.lower_band(dice.roll(2) == 0, dice.roll(20_000)),
        13 => engine.set_role(dice.roll(20) as usize, Role::ALL[dice.roll(3) as usize]),
        14 => engine.enter(place, dice.roll(9), dice.roll(2) == 0),
        15 => engine.return_band(),
        17 => engine.try_click(),
        18 => engine.follow_shades(dice.roll(3) > 0),
        19 => engine.set_swell(dice.roll(3) > 0),
        20 => engine.set_telling(tellings(dice).unwrap_or_default()),
        21 => {
            if let Some(place) = engine.own_click(dice.roll(2) == 0, dice.roll(30_000) as usize) {
                place.fill(0.5);
            }
        }
        16 => engine.set_marking(Marking {
            sound: Sound::ALL[dice.roll(12) as usize],
            accent: dice.roll(2) == 0,
            every: dice.roll(8),
            split: dice.roll(8),
        }),
        _ => engine.set_master(dice.roll(125) as f32 / 100.0, dice.roll(125) as f32 / 100.0),
    }
}

fn tellings(dice: &mut Dice) -> Option<Telling> {
    [None, Some(Telling::Count), Some(Telling::Name), Some(Telling::Nothing)][dice.roll(4) as usize]
}

/// Dieciséis compases con partes que se adelantan al compás, una que se repite sola y una sin click.
fn eager(stems: usize) -> Song {
    let mut song = song(stems, 16);
    for (section, beats) in song.sections.iter_mut().zip([0, 2, 1, 4]) {
        section.early = beats * BEAT;
    }
    (song.sections[2].hold, song.sections[2].again) = (true, 2 * SECTION + BAR);
    song.sections[2].until = 3 * SECTION - BAR;
    song.sections[3].quiet = true;
    for (at, section) in song.sections.iter_mut().enumerate() {
        section.name = Some(6 + at);
        section.tell = [None, Some(Telling::Name), Some(Telling::Nothing), None][at];
        section.shade = at.checked_sub(1);
        (section.late, section.over) = [(0, 0), (BAR, 0), (0, 0), (BEAT, 2 * BAR)][at];
        section.flows = at % 2 == 0;
        section.from = (at != 2).then_some((3 - at as i64) * SECTION);
    }
    song
}

/// En cada una de tres filas, unas pistas se callan y otras cambian.
fn rows(stems: usize) -> Vec<f32> {
    (0..3 * stems).map(|n| [0.0, 1.0, 0.4, 1.5, 0.7][n % 5]).collect()
}

/// Seis números y tres nombres, que suenan distinto.
fn speech() -> Speech {
    let word = |n: i64| (0..12_000 + n * 2000).map(|at| 0.3 * noise(40, at, 0)).collect();
    Speech { words: (0..9).map(word).collect(), numbers: 6, ends: vec![0, 2, 9, 2], lead: 1500 }
}

#[test]
fn the_audio_thread_never_asks_for_memory() {
    let mut rig = Rig::new(eager(16), noise);
    rig.engine.set_speech(speech());
    rig.engine.set_shades(rows(16));
    rig.engine.set_timecode(Some(1), Pace::Drop, 0.3, 1);
    let mut dice = Dice(5);
    let mut out = [0.0; 256];
    for _ in 0..20_000 {
        WATCHING.set(true);
        if dice.roll(30) == 0 {
            random_order(&mut rig.engine, &mut dice, 16 * BAR);
        }
        rig.engine.process(&mut rig.feed, &mut out);
        WATCHING.set(false);
        rig.feed.work();
    }
    assert_eq!(ALLOCATIONS.get(), 0);
}

#[test]
fn random_orders_never_break_the_engine() {
    fn mirrored(stem: usize, frame: i64, side: usize) -> f32 {
        let level = if stem == 0 { 0.4 } else { -0.4 };
        level * noise(0, frame, side)
    }
    for seed in 1..=60 {
        let mut dice = Dice(seed * 7919);
        // Marcas al azar: desordenadas, repetidas, pegadas y fuera de la canción.
        let length = i64::from(dice.roll(600_000));
        let mark = |dice: &mut Dice| i64::from(dice.roll(700_000)) - 1000;
        let broken = Song {
            stems: 2,
            length,
            beats: (0..dice.roll(60))
                .map(|_| Beat { frame: mark(&mut dice), downbeat: dice.roll(4) == 0 })
                .collect(),
            sections: (0..dice.roll(6))
                .map(|_| Section {
                    start: mark(&mut dice),
                    early: mark(&mut dice) / 4,
                    again: mark(&mut dice),
                    until: mark(&mut dice),
                    hold: dice.roll(3) == 0,
                    quiet: dice.roll(3) == 0,
                    name: (dice.roll(3) > 0).then_some(dice.roll(9) as usize),
                    hint: (dice.roll(3) > 0).then_some(dice.roll(9) as usize),
                    tell: tellings(&mut dice),
                    shade: (dice.roll(3) > 0).then_some(dice.roll(5) as usize),
                    late: mark(&mut dice) / 4,
                    over: mark(&mut dice) / 4,
                    flows: dice.roll(2) == 0,
                    tail: dice.roll(4) == 0,
                    from: (dice.roll(3) > 0).then(|| mark(&mut dice)),
                })
                .collect(),
        };
        let mut rig = Rig::new(broken, mirrored);
        rig.engine.set_speech(speech());
        // Las dos pistas igual, también cuando la fila no tiene sentido. Alguna parte pide una que no hay.
        let odd = [0.0, 0.4, f32::NAN, 1.5, -2.0, f32::INFINITY];
        let rows = (0..4).map(|_| odd[dice.roll(6) as usize]);
        rig.engine.set_shades(rows.flat_map(|gain| [gain; 2]).collect());
        rig.engine.set_voice(0.0, Route::STEREO);
        rig.engine.set_click(0.0, Route::STEREO);
        // Callado, para que no tape lo demás: lo que importa es que no se trabe.
        rig.engine.set_timecode(Some(0), Pace::ALL[seed as usize % 4], 0.0, i64::from(seed % 24));
        rig.blocks(4);
        rig.left.clear();
        rig.right.clear();
        for _ in 0..3000 {
            match dice.roll(24) {
                0 | 1 => random_order(&mut rig.engine, &mut dice, length),
                2 => rig.feed.delay = dice.roll(60),
                3 => rig.feed.speed = u64::from(dice.roll(4)) * 200,
                _ => {}
            }
            // Las dos pistas siempre con la misma mezcla: tienen que anularse.
            rig.engine.set_stem(0, 1.0, Route::STEREO);
            rig.engine.set_stem(1, 1.0, Route::STEREO);
            let role = Role::ALL[seed as usize % 3];
            rig.engine.set_role(0, role);
            rig.engine.set_role(1, role);
            rig.engine.set_click(0.0, Route::STEREO);
            rig.block();
        }
        let worst = rig.left.iter().chain(&rig.right).fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!(worst < 1e-3, "semilla {seed}: residuo de {worst}");

        // Pase lo que pase, después se puede volver a tocar desde el principio.
        rig.feed.speed = 8192;
        rig.feed.delay = 0;
        rig.engine.stop(0, Rest::Start);
        rig.blocks(20);
        assert_eq!(rig.engine.status().phase, Phase::Stopped, "semilla {seed}");
        assert_eq!(rig.engine.status().position, 0, "semilla {seed}");
        rig.engine.play(0);
        rig.blocks(10);
        assert!(length < 1000 || rig.engine.status().phase == Phase::Playing, "semilla {seed}");
    }
}

/// Cada sistema pide el audio en tramos de distinto tamaño. Tiene que sonar igual en todos.
#[test]
fn the_block_size_does_not_change_the_result() {
    let render = |size: usize| {
        let mut rig = Rig::new(eager(2), noise);
        rig.engine.set_speech(speech());
        rig.engine.set_shades(rows(2));
        rig.engine.set_timecode(Some(0), Pace::P25, 0.1, 1);
        rig.blocks(20);
        rig.engine.set_loop(Some(1));
        rig.engine.jump(SECTION + BAR, When::Now);
        rig.engine.set_loop(Some(1));
        rig.blocks(20);
        rig.engine.play(4);
        let mut heard = Vec::new();
        while heard.len() < 20 * RATE as usize {
            let mut out = vec![0.0; size * 2];
            rig.engine.process(&mut rig.feed, &mut out);
            heard.extend_from_slice(&out[..size]);
            rig.feed.work();
        }
        heard.truncate(20 * RATE as usize);
        heard
    };
    let reference = render(128);
    assert!(reference.iter().any(|sample| sample.abs() > 0.1));
    for size in [1000, 64, 480, 2048, 37] {
        let other = render(size);
        let worst = reference.iter().zip(&other).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(worst < 1e-4, "con {size} cuadros cambia hasta {worst}");
    }
}

#[test]
fn an_empty_song_does_nothing_at_all() {
    let mut rig = Rig::new(Song::default(), frame_number);
    rig.engine.play(4);
    rig.blocks(100);
    rig.engine.jump(5000, When::Bar);
    rig.engine.play(0);
    rig.blocks(100);
    assert!(rig.left.iter().all(|sample| *sample == 0.0));
}
