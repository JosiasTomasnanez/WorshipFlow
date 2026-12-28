//! Lo que se le hace a cada pista después de tocarla. Todo de a cuadros y con la memoria justa: una canción
//! larga no entraría entera en un celular.

use std::f64::consts::{PI, TAU};

use crate::SAMPLE_RATE;

const RATE: f64 = SAMPLE_RATE as f64;

pub type Frame = [f32; 2];

/// Lo que ya no se oye pasa a ser silencio. Un filtro que se apaga llega a números tan chicos que el
/// procesador tarda cien veces más en cada cuenta.
fn settled(sample: f32) -> f32 {
    if sample.abs() < 1e-15 {
        0.0
    } else {
        sample
    }
}

/// Filtro de dos polos.
#[derive(Debug, Clone)]
pub struct Biquad {
    b: [f32; 3],
    a: [f32; 2],
    state: [f32; 2],
}

impl Biquad {
    pub fn from(b: [f64; 3], a: [f64; 2]) -> Self {
        Self { b: b.map(|value| value as f32), a: a.map(|value| value as f32), state: [0.0; 2] }
    }

    fn design(frequency: f64, q: f64, shape: impl Fn(f64, f64) -> ([f64; 3], [f64; 3])) -> Self {
        let (sin, cos) = (TAU * frequency / RATE).sin_cos();
        let (b, a) = shape(cos, sin / (2.0 * q));
        Self::from(b.map(|value| value / a[0]), [a[1] / a[0], a[2] / a[0]])
    }

    /// Deja pasar lo que está por debajo.
    pub fn low(frequency: f64) -> Self {
        Self::design(frequency, 0.707, |cos, alpha| {
            let half = (1.0 - cos) / 2.0;
            ([half, 2.0 * half, half], [1.0 + alpha, -2.0 * cos, 1.0 - alpha])
        })
    }

    /// Deja pasar lo que está por arriba.
    pub fn high(frequency: f64) -> Self {
        Self::design(frequency, 0.707, |cos, alpha| {
            let half = (1.0 + cos) / 2.0;
            ([half, -2.0 * half, half], [1.0 + alpha, -2.0 * cos, 1.0 - alpha])
        })
    }

    /// Sube o baja una zona, en decibeles.
    pub fn bell(frequency: f64, q: f64, decibels: f64) -> Self {
        let gain = 10_f64.powf(decibels / 40.0);
        Self::design(frequency, q, |cos, alpha| {
            (
                [1.0 + alpha * gain, -2.0 * cos, 1.0 - alpha * gain],
                [1.0 + alpha / gain, -2.0 * cos, 1.0 - alpha / gain],
            )
        })
    }

    pub fn next(&mut self, input: f32) -> f32 {
        let out = self.b[0] * input + self.state[0];
        self.state[0] = settled(self.b[1] * input - self.a[0] * out + self.state[1]);
        self.state[1] = settled(self.b[2] * input - self.a[1] * out);
        out
    }
}

/// El mismo filtro para los dos lados.
#[derive(Debug, Clone)]
pub struct Tone([Biquad; 2]);

impl Tone {
    pub fn new(filter: Biquad) -> Self {
        Self([filter.clone(), filter])
    }

    pub fn next(&mut self, [left, right]: Frame) -> Frame {
        [self.0[0].next(left), self.0[1].next(right)]
    }
}

/// Una vuelta de cinta: lo que entra sale un rato después.
#[derive(Debug, Clone)]
struct Tape {
    samples: Vec<f32>,
    at: usize,
}

impl Tape {
    fn new(length: usize) -> Self {
        Self { samples: vec![0.0; length.max(1)], at: 0 }
    }

    /// Lo que entró hace tantas muestras.
    fn ago(&self, delay: usize) -> f32 {
        let length = self.samples.len();
        let at = self.at + length - delay.min(length);
        self.samples[if at >= length { at - length } else { at }]
    }

    fn ago_between(&self, delay: f32) -> f32 {
        let whole = delay as usize;
        let (near, far) = (self.ago(whole), self.ago(whole + 1));
        near + (delay - whole as f32) * (far - near)
    }

