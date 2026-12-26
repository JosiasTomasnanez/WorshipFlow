//! Con pistas que se conocen: se las junta, se las separa y se mira cuánto se parecen a las de verdad.

use std::fs;
use std::io;
use std::sync::{Arc, OnceLock};
use std::thread;

use wf_band::score::{Given, Part, Score, Style};
use wf_band::sounds::{Broken, Sounds};
use wf_band::{play, Track};
use wf_decode::{Source, StemReader};
use wf_encode::{FlacWriter, Sink};
use wf_split::{hear, looks, share, Net, Refused, Shared, PARTS};

const BUILT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/web/src/audio/wasm/");
const NAMES: [&str; PARTS] = ["voz", "batería", "bajo", "lo demás"];
const RATE: u32 = 44_100;

fn built(name: &str) -> Vec<u8> {
    fs::read(format!("{BUILT}{name}")).expect("falta `npm run wasm`")
}

/// Las pistas que toca la banda, y todas juntas.
fn band() -> &'static ([Vec<f32>; PARTS], Vec<f32>) {
    static BAND: OnceLock<([Vec<f32>; PARTS], Vec<f32>)> = OnceLock::new();
    BAND.get_or_init(|| {
        let sounds = Sounds::open(built("instruments.bin")).unwrap();
        let chords = ["G", "D", "Em", "C"].map(|name| Given(name.into(), 4.0));
        let part = |strength| Part { strength, chords: chords.to_vec() };
        let score = Score {
            bpm: 96.0,
            beats_per_bar: 4,
            beat_unit: 4,
            style: Style::Steady,
            parts: vec![part(3), part(4)],
        };
        let sheet = score.sheet().unwrap();
        let mut stems: [Vec<f32>; PARTS] = Default::default();
        for track in Track::ALL {
            let mut sound = Vec::new();
            play(&sounds, &sheet, track, |piece, _| {
                sound.extend_from_slice(piece);
                Ok::<_, Broken>(())
            })
            .unwrap();
            let stem = match track {
                Track::Drums | Track::Percussion => 1,
                Track::Bass => 2,
                _ => 3,
            };
            stems[stem].resize(sound.len(), 0.0);
            stems[stem].iter_mut().zip(&sound).for_each(|(all, one)| *all += one);
        }
        let mut mix = stems[3].clone();
        for stem in &stems[1..3] {
            mix.iter_mut().zip(stem).for_each(|(all, one)| *all += one);
        }
        (stems, mix)
    })
}

fn flac(samples: &[f32], rate: u32, channels: usize) -> Vec<u8> {
    let frames = samples.len() / channels;
    let mut writer = FlacWriter::new(Vec::new(), rate, channels, 16, frames as u64).unwrap();
    writer.write(samples).unwrap();
    writer.finish().unwrap()
}

fn read(file: Vec<u8>) -> (u16, Vec<f32>) {
    let mut reader = StemReader::open(Arc::new(file)).unwrap();
    assert!(reader.is_whole());
    let mut all = vec![0.0; reader.info().frames.unwrap() as usize * 2];
    assert_eq!(reader.read(&mut all).unwrap() * 2, all.len());
    (reader.info().channels, all)
}

/// Arma las pistas, y devuelve también cada una leída de su archivo.
fn put_together(song: Arc<dyn Source>, notes: Vec<Vec<u8>>) -> (Shared, Vec<(u16, Vec<f32>)>) {
    let notes: Vec<_> = notes.into_iter().map(|one| Arc::new(one) as Arc<dyn Source>).collect();
    let mut files: [Vec<u8>; PARTS] = Default::default();
    let mut done = 0.0;
    let shared = share(song, &notes, files.each_mut(), &mut |part| {
        assert!(part >= done && part <= 1.0);
        done = part;
    })
    .unwrap();
    assert_eq!(done, 1.0);
    (shared, files.into_iter().map(read).collect())
}

/// Cuánto más fuerte es lo que tenía que quedar que lo que no, en decibeles.
fn alike(wanted: &[f32], got: &[f32]) -> f32 {
    let power = |all: &mut dyn Iterator<Item = f32>| all.map(|one| one * one).sum::<f32>();
    let off = power(&mut wanted.iter().zip(got).map(|(wanted, got)| wanted - got));
    10.0 * (power(&mut wanted.iter().copied()) / off.max(1e-20)).log10()
}

#[test]
fn a_whole_song_comes_apart_into_its_tracks() {
    let (stems, mix) = band();
    let net = Net::open(&built("split-net.bin")).unwrap();
    let song: Arc<dyn Source> = Arc::new(flac(mix, RATE, 2));
    let sizes = looks(song.clone()).unwrap();
    let mut notes = vec![Vec::new(); sizes.len()];
    thread::scope(|scope| {
        for (which, notes) in notes.iter_mut().enumerate() {
            let (song, net) = (song.clone(), &net);
            scope.spawn(move || hear(song, net, which, notes, &mut |_| {}).unwrap());
        }
    });
    assert_eq!(notes.iter().map(|one| one.len() as u64).collect::<Vec<_>>(), sizes);
    let (shared, tracks) = put_together(song, notes);
    assert_eq!(shared.frames as usize * 2, mix.len());
    assert!(!shared.damaged);

    // Con menos de 0 sería mejor no haber hecho nada, y con la canción sin separar da eso.
    for (n, least) in [(1, 8.0), (2, 8.0), (3, 8.0)] {
        let (before, after) = (alike(&stems[n], mix), alike(&stems[n], &tracks[n].1));
        assert!(after > least && after > before + 6.0, "{}: {before} y {after}", NAMES[n]);
    }
    // No canta nadie: los restos no son una voz.
    assert_eq!(shared.parts[0].peak, 0.0);
    assert!(tracks[0].1.iter().all(|one| *one == 0.0));
    assert_eq!(shared.parts[1].outline.len(), (mix.len() / 2).div_ceil(RATE as usize / 20));
}

