//! Con pistas que se conocen: se las junta, se las separa y se mira cuánto se parecen a las de verdad.

use std::fs;
use std::io;
use std::sync::{Arc, OnceLock};

use wf_band::score::{Given, Part, Score, Style};
use wf_band::sounds::{Broken, Sounds};
use wf_band::{play, Track};
use wf_decode::{Source, StemReader};
use wf_encode::{FlacWriter, Sink};
use wf_split::{hear, share, Net, Refused, Shared, PARTS};

const BUILT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/web/src/audio/wasm/");
const NAMES: [&str; PARTS] = ["voice", "drums", "bass", "rest"];
const RATE: u32 = 44_100;

fn built(name: &str) -> Vec<u8> {
    fs::read(format!("{BUILT}{name}")).expect("falta `npm run wasm`")
}

fn net(name: &str) -> Net {
    Net::open(&built(&format!("split-{name}.bin"))).unwrap()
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

/// Separa solo con esas redes, y devuelve también cada pista leída de su archivo.
fn separate(song: Vec<u8>, names: &[&str]) -> (Shared, Vec<(u16, Vec<f32>)>) {
    let song: Arc<dyn Source> = Arc::new(song);
    let notes: Vec<Arc<dyn Source>> = names
        .iter()
        .map(|name| {
            let mut notes = Vec::new();
            let mut done = 0.0;
            hear(song.clone(), &net(name), &mut notes, 0, &mut |part| {
                assert!(part >= done && part <= 1.0);
                done = part;
            })
            .unwrap();
            assert_eq!(done, 1.0);
            Arc::new(notes) as Arc<dyn Source>
        })
        .collect();
    let mut files = vec![Vec::new(); names.len()];
    let shared = share(song, &notes, files.iter_mut().collect(), &mut |_| {}).unwrap();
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
    let (shared, tracks) = separate(flac(mix, RATE, 2), &NAMES);
    assert_eq!(shared.frames as usize * 2, mix.len());
    assert!(!shared.damaged);

    // Todas juntas son la canción: no se perdió nada ni se corrió nada.
    let mut all = vec![0.0; mix.len()];
    for (_, track) in &tracks {
        assert_eq!(track.len(), mix.len());
        all.iter_mut().zip(track).for_each(|(sum, one)| *sum += one);
    }
    assert!(alike(mix, &all) > 60.0, "{}", alike(mix, &all));

    // Con menos de 0 sería mejor no haber hecho nada, y con la canción sin separar da eso.
    for (n, least) in [(1, 5.0), (2, 3.0), (3, 5.0)] {
        let (before, after) = (alike(&stems[n], mix), alike(&stems[n], &tracks[n].1));
        assert!(after > least && after > before + 4.0, "{}: {before} y {after}", NAMES[n]);
    }
    // No canta nadie.
    let loud = |track: &[f32]| track.iter().map(|one| one * one).sum::<f32>();
    let voice = loud(&tracks[0].1) / loud(mix);
    assert!(voice < 0.06, "{voice}");
    assert!(shared.parts[0].peak < shared.parts[1].peak);
    assert_eq!(shared.parts[1].outline.len(), (mix.len() / 2).div_ceil(RATE as usize / 20));
}

#[test]
fn the_length_and_the_sides_are_those_of_the_song() {
    let (_, mix) = band();
    // Una sola pista, a otra frecuencia, y que termina justo donde se deja de mirar dos veces.
    for (rate, frames) in [(48_000, 9_000), (RATE, 445 * 1024), (RATE, 509 * 1024), (RATE, 1)] {
        let left: Vec<f32> = mix.iter().step_by(2).take(frames).copied().collect();
        let (shared, tracks) = separate(flac(&left, rate, 1), &["drums", "bass"]);
        assert_eq!(shared.frames as usize, frames);
        let mut all = vec![0.0; frames];
        for (channels, track) in &tracks {
            assert_eq!((*channels, track.len()), (1, frames * 2), "{rate} {frames}");
            all.iter_mut().zip(track.iter().step_by(2)).for_each(|(sum, one)| *sum += one);
        }
        assert!(
            alike(&left, &all) > 37.0 || frames == 1,
            "{rate} {frames}: {}",
            alike(&left, &all)
        );
    }
}

#[test]
fn what_was_cut_goes_on_and_ends_up_the_same() {
    let song: Arc<dyn Source> = Arc::new(flac(&band().1, RATE, 2));
    let net = net("bass");
    let mut whole = Vec::new();
    hear(song.clone(), &net, &mut whole, 0, &mut |_| {}).unwrap();
    // Una mirada anota 448 instantes de 2048 bytes. Se corta antes de la primera, en el medio, justo al borde y al final.
    let look = 448 * 2048;
    assert!(whole.len() > look * 2, "{}", whole.len());
    for cut in [0, 5000, look, look + 5000, look * 2, whole.len() - 1, whole.len()] {
        let mut notes = whole[..cut].to_vec();
        // Lo que ya estaba no se toca: si se lo pisa con otra cosa, se nota.
        hear(song.clone(), &net, &mut notes, cut as u64, &mut |_| {}).unwrap();
        assert!(notes == whole, "{cut}");
    }
    let short: Arc<dyn Source> = Arc::new(flac(&band().1[..RATE as usize * 2], RATE, 2));
    let heard = hear(short, &net, &mut whole.clone(), whole.len() as u64, &mut |_| {});
    assert!(matches!(heard, Err(Refused::Read(_))));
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
    let net = net("bass");
    let heard = hear(song.clone(), &net, &mut Full, 0, &mut |_| {});
    assert!(matches!(heard, Err(Refused::Write(_))));
    let nothing: Arc<dyn Source> = Arc::new(b"esto no es una cancion".to_vec());
    assert!(matches!(hear(nothing, &net, &mut Vec::new(), 0, &mut |_| {}), Err(Refused::Read(_))));
    // Las notas cortadas no se completan con cualquier cosa.
    let notes: Arc<dyn Source> = Arc::new(vec![1_u8; 5000]);
    let shared = share(song, &[notes], vec![Vec::new()], &mut |_| {});
    assert!(matches!(shared, Err(Refused::Read(_))));
}