    fn push(&mut self, sample: f32) {
        self.samples[self.at] = sample;
        self.at = if self.at + 1 == self.samples.len() { 0 } else { self.at + 1 };
    }

    /// Lo reparte en el tiempo sin cambiarle el color.
    fn spread(&mut self, input: f32, amount: f32) -> f32 {
        let old = self.ago(self.samples.len());
        let new = input - amount * old;
        self.push(new);
        old + amount * new
    }
}

/// El ambiente de una sala. Es el de Jon Dattorro («Effect Design», 1997): una chapa que vibra, hecha con
/// dos vueltas de ecos que se alimentan entre sí.
pub struct Hall {
    before: Tape,
    bandwidth: f32,
    entry: [Tape; 4],
    halves: [Half; 2],
    phase: f64,
    decay: f32,
    damping: f32,
}

struct Half {
    wobble: Tape,
    first: Tape,
    damped: f32,
    spread: Tape,
    second: Tape,
    /// Lo que le pasa a la otra.
    out: f32,
}

/// Las medidas originales son para esta frecuencia.
const PLATE_RATE: f64 = 29_761.0;
const fn scaled(samples: usize) -> usize {
    (samples as f64 * RATE / PLATE_RATE) as usize
}

impl Hall {
    /// `seconds` es cuánto tarda en apagarse y `dark`, de 0 a 1, cuánto se comen los agudos las paredes.
    pub fn new(seconds: f64, dark: f32) -> Self {
        const WOBBLE: usize = 24;
        let half = |wobble, first, spread, second| Half {
            wobble: Tape::new(scaled(wobble) + WOBBLE),
            first: Tape::new(scaled(first)),
            damped: 0.0,
            spread: Tape::new(scaled(spread)),
            second: Tape::new(scaled(second)),
            out: 0.0,
        };
        // Lo que tarda en dar la vuelta entera: en cada una baja dos veces.
        let lap = (672 + 4453 + 1800 + 3720 + 908 + 4217 + 2656 + 3163) as f64 / PLATE_RATE;
        Self {
            before: Tape::new((0.012 * RATE) as usize),
            bandwidth: 0.0,
            entry: [142, 107, 379, 277].map(|length| Tape::new(scaled(length))),
            halves: [half(672, 4453, 1800, 3720), half(908, 4217, 2656, 3163)],
            phase: 0.0,
            decay: 0.001_f64.powf(lap / (4.0 * seconds)) as f32,
            damping: dark,
        }
    }

    /// Solo el ambiente: el sonido original se suma aparte.
    pub fn next(&mut self, [left, right]: Frame) -> Frame {
        let before = self.before.ago(self.before.samples.len());
        self.before.push(0.5 * (left + right));
        self.bandwidth += 0.85 * (before - self.bandwidth);
        let mut input = self.bandwidth;
        for (tape, amount) in self.entry.iter_mut().zip([0.75, 0.75, 0.625, 0.625]) {
            input = tape.spread(input, amount);
        }
        // Que los ecos se muevan apenas evita que suene a lata.
        self.phase += 0.7 / RATE;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }
        let (sin, cos) = (TAU * self.phase).sin_cos();
        let outs = [self.halves[1].out, self.halves[0].out];
        for ((half, other), swing) in self.halves.iter_mut().zip(outs).zip([sin, cos]) {
            let center = (half.wobble.samples.len() - 24) as f32;
            let old = half.wobble.ago_between(center + 10.0 * swing as f32);
            let new = input + self.decay * other + 0.7 * old;
            half.wobble.push(new);
            let late = half.first.ago(half.first.samples.len());
            half.first.push(old - 0.7 * new);
            half.damped += (1.0 - self.damping) * (late - half.damped);
            let spread = half.spread.spread(half.damped * self.decay, 0.5);
            half.out = half.second.ago(half.second.samples.len());
            half.second.push(spread);
        }
        let [a, b] = &self.halves;
        let at = |tape: &Tape, samples| tape.ago(scaled(samples));
        [
            0.6 * (at(&b.first, 266) + at(&b.first, 2974) - at(&b.spread, 1913)
                + at(&b.second, 1996)
                - at(&a.first, 1990)
                - at(&a.spread, 187)
                - at(&a.second, 1066)),
            0.6 * (at(&a.first, 353) + at(&a.first, 3627) - at(&a.spread, 1228)
                + at(&a.second, 2673)
                - at(&b.first, 2111)
                - at(&b.spread, 335)
                - at(&b.second, 121)),
        ]
    }
}

