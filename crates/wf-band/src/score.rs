//! La canción escrita: el compás, el tempo y los acordes de cada parte, puestos en el tiempo.

use serde::Deserialize;

use crate::chord::Chord;
use crate::SAMPLE_RATE;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Score {
    /// Negras por minuto, también en 6/8.
    pub bpm: f64,
    pub beats_per_bar: u32,
    pub beat_unit: u32,
    pub style: Style,
    pub parts: Vec<Part>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Part {
    /// Con cuánta fuerza se toca, de 1 a 4.
    pub strength: u8,
    pub chords: Vec<Given>,
}

/// Un acorde como lo escribieron, y cuántos tiempos del compás dura.
#[derive(Debug, Clone, Deserialize)]
pub struct Given(pub String, pub f64);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Style {
    Calm,
    Steady,
    Driving,
    Cumbia,
}

impl Style {
    pub const ALL: [Self; 4] = [Self::Calm, Self::Steady, Self::Driving, Self::Cumbia];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Meter {
    /// 4/4
    Four,
    /// 3/4
    Three,
    /// 6/8
    Six,
}

impl Meter {
    fn of(beats: u32, unit: u32) -> Option<Self> {
        match (beats, unit) {
            (4, 4) => Some(Self::Four),
            (3, 4) => Some(Self::Three),
            (6, 8) => Some(Self::Six),
            _ => None,
        }
    }

    /// Cuántas semicorcheas tiene un compás. Todo lo que se toca cae en una.
    pub fn steps(self) -> usize {
        match self {
            Self::Four => 16,
            Self::Three | Self::Six => 12,
        }
    }

    /// Cuántas dura un tiempo de los que se escriben.
    fn beat(self) -> usize {
        match self {
            Self::Four | Self::Three => 4,
            Self::Six => 2,
        }
    }
}

/// Lo que se escribió no se puede tocar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Unplayable {
    #[error("no hay ningún compás")]
    Empty,
    #[error("ese compás no se sabe tocar")]
    Meter,
    #[error("ese tempo no es de una canción")]
    Tempo,
    #[error("es demasiado larga")]
    Long,
}

/// Los compases, uno por uno.
#[derive(Debug, Clone)]
pub struct Sheet {
    pub meter: Meter,
    pub style: Style,
    /// Cuántos cuadros dura una semicorchea.
    pub step: f64,
    pub bars: Vec<Bar>,
}

#[derive(Debug, Clone)]
pub struct Bar {
    /// De 1 a 4.
    pub strength: u8,
    /// Qué compás es de su parte, desde 0.
    pub place: usize,
    /// Con qué fuerza se venía, si empieza una parte.
    pub before: Option<u8>,
    /// Con qué fuerza se sigue, si termina una parte.
    pub after: Option<u8>,
    /// El último de la canción: se toca un golpe y se lo deja sonar.
    pub last: bool,
    pub chords: Vec<Slot>,
}

/// Un acorde dentro de un compás, en semicorcheas.
#[derive(Debug, Clone, PartialEq)]
pub struct Slot {
    pub from: usize,
    pub to: usize,
    /// Viene del compás anterior: no se lo vuelve a atacar si no hace falta.
    pub held: bool,
    /// Sin acorde, la banda se calla.
    pub chord: Option<Chord>,
}

impl Bar {
    /// La parte empieza acá.
    pub fn first(&self) -> bool {
        self.place == 0
    }

    /// Lo que suena en esa semicorchea.
    pub fn at(&self, step: usize) -> Option<&Slot> {
        self.chords.iter().find(|slot| (slot.from..slot.to).contains(&step))
    }

    /// Un acorde nuevo empieza justo ahí.
    pub fn changes(&self, step: usize) -> bool {
        self.chords.iter().any(|slot| slot.from == step && !slot.held)
    }
}

/// Más larga que esto no es una canción, y no entraría en un celular.
const LONGEST: f64 = 20.0 * 60.0;
/// Lo que tarda en apagarse el último acorde, en segundos.
pub const TAIL: f64 = 4.0;

impl Score {
    pub fn sheet(&self) -> Result<Sheet, Unplayable> {
        let meter = Meter::of(self.beats_per_bar, self.beat_unit).ok_or(Unplayable::Meter)?;
        if !(30.0..=300.0).contains(&self.bpm) {
            return Err(Unplayable::Tempo);
        }
        let step = f64::from(SAMPLE_RATE) * 60.0 / self.bpm / 4.0;
        let parts: Vec<(u8, Vec<Bar>)> = self
            .parts
            .iter()
            .map(|part| (part.strength.clamp(1, 4), bars(part, meter)))
            .filter(|(_, bars)| !bars.is_empty())
            .collect();
        let count: usize = parts.iter().map(|(_, bars)| bars.len()).sum();
        if count == 0 {
            return Err(Unplayable::Empty);
        }
        if (count * meter.steps()) as f64 * step > LONGEST * f64::from(SAMPLE_RATE) {
            return Err(Unplayable::Long);
        }
        let strengths: Vec<u8> = parts.iter().map(|(strength, _)| *strength).collect();
        let mut sheet = Vec::with_capacity(count);
        for (n, (_, bars)) in parts.into_iter().enumerate() {
            let length = bars.len();
            for mut bar in bars {
                if bar.place == 0 && n > 0 {
                    bar.before = Some(strengths[n - 1]);
                }
                if bar.place + 1 == length {
                    bar.after = strengths.get(n + 1).copied();
                }
                sheet.push(bar);
            }
        }
        if let Some(bar) = sheet.last_mut() {
            bar.last = true;
        }
        Ok(Sheet { meter, style: self.style, step, bars: sheet })
    }
}

fn bars(part: &Part, meter: Meter) -> Vec<Bar> {
    let steps = meter.steps();
    let empty = |place| Bar {
        strength: part.strength.clamp(1, 4),
        place,
        before: None,
        after: None,
        last: false,
        chords: Vec::new(),
    };
    let mut bars: Vec<Bar> = Vec::new();
    let mut at = 0;
    let count = part.chords.len();
    for (n, Given(name, beats)) in part.chords.iter().enumerate() {
        let length = (beats * meter.beat() as f64).round();
        let mut left = if length >= 1.0 { (length as usize).min(64 * steps) } else { 0 };
        if n + 1 == count {
            // El último completa su compás.
            left += (steps - (at + left) % steps) % steps;
        }
        let chord = Chord::parse(name);
        let mut held = false;
        while left > 0 {
            let from = at % steps;
            if from == 0 {
                bars.push(empty(at / steps));
            }
            let to = (from + left).min(steps);
            let slot = Slot { from, to, held, chord: chord.clone() };
            if let Some(bar) = bars.last_mut() {
                bar.chords.push(slot);
            }
            at += to - from;
            left -= to - from;
            held = true;
        }
    }
    bars
}

impl Sheet {
    /// En qué cuadro cae esa semicorchea de ese compás.
    pub fn time(&self, bar: usize, step: usize) -> f64 {
        (bar * self.meter.steps() + step) as f64 * self.step
    }

    /// Cuántos cuadros dura la canción, con lo que tarda en apagarse el final.
    pub fn frames(&self) -> u64 {
        (self.time(self.bars.len(), 0) + TAIL * f64::from(SAMPLE_RATE)).ceil() as u64
    }

    /// Negras por minuto.
    pub fn bpm(&self) -> f64 {
        f64::from(SAMPLE_RATE) * 60.0 / self.step / 4.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn score(meter: (u32, u32), parts: &[(u8, &[(&str, f64)])]) -> Score {
        let part = |(strength, chords): &(u8, &[(&str, f64)])| Part {
            strength: *strength,
            chords: chords.iter().map(|(name, beats)| Given((*name).into(), *beats)).collect(),
        };
        Score {
            bpm: 120.0,
            beats_per_bar: meter.0,
            beat_unit: meter.1,
            style: Style::Steady,
            parts: parts.iter().map(part).collect(),
        }
    }

    /// Desde dónde, hasta dónde, si viene de antes y qué acorde.
    type Written = (usize, usize, bool, Option<u8>);

    fn written(sheet: &Sheet) -> Vec<Vec<Written>> {
        let slot = |slot: &Slot| {
            (slot.from, slot.to, slot.held, slot.chord.as_ref().map(|chord| chord.root))
        };
        sheet.bars.iter().map(|bar| bar.chords.iter().map(slot).collect()).collect()
    }

    #[test]
    fn puts_every_chord_in_its_place() {
        let sheet = score((4, 4), &[(2, &[("G", 4.0), ("D", 2.0), ("Em", 2.0), ("C", 8.0)])]);
        let sheet = sheet.sheet().unwrap();
        assert_eq!(
            written(&sheet),
            [
                vec![(0, 16, false, Some(7))],
                vec![(0, 8, false, Some(2)), (8, 16, false, Some(4))],
                vec![(0, 16, false, Some(0))],
                vec![(0, 16, true, Some(0))],
            ]
        );
        assert_eq!(sheet.time(1, 4), 2.5 * 44_100.0);
        assert_eq!(sheet.frames(), (8 + 4) * 44_100);
    }

    #[test]
    fn a_chord_can_cross_the_bar_line() {
        let sheet =
            score((3, 4), &[(2, &[("G", 2.0), ("D", 3.0), ("N.C.", 1.0)])]).sheet().unwrap();
        assert_eq!(
            written(&sheet),
            [
                vec![(0, 8, false, Some(7)), (8, 12, false, Some(2))],
                vec![(0, 8, true, Some(2)), (8, 12, false, None)],
            ]
        );
    }

    #[test]
    fn the_last_chord_completes_its_bar() {
        let sheet = score((6, 8), &[(2, &[("G", 6.0), ("D", 3.0)]), (3, &[("C", 1.0)])]);
        let sheet = sheet.sheet().unwrap();
        let ends: Vec<usize> = sheet.bars.iter().map(|bar| bar.chords[0].to).collect();
        assert_eq!(ends, [12, 12, 12]);
    }

    #[test]
    fn every_bar_knows_what_surrounds_it() {
        let two: &[(&str, f64)] = &[("G", 4.0), ("D", 4.0)];
        let sheet = score((4, 4), &[(2, two), (9, two), (0, two)]).sheet().unwrap();
        let around: Vec<_> = sheet
            .bars
            .iter()
            .map(|bar| (bar.strength, bar.place, bar.before, bar.after, bar.last))
            .collect();
        assert_eq!(
            around,
            [
                (2, 0, None, None, false),
                (2, 1, None, Some(4), false),
                (4, 0, Some(2), None, false),
                (4, 1, None, Some(1), false),
                (1, 0, Some(4), None, false),
                (1, 1, None, None, true),
            ]
        );
    }

    #[test]
    fn what_cannot_be_played_is_told() {
        let one: &[(&str, f64)] = &[("G", 4.0)];
        assert_eq!(score((4, 4), &[]).sheet().unwrap_err(), Unplayable::Empty);
        assert_eq!(score((4, 4), &[(2, &[])]).sheet().unwrap_err(), Unplayable::Empty);
        let nothing = score((4, 4), &[(2, &[("G", f64::NAN), ("D", -3.0), ("C", 0.1)])]);
        assert_eq!(nothing.sheet().unwrap_err(), Unplayable::Empty);
        assert_eq!(score((7, 8), &[(2, one)]).sheet().unwrap_err(), Unplayable::Meter);
        let fast = Score { bpm: f64::INFINITY, ..score((4, 4), &[(2, one)]) };
        assert_eq!(fast.sheet().unwrap_err(), Unplayable::Tempo);
        let long: Vec<(&str, f64)> = vec![("G", 256.0); 20];
        assert_eq!(score((4, 4), &[(2, &long)]).sheet().unwrap_err(), Unplayable::Long);
    }
}
