//! Los ladrillos con los que se arman los instrumentos.

use crate::SAMPLE_RATE;

const RATE: f64 = SAMPLE_RATE as f64;

pub fn seconds(time: f64) -> usize {
    (time * RATE) as usize
}

pub fn pitch(note: u8) -> f64 {
    440.0 * 2_f64.powf((f64::from(note) - 69.0) / 12.0)
}

/// Azar repetible: la canción suena igual en todos los equipos.
#[derive(Clone)]
pub struct Noise(u32);

impl Noise {
    pub fn new(seed: u32) -> Self {
        Self(seed.wrapping_mul(0x9e37_79b9) | 1)
    }

    /// Entre -1 y 1.
    pub fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

/// Una pista estéreo completa, a la que se le van sumando sonidos.
pub struct Track {
    pub samples: Vec<f32>,
}

impl Track {
    pub fn new(frames: usize) -> Self {
        Self { samples: vec![0.0; frames * 2] }
    }

    /// Suma un sonido mono desde el cuadro `at`. `pan` va de -1 (izquierda) a 1 (derecha).
    pub fn play(&mut self, at: usize, gain: f32, pan: f32, sound: &[f32]) {
        let angle = (pan + 1.0) * std::f32::consts::FRAC_PI_4;
        let (left, right) = (gain * angle.cos(), gain * angle.sin());
        let start = (at * 2).min(self.samples.len());
        for (frame, sample) in self.samples[start..].chunks_exact_mut(2).zip(sound) {
            frame[0] += sample * left;
            frame[1] += sample * right;
        }
    }

    /// Lleva el pico de la pista a `level`.
    pub fn finish(mut self, level: f32) -> Vec<f32> {
        let peak = self.samples.iter().fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
        if peak > 0.0 {
            let gain = level / peak;
            self.samples.iter_mut().for_each(|sample| *sample *= gain);
        }
        self.samples
    }

    pub fn filter(mut self, filter: impl Fn() -> Filter) -> Self {
        let mut sides = [filter(), filter()];
        for frame in self.samples.chunks_exact_mut(2) {
            frame[0] = sides[0].next(frame[0]);
            frame[1] = sides[1].next(frame[1]);
        }
        self
    }

    /// Un parlante que gira: el volumen va y viene de un lado al otro.
    pub fn tremolo(mut self, speed: f64, depth: f32) -> Self {
        let step = speed * std::f64::consts::TAU / RATE;
        for (n, frame) in self.samples.chunks_exact_mut(2).enumerate() {
            let swing = depth * (n as f64 * step).sin() as f32;
            frame[0] *= 1.0 + swing;
            frame[1] *= 1.0 - swing;
        }
        self
    }