/// Repite lo que suena, cada vez más bajo y yendo de un lado al otro.
pub struct Echo {
    sides: [Tape; 2],
    dull: [f32; 2],
    thin: [f32; 2],
    keep: f32,
}

impl Echo {
    pub fn new(seconds: f64, keep: f32) -> Self {
        let tape = Tape::new((seconds * RATE) as usize);
        Self { sides: [tape.clone(), tape], dull: [0.0; 2], thin: [0.0; 2], keep }
    }

    pub fn next(&mut self, [left, right]: Frame) -> Frame {
        let length = self.sides[0].samples.len();
        let mut heard = [self.sides[0].ago(length), self.sides[1].ago(length)];
        for (side, sample) in heard.iter_mut().enumerate() {
            // Cada vuelta pierde agudos y graves: se aleja en vez de amontonarse.
            self.dull[side] += 0.32 * (*sample - self.dull[side]);
            self.thin[side] += 0.03 * (self.dull[side] - self.thin[side]);
            *sample = self.dull[side] - self.thin[side];
        }
        self.sides[0].push(0.5 * (left + right) + self.keep * heard[1]);
        self.sides[1].push(self.keep * heard[0]);
        heard
    }
}

/// El parlante giratorio de un órgano: el sonido se acerca y se aleja.
pub struct Rotary {
    tape: Tape,
    phase: f64,
    speed: f64,
}

impl Rotary {
    pub fn new() -> Self {
        Self { tape: Tape::new(128), phase: 0.0, speed: Self::SLOW }
    }

    pub const SLOW: f64 = 0.8;
    pub const FAST: f64 = 6.4;

    /// `toward` es a cuántas vueltas por segundo tiene que llegar: tarda un rato en tomar velocidad.
    pub fn next(&mut self, [left, right]: Frame, toward: f64) -> Frame {
        self.speed += (toward - self.speed) / (0.7 * RATE);
        self.phase += self.speed / RATE;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }
        self.tape.push(0.5 * (left + right));
        let swing = (TAU * self.phase).sin() as f32;
        let ear = |swing: f32| self.tape.ago_between(30.0 + 14.0 * swing) * (1.0 - 0.22 * swing);
        [ear(swing), ear(-swing)]
    }
}

impl Default for Rotary {
    fn default() -> Self {
        Self::new()
    }
}

/// Aprieta los picos, para que la pista se oiga pareja y se le pueda dar más volumen.
pub struct Squeeze {
    level: f32,
    over: f32,
    rise: f32,
    fall: f32,
    amount: f32,
}

impl Squeeze {
    /// Todo lo que pase de `over` crece `ratio` veces menos.
    pub fn new(over: f32, ratio: f32, rise: f64, fall: f64) -> Self {
        let speed = |seconds: f64| 1.0 - (-1.0 / (seconds * RATE)).exp() as f32;
        Self { level: 0.0, over, rise: speed(rise), fall: speed(fall), amount: 1.0 - 1.0 / ratio }
    }

    pub fn next(&mut self, [left, right]: Frame) -> Frame {
        let now = left.abs().max(right.abs());
        let speed = if now > self.level { self.rise } else { self.fall };
        self.level += speed * (now - self.level);
        if self.level <= self.over {
            return [left, right];
        }
        let gain = (self.over / self.level).powf(self.amount);
        [left * gain, right * gain]
    }
}

/// Como un equipo de válvulas: redondea lo que se pasa y le agrega cuerpo.
pub fn warm(sample: f32, drive: f32) -> f32 {
    (sample * drive).tanh() / drive
}