/// La fuerza de cada parte y la de la canción, como van al final de las notas.
fn loud(parts: [f32; 4]) -> Vec<u8> {
    parts.map(f32::to_le_bytes).concat()
}

/// Notas inventadas, para no esperar a la red: dicen que la voz es la mitad de la canción, y la batería un cuarto.
fn made_up(song: &[f32], rate: u32, sizes: &[u64]) -> Vec<Vec<u8>> {
    let step = 355 * 1024;
    let whole = f64::from(rate) / f64::from(RATE);
    sizes
        .iter()
        .enumerate()
        .map(|(which, size)| {
            (0..(*size as usize - 16) / 12)
                .flat_map(|n| {
                    let at = ((which * step + n) as f64 * whole) as usize;
                    // La mirada que sigue contesta con los lados al revés: donde se pasa de una a otra, se nota.
                    let side =
                        move |side: usize| song.get(at * 2 + (side + which) % 2).unwrap_or(&0.0);
                    [0.5, 0.25, 0.0]
                        .into_iter()
                        .flat_map(move |some| [some * side(0), some * side(1)])
                })
                .flat_map(|cell: f32| ((cell * 16_384.0).round() as i16).to_le_bytes())
                .chain(loud([0.25, 0.06, 0.0, 1.0]))
                .collect()
        })
        .collect()
}

#[test]
fn all_together_they_are_the_recording() {
    let (_, mix) = band();
    // Una sola pista, a otra frecuencia, de un cuadro, y las que terminan justo donde se deja de mirar dos veces.
    let look = 473 * 1024;
    for (rate, frames, channels) in [
        (48_000, 600_000, 2),
        (48_000, 9_000, 1),
        (32_000, 400_000, 1),
        (RATE, look, 2),
        (RATE, look + 1, 2),
        (RATE, 1, 1),
    ] {
        let some = &mix[..frames * 2];
        let given: Vec<f32> = some.iter().step_by(3 - channels).copied().collect();
        let song: Arc<dyn Source> = Arc::new(flac(&given, rate, channels));
        let notes = made_up(some, rate, &looks(song.clone()).unwrap());
        let (_, whole) = read(flac(&given, rate, channels));
        let (shared, tracks) = put_together(song, notes);
        assert_eq!(shared.frames as usize, frames);
        let mut all = vec![0.0; frames * 2];
        for (own, track) in &tracks {
            assert_eq!((usize::from(*own), track.len()), (channels, frames * 2), "{rate} {frames}");
            all.iter_mut().zip(track).for_each(|(sum, one)| *sum += one);
        }
        // Muestra por muestra. Se guardan con la mitad del detalle, para que entren los picos: puede faltar un escalón.
        let off =
            all.iter().zip(&whole).map(|(all, whole)| (all - whole).abs()).fold(0.0, f32::max);
        assert!(off < 1.01 / 32_768.0, "{rate} {frames}: {}", off * 32_768.0);
    }
}

#[test]
fn passes_little_by_little_from_one_look_to_the_next() {
    // Donde miran las dos, la primera dice que es todo voz, y la segunda que no hay.
    let frames = (355 + 473) * 1024;
    let song: Arc<dyn Source> = Arc::new(flac(&vec![0.5; frames * 2], RATE, 2));
    let sizes = looks(song.clone()).unwrap();
    assert_eq!(sizes.len(), 2);
    let one = |cell: i16, size: u64| -> Vec<u8> {
        let cells = [cell, cell, 0, 0, 0, 0].map(i16::to_le_bytes).concat();
        [cells.repeat((size as usize - 16) / 12), loud([1.0, 0.0, 0.0, 1.0])].concat()
    };
    let (_, tracks) = put_together(song, vec![one(8192, sizes[0]), one(0, sizes[1])]);
    let voice: Vec<f32> = tracks[0].1.iter().step_by(2).copied().collect();
    let (from, to) = (355 * 1024, 473 * 1024);
    assert!(
        voice[..from].iter().all(|one| *one == 0.5) && voice[to..].iter().all(|one| *one == 0.0)
    );
    assert!((voice[(from + to) / 2] - 0.25).abs() < 1e-3);
    assert!(voice[from..to].windows(2).all(|two| two[1] <= two[0] && two[0] - two[1] < 1e-3));
}

/// Un lugar donde no entra nada más.
struct Full;

impl Sink for Full {
    fn write_at(&mut self, _: u64, _: &[u8]) -> io::Result<()> {
        Err(io::Error::other("no hay lugar"))
    }
}

#[test]
fn says_what_went_wrong() {
    let song: Arc<dyn Source> = Arc::new(flac(&band().1[..20_000], RATE, 2));
    let nothing: Arc<dyn Source> = Arc::new(b"esto no es una cancion".to_vec());
    assert!(matches!(looks(nothing), Err(Refused::Read(_))));
    let sinks = || std::array::from_fn(|_| Vec::new());
    // Las notas cortadas, o de otra canción, no se completan con cualquier cosa.
    let short: Arc<dyn Source> = Arc::new(vec![1_u8; 5000]);
    for notes in [vec![], vec![short.clone()], vec![short.clone(), short]] {
        assert!(matches!(share(song.clone(), &notes, sinks(), &mut |_| {}), Err(Refused::Read(_))));
    }
    let whole: Arc<dyn Source> = Arc::new(vec![0_u8; 10_000 * 12 + 16]);
    let shared = share(song, &[whole], [Full, Full, Full, Full], &mut |_| {});
    assert!(matches!(shared, Err(Refused::Write(_))));
}