    /// Le da ambiente de sala. `amount` es cuánto se mezcla y `size` cuánto dura, en segundos.
    pub fn reverb(mut self, amount: f32, size: f32) -> Self {
        // Ocho ecos de largos sin divisores en común, que se realimentan mezclados entre sí.
        const LENGTHS: [usize; 8] = [1427, 1637, 1867, 2099, 2371, 2689, 3041, 3463];
        let mut lines = LENGTHS.map(|length| vec![0.0_f32; length]);
        let gains = LENGTHS.map(|length| 0.001_f32.powf(length as f32 / RATE as f32 / size));
        let mut damped = [0.0_f32; 8];
        let mut at = [0_usize; 8];
        for frame in self.samples.chunks_exact_mut(2) {
            for n in 0..8 {
                // Los agudos se apagan antes, como en una sala con gente.
                damped[n] += 0.45 * (lines[n][at[n]] * gains[n] - damped[n]);
            }
            let mix = damped.iter().sum::<f32>() * 0.25;
            for n in 0..8 {
                lines[n][at[n]] = frame[n % 2] + damped[n] - mix;
                at[n] = if at[n] + 1 == LENGTHS[n] { 0 } else { at[n] + 1 };
            }
            frame[0] += amount * (damped[0] - damped[2] + damped[4] - damped[6]);
            frame[1] += amount * (damped[1] - damped[3] + damped[5] - damped[7]);
        }
        self
    }
}

/// Un parche: arranca agudo y cae enseguida a su nota.
pub fn drum(from: f64, to: f64, decay: f64) -> Vec<f32> {
    let mut phase = 0.0;
    let mut sound: Vec<f32> = (0..seconds(decay * 1.2))
        .map(|n| {
            let time = n as f64 / RATE;
            let frequency = to + (from - to) * (-time * 34.0).exp();
            phase += frequency * std::f64::consts::TAU / RATE;
            (phase.sin() * 0.001_f64.powf(time / decay)) as f32
        })
        .collect();
    shape(&mut sound, 0.001, 0.02);
    sound
}

/// Una vibración que se apaga sola.
pub struct Partial {
    pub frequency: f64,
    pub level: f64,
    /// Segundos hasta que casi no se oye.
    pub decay: f64,
}

/// Suma de vibraciones: cuerdas golpeadas, campanas, parches.
pub fn struck(partials: impl IntoIterator<Item = Partial>, length: f64) -> Vec<f32> {
    let mut out = vec![0.0_f64; seconds(length)];
    for Partial { frequency, level, decay } in partials {
        if frequency >= RATE * 0.45 {
            continue;
        }
        // Cada vibración es un filtro que resuena: dos cuentas por muestra.
        let radius = 0.001_f64.powf(1.0 / (decay * RATE));
        let angle = frequency * std::f64::consts::TAU / RATE;
        let (first, second) = (2.0 * radius * angle.cos(), radius * radius);
        let (mut last, mut before) = (0.0, -level * angle.sin() / radius);
        for sample in &mut out {
            let now = first * last - second * before;
            *sample += now;
            before = last;
            last = now;
        }
    }
    let mut sound: Vec<f32> = out.into_iter().map(|sample| sample as f32).collect();
    shape(&mut sound, 0.001, 0.05);
    sound
}

/// Cuerda pulsada: una púa de ruido que da vueltas por una cuerda y se va suavizando.
pub fn plucked(note: u8, brightness: f32, length: f64, seed: u32) -> Vec<f32> {
    let period = RATE / pitch(note) - 0.5;
    let size = period as usize;
    let fraction = (period - size as f64) as f32;
    let mut noise = Noise::new(seed);
    let mut soft = 0.0;
    let mut string: Vec<f32> = (0..=size)
        .map(|_| {
            soft += brightness * (noise.next() - soft);
            soft
        })
        .collect();
    let average = string.iter().sum::<f32>() / string.len() as f32;
    string.iter_mut().for_each(|sample| *sample -= average);
    let keep = 0.001_f64.powf(1.0 / (length * pitch(note))) as f32;
    let mut at = 0;
    let mut last = 0.0;
    let mut sound: Vec<f32> = (0..seconds(length))
        .map(|_| {
            let next = if at == size { 0 } else { at + 1 };
            let sample = string[at] + fraction * (string[next] - string[at]);
            let smooth = 0.5 * (sample + last);
            last = sample;
            string[at] = smooth * keep;
            at = next;
            sample
        })
        .collect();
    shape(&mut sound, 0.002, 0.08);
    sound
}

/// Varias ondas diente de sierra apenas desafinadas entre sí: cuerdas, colchones y coros.
pub fn ensemble(note: u8, voices: &[f64], vibrato: f64, frames: usize) -> Vec<f32> {
    let mut out = vec![0.0_f32; frames];
    for (index, cents) in voices.iter().enumerate() {
        let base = pitch(note) * 2_f64.powf(cents / 1200.0) / RATE;
        let mut phase = index as f64 * 0.37 % 1.0;
        let wobble = std::f64::consts::TAU * (4.7 + index as f64 * 0.23) / RATE;
        for (n, sample) in out.iter_mut().enumerate() {
            let step = base * (1.0 + vibrato * (n as f64 * wobble).sin());
            phase += step;
            if phase >= 1.0 {
                phase -= 1.0;
            }
            *sample += (2.0 * phase - 1.0 - edge(phase, step)) as f32;
        }
    }
    out
}

/// Redondea el salto de la onda, que si no agrega silbidos que no están en la nota.
fn edge(phase: f64, step: f64) -> f64 {
    if phase < step {
        let t = phase / step;
        2.0 * t - t * t - 1.0
    } else if phase > 1.0 - step {
        let t = (phase - 1.0) / step;
        t * t + 2.0 * t + 1.0
    } else {
        0.0
    }
}

/// Entrada y salida graduales, en segundos.
pub fn shape(sound: &mut [f32], attack: f64, release: f64) {
    let curve = |n: usize, frames: usize| {
        let x = (n as f32 / frames.max(1) as f32).min(1.0);
        x * x * (3.0 - 2.0 * x)
    };
    let (attack, release, total) = (seconds(attack), seconds(release), sound.len());
    for (n, sample) in sound.iter_mut().enumerate().take(attack) {
        *sample *= curve(n, attack);
    }
    for (n, sample) in sound.iter_mut().rev().enumerate().take(release.min(total)) {
        *sample *= curve(n, release);
    }
}

/// Filtro de dos polos.
pub struct Filter {
    b: [f32; 3],
    a: [f32; 2],
    state: [f32; 2],
}

impl Filter {
    fn new(frequency: f64, q: f64, numerator: impl Fn(f64, f64) -> [f64; 3]) -> Self {
        let angle = std::f64::consts::TAU * frequency / RATE;
        let (sin, cos) = angle.sin_cos();
        let alpha = sin / (2.0 * q);
        let scale = 1.0 / (1.0 + alpha);
        Self {
            b: numerator(cos, alpha).map(|value| (value * scale) as f32),
            a: [(-2.0 * cos * scale) as f32, ((1.0 - alpha) * scale) as f32],
            state: [0.0; 2],
        }
    }