/// Nada pasa de 1. Hasta 0,85 no toca nada; de ahí para arriba, aprieta.
pub fn ceiling(sample: f32) -> f32 {
    const KNEE: f32 = 0.85;
    let size = sample.abs();
    if size <= KNEE {
        return sample;
    }
    let over = (size - KNEE) / (1.0 - KNEE);
    sample.signum() * (KNEE + (1.0 - KNEE) * over.tanh())
}

/// Ganancia de cada lado para poner algo entre la izquierda (-1) y la derecha (1).
pub fn placed(pan: f32) -> Frame {
    let angle = (f64::from(pan) + 1.0) * PI / 4.0;
    [angle.cos() as f32, angle.sin() as f32]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn power(sound: &[Frame]) -> f32 {
        sound.iter().map(|[left, right]| left * left + right * right).sum::<f32>()
            / sound.len() as f32
    }

    fn decibels(ratio: f32) -> f32 {
        10.0 * ratio.log10()
    }

    #[test]
    fn a_room_fades_as_long_as_asked() {
        for seconds in [0.6, 1.5, 2.5] {
            let mut hall = Hall::new(seconds, 0.2);
            let second = SAMPLE_RATE as usize;
            let sound: Vec<Frame> = (0..5 * second)
                .map(|n| hall.next(if n < 64 { [1.0, 1.0] } else { [0.0, 0.0] }))
                .collect();
            let around = |time: f64| {
                let at = (time * RATE) as usize;
                power(&sound[at..at + second / 5])
            };
            let fell = decibels(around(0.2) / around(0.2 + seconds / 2.0));
            // En la mitad del tiempo tiene que haber bajado cerca de la mitad de sesenta decibeles.
            assert!((20.0..45.0).contains(&fell), "{seconds}: {fell}");
            let sides = sound[second / 10..second].iter().fold([0.0; 3], |[l, r, both], frame| {
                [l + frame[0].powi(2), r + frame[1].powi(2), both + frame[0] * frame[1]]
            });
            assert!((0.5..2.0).contains(&(sides[0] / sides[1])), "un lado más fuerte que el otro");
            assert!((sides[2] / (sides[0] * sides[1]).sqrt()).abs() < 0.3, "los dos lados iguales");
        }
    }

    #[test]
    fn echoes_come_back_on_time_and_softer() {
        let mut echo = Echo::new(0.25, 0.5);
        let sound: Vec<Frame> = (0..SAMPLE_RATE as usize)
            .map(|n| echo.next(if n < 32 { [1.0, 1.0] } else { [0.0, 0.0] }))
            .collect();
        let quarter = SAMPLE_RATE as usize / 4;
        let around = |at: usize| power(&sound[at..at + 400]);
        assert!(around(quarter) > 1e-4);
        assert!(around(quarter / 2) < 1e-9);
        assert!(around(2 * quarter) < around(quarter));
        // Va de un lado al otro.
        assert!(sound[quarter + 20][0].abs() > 0.1 && sound[quarter + 20][1].abs() < 1e-6);
        assert!(sound[2 * quarter + 20][1].abs() > sound[2 * quarter + 20][0].abs());
    }

    #[test]
    fn squeezes_only_what_is_too_loud() {
        let mut squeeze = Squeeze::new(0.3, 4.0, 0.005, 0.1);
        assert_eq!(squeeze.next([0.2, -0.2]), [0.2, -0.2]);
        let mut last = [0.0; 2];
        for _ in 0..SAMPLE_RATE {
            last = squeeze.next([0.9, 0.9]);
        }
        assert!((0.35..0.45).contains(&last[0]), "{last:?}");
    }

    #[test]
    fn nothing_goes_over_the_ceiling() {
        assert_eq!(ceiling(0.5), 0.5);
        assert_eq!(ceiling(-0.8), -0.8);
        for loud in [0.9, 1.0, 2.0, 50.0] {
            assert!((0.85..=1.0).contains(&ceiling(loud)));
            assert_eq!(ceiling(-loud), -ceiling(loud));
        }
    }
}
