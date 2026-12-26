//! El código de tiempo para las luces: una señal que se oye como un zumbido y dice, muchas veces por segundo, por
//! dónde va la canción. Es el LTC de la norma SMPTE 12M.
//!
//! La señal sale solo del lugar de la canción: el mismo lugar da siempre las mismas muestras, se llegue como se
//! llegue. Por eso no hay que acordarse de nada, salvo de no empezar a decir una hora por la mitad.

/// Cuántas veces por segundo se dice la hora. Tiene que ser lo mismo que espera la consola de luces.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Pace {
    P24,
    P25,
    /// 29,97: cada minuto se saltea dos números, salvo uno de cada diez, para no atrasarse.
    Drop,
    #[default]
    P30,
}

impl Pace {
    pub const ALL: [Self; 4] = [Self::P24, Self::P25, Self::Drop, Self::P30];

    /// Las que van en un segundo, como fracción.
    fn ratio(self) -> (i64, i64) {
        match self {
            Self::P24 => (24, 1),
            Self::P25 => (25, 1),
            Self::Drop => (30_000, 1001),
            Self::P30 => (30, 1),
        }
    }

    /// Hasta cuánto cuenta antes de pasar al segundo que sigue.
    fn counted(self) -> i64 {
        match self {
            Self::P24 => 24,
            Self::P25 => 25,
            Self::Drop | Self::P30 => 30,
        }
    }

    fn per_hour(self) -> i64 {
        let every = self.counted() * 3600;
        if self == Self::Drop {
            every - 2 * 54
        } else {
            every
        }
    }

    /// Horas, minutos, segundos y cuadro, para el número `count` contado desde la medianoche.
    fn time(self, count: i64) -> [i64; 4] {
        let count = count.rem_euclid(24 * self.per_hour());
        let count = if self == Self::Drop {
            // De cada diez minutos, el primero está entero y a los otros nueve les faltan dos.
            let (tens, rest) = (count / 17_982, count % 17_982);
            count + 18 * tens + 2 * ((rest - 2).max(0) / 1798)
        } else {
            count
        };
        let seconds = count / self.counted();
        [seconds / 3600, seconds / 60 % 60, seconds % 60, count % self.counted()]
    }
}

const BITS: usize = 80;
/// Cada bit tiene dos mitades: un uno cambia también en el medio.
const HALVES: usize = BITS * 2;
/// Cómo termina cada hora. No se puede confundir con ninguna.
const SYNC: u128 = 0b1011_1111_1111_1100;

/// La hora escrita bit por bit, desde el que sale primero.
fn word(pace: Pace, count: i64) -> u128 {
    let [hours, minutes, seconds, frames] = pace.time(count);
    let mut word = SYNC << 64;
    for (value, at) in [(frames, 0), (seconds, 16), (minutes, 32), (hours, 48)] {
        word |= ((value % 10) as u128) << at | ((value / 10) as u128) << (at + 8);
    }
    if pace == Pace::Drop {
        word |= 1 << 10;
    }
    // Con una cantidad par de unos, cada hora empieza igual que la anterior.
    if word.count_ones() % 2 == 1 {
        word |= 1 << if pace == Pace::P25 { 59 } else { 27 };
    }
    word
}

pub(crate) struct Timecode {
    rate: i64,
    pace: Pace,
    /// Por qué canal de salida va.
    pub channel: usize,
    gain: f32,
    hour: i64,
    /// La hora que se está diciendo, mitad por mitad.
    halves: [f32; HALVES],
    saying: Option<i64>,
    /// Por dónde tendría que seguir. Si no es así, hubo un salto.
    coming: Option<i64>,
    /// Desde qué hora se habla: lo que quedó por la mitad, no se dice.
    from: i64,
}

impl Timecode {
    pub fn new(rate: u32, pace: Pace, channel: usize, gain: f32, hour: i64) -> Self {
        let halves = [0.0; HALVES];
        let rate = i64::from(rate.max(1));
        Self { rate, pace, channel, gain, hour, halves, saying: None, coming: None, from: 0 }
    }

    /// Sigue donde venía el de antes: pedirlo de nuevo, o cambiarle el volumen, no lo corta.
    pub fn after(mut self, before: Option<Self>) -> Self {
        if let Some(before) = before.filter(|one| (one.pace, one.hour) == (self.pace, self.hour)) {
            (self.coming, self.from) = (before.coming, before.from);
        }
        self
    }

    /// No hay nada que decir.
    pub fn rest(&mut self) {
        self.coming = None;
    }

    /// Suma a `out` lo que va desde el cuadro `at`, contado desde donde empieza la canción.
    pub fn write(&mut self, at: i64, out: &mut [f32]) {
        let (over, under) = self.pace.ratio();
        // En una muestra pasan `step` de las `whole` partes que tiene cada mitad.
        let (step, whole) = (HALVES as i64 * over, self.rate * under);
        if self.coming != Some(at) {
            self.from = (at * step + HALVES as i64 * whole - 1).div_euclid(HALVES as i64 * whole);
        }
        self.coming = Some(at + out.len() as i64);
        for (sample, at) in out.iter_mut().zip(at..) {
            let (half, gone) = ((at * step).div_euclid(whole), (at * step).rem_euclid(whole));
            let left = whole - gone;
            let level = self.level(half);
            *sample += if left < step {
                // El cambio cae entre dos muestras. Repartido queda en su lugar, y no en la más cercana.
                let share = left as f32 / step as f32;
                level * share + self.level(half + 1) * (1.0 - share)
            } else {
                level
            };
        }
    }

