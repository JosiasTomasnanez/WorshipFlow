//! Junta todo: quién toca cada pista, con qué instrumentos y cómo se la termina.

use serde::Deserialize;

use crate::effects::{ceiling, warm, Biquad, Echo, Frame, Hall, Rotary, Squeeze, Tone};
use crate::players::{bass, drums, guitars, held, keys, percussion};
use crate::sampler::{Player, Strike, Touch};
use crate::score::Sheet;
use crate::sounds::{Broken, Sounds, Voice};
use crate::SAMPLE_RATE;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Track {
    Drums,
    Percussion,
    Bass,
    Acoustic,
    Electric,
    Piano,
    Organ,
    Strings,
}

impl Track {
    pub const ALL: [Self; 8] = [
        Self::Drums,
        Self::Percussion,
        Self::Bass,
        Self::Acoustic,
        Self::Electric,
        Self::Piano,
        Self::Organ,
        Self::Strings,
    ];

    /// Los dos lados son iguales: alcanza con guardar uno.
    pub fn is_mono(self) -> bool {
        self == Self::Bass
    }

    pub fn strikes(self, sheet: &Sheet) -> Vec<Strike> {
        match self {
            Self::Drums => drums::play(sheet),
            Self::Percussion => percussion::play(sheet),
            Self::Bass => bass::play(sheet),
            Self::Acoustic => guitars::acoustic(sheet),
            Self::Electric => guitars::electric(sheet),
            Self::Piano => keys::piano(sheet),
            Self::Organ => held::organ(sheet),
            Self::Strings => held::strings(sheet),
        }
    }

    /// Los instrumentos que usa, y cómo responde cada uno.
    fn instruments(self) -> Vec<(&'static str, Touch)> {
        let touch =
            |gain, attack, release, dull| Touch { gain, attack, release, dull, plucked: true };
        let held =
            |gain, attack, release, dull| Touch { gain, attack, release, dull, plucked: false };
        match self {
            Self::Drums => {
                const GAINS: [f32; 16] = [
                    1.0, 0.9, 0.85, 1.0, 0.5, 0.2, 0.3, 0.16, 0.62, 0.62, 0.3, 0.24, 0.75, 0.8,
                    0.85, 0.95,
                ];
                let gains = drums::PIECES.into_iter().zip(GAINS);
                gains.map(|(name, gain)| (name, touch(gain, 0.0, 0.12, 5000.0))).collect()
            }
            Self::Percussion => {
                const GAINS: [f32; 13] =
                    [0.3, 0.36, 0.5, 0.34, 0.34, 0.28, 0.5, 0.5, 0.5, 0.36, 0.36, 0.38, 0.38];
                let gains = percussion::PIECES.into_iter().zip(GAINS);
                gains.map(|(name, gain)| (name, touch(gain, 0.0, 0.1, 6000.0))).collect()
            }
            Self::Bass => vec![("bass", touch(1.0, 0.0, 0.12, 1200.0))],
            Self::Acoustic => vec![("acoustic", touch(0.25, 0.0, 0.18, 3000.0))],
            Self::Electric => vec![("electric", touch(0.5, 0.0, 0.2, 2500.0))],
            Self::Piano => vec![("piano", touch(0.35, 0.0, 0.35, 1800.0))],
            Self::Organ => vec![("organ", held(0.2, 0.012, 0.09, 9000.0))],
            Self::Strings => vec![("strings", held(0.23, 0.28, 0.7, 5000.0))],
        }
    }
}

/// Cómo se termina una pista después de tocarla.
struct Finish {
    track: Track,
    tones: Vec<Tone>,
    squeeze: Option<Squeeze>,
    echo: Option<(Echo, f32)>,
    rotary: Option<(Rotary, Vec<f64>)>,
    room: Option<(Hall, f32)>,
    /// Con cuánto cuerpo suena la eléctrica: limpia en lo suave, más áspera en lo fuerte.
    drive: Vec<(f64, f32)>,
    gain: f32,
}