    pub fn low(frequency: f64, q: f64) -> Self {
        Self::new(frequency, q, |cos, _| [(1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0])
    }

    pub fn high(frequency: f64, q: f64) -> Self {
        Self::new(frequency, q, |cos, _| [(1.0 + cos) / 2.0, -(1.0 + cos), (1.0 + cos) / 2.0])
    }

    pub fn band(frequency: f64, q: f64) -> Self {
        Self::new(frequency, q, |_, alpha| [alpha, 0.0, -alpha])
    }

    pub fn next(&mut self, input: f32) -> f32 {
        let out = self.b[0] * input + self.state[0];
        self.state[0] = self.b[1] * input - self.a[0] * out + self.state[1];
        self.state[1] = self.b[2] * input - self.a[1] * out;
        out
    }

    pub fn run(mut self, sound: &mut [f32]) {
        sound.iter_mut().for_each(|sample| *sample = self.next(*sample));
    }
}

/// Ruido que se apaga: platos, escobillas y el cuerpo del redoblante.
pub fn hiss(filter: Filter, decay: f64, length: f64, seed: u32) -> Vec<f32> {
    let mut noise = Noise::new(seed);
    let keep = 0.001_f64.powf(1.0 / (decay * RATE)) as f32;
    let mut level = 1.0;
    let mut sound: Vec<f32> = (0..seconds(length))
        .map(|_| {
            level *= keep;
            noise.next() * level
        })
        .collect();
    filter.run(&mut sound);
    shape(&mut sound, 0.0005, 0.02);
    sound
}

pub fn mix(mut base: Vec<f32>, other: &[f32], gain: f32) -> Vec<f32> {
    if base.len() < other.len() {
        base.resize(other.len(), 0.0);
    }
    base.iter_mut().zip(other).for_each(|(sample, extra)| *sample += extra * gain);
    base
}