    fn level(&mut self, half: i64) -> f32 {
        let count = half.div_euclid(HALVES as i64);
        if count < self.from {
            return 0.0;
        }
        let place = half.rem_euclid(HALVES as i64) as usize;
        if place == 0 {
            // Todas empiezan arriba.
            return self.gain;
        }
        if self.saying != Some(count) {
            self.spell(count);
        }
        self.halves[place]
    }

    fn spell(&mut self, count: i64) {
        let word = word(self.pace, count + self.hour * self.pace.per_hour());
        let mut level = -self.gain;
        for (bit, halves) in self.halves.chunks_exact_mut(2).enumerate() {
            level = -level;
            halves[0] = level;
            if word >> bit & 1 == 1 {
                level = -level;
            }
            halves[1] = level;
        }
        self.saying = Some(count);
    }
}

#[cfg(test)]
#[path = "../tests/common/ltc.rs"]
mod ltc;

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 48_000;

    fn listen(signal: &[f32], pace: Pace) -> Vec<(usize, String)> {
        let (over, under) = pace.ratio();
        super::ltc::listen(signal, f64::from(RATE) * under as f64 / over as f64)
    }

    fn written(code: &mut Timecode, at: i64, frames: usize) -> Vec<f32> {
        let mut out = vec![0.0; frames];
        for (block, out) in out.chunks_mut(128).enumerate() {
            code.write(at + block as i64 * 128, out);
        }
        out
    }

    #[test]
    fn says_the_time_of_each_frame_where_it_starts() {
        for (pace, frames) in [(Pace::P24, 2000), (Pace::P25, 1920), (Pace::P30, 1600)] {
            let mut code = Timecode::new(RATE, pace, 0, 0.3, 1);
            let heard = listen(&written(&mut code, 0, 48_000 * 2), pace);
            assert!(heard.len() >= 45, "{pace:?}: {}", heard.len());
            for (start, time) in heard {
                let count = (start + frames / 2) / frames;
                assert!(start.abs_diff(count * frames) <= 1, "{pace:?}: {start}");
                let per = pace.counted() as usize;
                assert_eq!(time, format!("01:00:{:02}:{:02}", count / per, count % per));
            }
        }
    }

    #[test]
    fn dropping_numbers_keeps_up_with_the_clock() {
        let said = |count| {
            let [hours, minutes, seconds, frames] = Pace::Drop.time(count);
            format!("{hours:02}:{minutes:02}:{seconds:02};{frames:02}")
        };
        assert_eq!(said(1799), "00:00:59;29");
        assert_eq!(said(1800), "00:01:00;02");
        assert_eq!(said(17_981), "00:09:59;29");
        assert_eq!(said(17_982), "00:10:00;00");
        assert_eq!(said(107_892), "01:00:00;00");
        // Ninguna se repite ni queda para atrás en todo el día.
        let order = |count| Pace::Drop.time(count).into_iter().fold(0, |sum, one| sum * 60 + one);
        assert!((1..24 * 107_892).all(|count| order(count) > order(count - 1)));
    }

    #[test]
    fn the_count_goes_before_the_hour() {
        let mut code = Timecode::new(RATE, Pace::P30, 0, 0.3, 2);
        let heard = listen(&written(&mut code, -48_000, 96_000), Pace::P30);
        assert_eq!(heard[0].1, "01:59:59:00");
        assert_eq!(heard[29].1, "01:59:59:29");
        assert_eq!(heard[30].1, "02:00:00:00");
        let mut first = Timecode::new(RATE, Pace::P30, 0, 0.3, 0);
        assert_eq!(listen(&written(&mut first, -4800, 9600), Pace::P30)[0].1, "23:59:59:27");
    }

    #[test]
    fn after_a_jump_it_waits_for_a_whole_frame() {
        let mut code = Timecode::new(RATE, Pace::P25, 0, 0.3, 1);
        written(&mut code, 0, 5000);
        // Cae por la mitad de la cuarta.
        let after = written(&mut code, 48_000 + 3 * 1920 + 700, 9600);
        assert!(after[..1220].iter().all(|sample| *sample == 0.0));
        assert_eq!(listen(&after, Pace::P25)[0], (1220, "01:00:01:04".to_string()));
        // Seguir de largo no es un salto, aunque se la pida de a pedazos.
        let on = written(&mut code, 48_000 + 3 * 1920 + 700 + 9600, 512);
        assert!(on.iter().all(|sample| *sample != 0.0));
    }

    #[test]
    fn the_same_place_sounds_the_same() {
        let mut one = Timecode::new(44_100, Pace::Drop, 0, 0.3, 5);
        let mut other = Timecode::new(44_100, Pace::Drop, 0, 0.3, 5);
        let whole = written(&mut one, 0, 88_200);
        written(&mut other, 900_000, 1000);
        let part = written(&mut other, 40_000, 8000);
        let begun = part.iter().position(|sample| *sample != 0.0).unwrap();
        assert!(begun < 1472);
        assert_eq!(part[begun + 1..], whole[40_000 + begun + 1..48_000]);
    }
}