impl Finish {
    fn new(track: Track, sheet: &Sheet) -> Self {
        let seconds = |steps: f64| steps * sheet.step / f64::from(SAMPLE_RATE);
        let mut finish = Self {
            track,
            tones: Vec::new(),
            squeeze: None,
            echo: None,
            rotary: None,
            room: None,
            drive: Vec::new(),
            gain: 1.0,
        };
        let tones = |all: Vec<Biquad>| all.into_iter().map(Tone::new).collect();
        match track {
            Track::Drums => {
                finish.squeeze = Some(Squeeze::new(0.35, 2.5, 0.012, 0.12));
                finish.room = Some((Hall::new(0.7, 0.35), 0.1));
            }
            Track::Percussion => {
                finish.tones = tones(vec![Biquad::high(120.0)]);
                finish.room = Some((Hall::new(0.8, 0.3), 0.1));
            }
            Track::Bass => {
                finish.tones = tones(vec![Biquad::high(32.0), Biquad::bell(90.0, 0.8, 1.5)]);
                finish.squeeze = Some(Squeeze::new(0.18, 3.0, 0.01, 0.15));
            }
            Track::Acoustic => {
                finish.tones = tones(vec![
                    Biquad::high(95.0),
                    Biquad::bell(220.0, 0.9, -2.5),
                    Biquad::high(60.0),
                ]);
                finish.squeeze = Some(Squeeze::new(0.25, 2.0, 0.008, 0.12));
                finish.room = Some((Hall::new(1.1, 0.3), 0.1));
            }
            Track::Electric => {
                finish.tones = tones(vec![Biquad::high(140.0), Biquad::low(6500.0)]);
                // El eco cae en la corchea con puntillo, y llena los huecos del arpegio.
                finish.echo = Some((Echo::new(seconds(3.0).min(0.9), 0.36), 0.42));
                finish.room = Some((Hall::new(1.8, 0.35), 0.16));
            }
            Track::Piano => {
                finish.tones = tones(vec![Biquad::high(45.0), Biquad::bell(280.0, 0.8, -1.5)]);
                finish.room = Some((Hall::new(1.4, 0.3), 0.12));
            }
            Track::Organ => {
                finish.tones = tones(vec![Biquad::high(80.0)]);
                finish.rotary = Some((Rotary::new(), Vec::new()));
                finish.room = Some((Hall::new(1.2, 0.35), 0.14));
            }
            Track::Strings => {
                finish.tones = tones(vec![Biquad::high(110.0), Biquad::bell(2800.0, 0.8, -2.0)]);
                finish.room = Some((Hall::new(2.2, 0.35), 0.28));
            }
        }
        for (index, bar) in sheet.bars.iter().enumerate().filter(|(_, bar)| bar.first()) {
            let from = sheet.time(index, 0);
            finish.drive.push((from, if bar.strength == 4 { 5.0 } else { 0.0 }));
            if let Some((_, speeds)) = &mut finish.rotary {
                speeds.push(from);
                speeds.push(if bar.strength == 4 { Rotary::FAST } else { Rotary::SLOW });
            }
        }
        finish
    }

    fn apply(&mut self, block: &mut [Frame], from: f64) {
        let part = self.drive.partition_point(|(start, _)| *start <= from).saturating_sub(1);
        let drive = self.drive.get(part).map_or(0.0, |(_, drive)| *drive);
        for frame in block {
            for tone in &mut self.tones {
                *frame = tone.next(*frame);
            }
            if self.track == Track::Electric && drive > 0.0 {
                *frame = frame.map(|side| 0.8 * warm(side, drive));
            }
            if let Some(squeeze) = &mut self.squeeze {
                *frame = squeeze.next(*frame);
            }
            if let Some((rotary, speeds)) = &mut self.rotary {
                let speed = speeds.get(2 * part + 1).copied().unwrap_or(Rotary::SLOW);
                *frame = rotary.next(*frame, speed);
            }
            let mut wet = [0.0; 2];
            if let Some((echo, amount)) = &mut self.echo {
                let back = echo.next(*frame);
                wet = back.map(|side| side * *amount);
            }
            let mut out = [frame[0] + wet[0], frame[1] + wet[1]];
            if let Some((hall, amount)) = &mut self.room {
                let room = hall.next(out);
                out = [out[0] + room[0] * *amount, out[1] + room[1] * *amount];
            }
            *frame = out.map(|side| ceiling(side * self.gain));
        }
    }
}

/// Toca una pista de punta a punta. `each` recibe el sonido de a pedazos, con los dos lados entrelazados, y
/// cuánto va, de 0 a 1; si devuelve un error, se deja de tocar.
pub fn play<E: From<Broken>>(
    sounds: &Sounds,
    sheet: &Sheet,
    track: Track,
    mut each: impl FnMut(&[f32], f32) -> Result<(), E>,
) -> Result<(), E> {
    const BLOCK: usize = 8192;
    let strikes = track.strikes(sheet);
    // Se descomprime solo lo que se va a usar.
    let instruments = track.instruments();
    let used = |voice: usize| strikes.iter().any(|strike| strike.voice == voice);
    let mut voices: Vec<Voice> = Vec::new();
    for (voice, (name, _)) in instruments.iter().enumerate() {
        voices.push(if used(voice) { sounds.voice(name)? } else { Voice::new() });
    }
    let touches = instruments.iter().map(|(_, touch)| *touch);
    let mut player = Player::new(voices.iter().zip(touches).collect(), strikes);
    let mut finish = Finish::new(track, sheet);

    let frames = sheet.frames();
    let mut block = vec![[0.0; 2]; BLOCK];
    let mut ready = Vec::with_capacity(BLOCK * 2);
    let mut at = 0;
    while at < frames {
        let length = (frames - at).min(BLOCK as u64) as usize;
        let block = &mut block[..length];
        block.fill([0.0; 2]);
        player.play(block);
        finish.apply(block, at as f64);
        // Lo último que quede sonando se apaga antes de que termine el archivo.
        for (n, frame) in block.iter_mut().enumerate() {
            let left = (frames - at - n as u64) as f32 / (0.8 * SAMPLE_RATE as f32);
            if left < 1.0 {
                *frame = frame.map(|side| side * left);
            }
        }
        ready.clear();
        ready.extend(block.iter().flatten());
        at += length as u64;
        each(&ready, (at as f64 / frames as f64) as f32)?;
    }
    Ok(())
}
