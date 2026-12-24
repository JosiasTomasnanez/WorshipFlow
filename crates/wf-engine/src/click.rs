use std::f32::consts::TAU;

const LENGTH_SECONDS: f32 = 0.05;

/// Con qué suena el click.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Sound {
    #[default]
    Beep,
    Wood,
    Cowbell,
    Sticks,
}

impl Sound {
    pub const ALL: [Self; 4] = [Self::Beep, Self::Wood, Self::Cowbell, Self::Sticks];
}

/// Qué golpes marca el click, y cómo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Marking {
    pub sound: Sound,
    /// El primero de cada compás suena distinto.
    pub accent: bool,
    /// Suena uno de cada tantos golpes, contando desde el principio del compás.
    pub every: u32,
    /// En cuántos pedazos se parte cada golpe que suena. Los del medio van más suaves.
    pub split: u32,
}

impl Default for Marking {
    fn default() -> Self {
        Self { sound: Sound::Beep, accent: true, every: 1, split: 1 }
    }
}

impl Marking {
    /// Cuántos cuadros después de un golpe van los del medio.
    pub(crate) fn middles(self, interval: i64) -> impl Iterator<Item = i64> {
        let split = i64::from(self.split);
        (1..split).map(move |part| interval * part / split)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Stroke {
    /// El primero del compás.
    First,
    Beat,
    /// Entre un golpe y otro.
    Between,
}

/// El sonido del metrónomo. Todos los golpes están hechos de antes: al tocar no se calcula nada.
pub(crate) struct Click {
    pub marking: Marking,
    strokes: Box<[[Box<[f32]>; 3]]>,
    /// El golpe que está sonando.
    sound: usize,
    stroke: usize,
    /// Próxima muestra a tocar. Al final del sonido queda en silencio.
    at: usize,
    length: usize,
}

impl Click {
    pub fn new(sample_rate: u32) -> Self {
        let length = (sample_rate as f32 * LENGTH_SECONDS) as usize;
        let strokes = Sound::ALL
            .map(|sound| {
                [Stroke::First, Stroke::Beat, Stroke::Between]
                    .map(|stroke| render(sample_rate, length, sound, stroke))
            })
            .into();
        Self { marking: Marking::default(), strokes, sound: 0, stroke: 0, at: length, length }
    }

    pub fn trigger(&mut self, stroke: Stroke) {
        let stroke = match stroke {
            Stroke::First if !self.marking.accent => Stroke::Beat,
            stroke => stroke,
        };
        (self.sound, self.stroke) = (self.marking.sound as usize, stroke as usize);
        self.at = 0;
    }

    pub fn silence(&mut self) {
        self.at = self.length;
    }

    /// Llena `out` (estéreo entrelazado) con lo que sigue.
    pub fn read(&mut self, out: &mut [f32]) {
        let sound = &self.strokes[self.sound][self.stroke];
        let mut rest = sound[self.at..].iter();
        for frame in out.chunks_exact_mut(2) {
            frame.fill(rest.next().copied().unwrap_or(0.0));
        }
        self.at = (self.at + out.len() / 2).min(self.length);
    }
}

/// Un tono que se apaga: cuántas veces la nota, qué tan fuerte y qué tan rápido se va.
type Partial = (f32, f32, f32);

/// Un golpe corto y seco que se distingue por encima de la banda. Los cuatro sonidos se oyen igual de
/// fuertes: cambiarlo no obliga a tocar el volumen. Los signos evitan que todo sume en el mismo instante.
fn render(sample_rate: u32, length: usize, sound: Sound, stroke: Stroke) -> Box<[f32]> {
    const BEEP: &[Partial] = &[(1.0, 1.0, 90.0), (2.76, 0.35, 260.0)];
    const WOOD: &[Partial] = &[(1.0, 1.0, 100.0), (2.42, -0.5, 150.0), (4.1, 0.2, 300.0)];
    // Dos notas que no encajan entre sí, cada una con sus armónicos impares: suena a metal.
    const COWBELL: &[Partial] = &[
        (1.0, 0.7, 55.0),
        (1.48, 1.0, 45.0),
        (3.0, 0.23, 90.0),
        (4.44, 0.33, 75.0),
        (5.0, 0.14, 130.0),
        (7.4, 0.2, 110.0),
    ];
    const STICKS: &[Partial] = &[(1.0, 1.0, 115.0), (1.71, -0.4, 180.0), (3.3, -0.2, 380.0)];
    let (partials, first, beat, knock, level) = match sound {
        Sound::Beep => (BEEP, 1760.0, 1174.7, 0.0, 0.7),
        Sound::Wood => (WOOD, 1180.0, 880.0, -0.2, 0.73),
        Sound::Cowbell => (COWBELL, 700.0, 560.0, 0.1, 0.53),
        Sound::Sticks => (STICKS, 2600.0, 2150.0, 0.25, 0.71),
    };
    let (frequency, level) = match stroke {
        Stroke::First => (first, level),
        Stroke::Beat => (beat, level),
        Stroke::Between => (beat, level * 0.42),
    };
    let rate = sample_rate as f32;
    let mut seed = 0x02F6_E2B1u32;
    (0..length)
        .map(|n| {
            let t = n as f32 / rate;
            let tone: f32 = partials
                .iter()
                // Lo que no entra en la frecuencia del equipo volvería como otra nota.
                .filter(|(multiple, ..)| frequency * multiple < rate * 0.45)
                .map(|(multiple, gain, fall)| {
                    gain * (t * frequency * multiple * TAU).sin() * (-t * fall).exp()
                })
                .sum();
            // El toque: un ruidito que dura dos milésimas.
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            let noise = (seed as f32 / u32::MAX as f32 * 2.0 - 1.0) * (-t * 900.0).exp();
            let attack = (t / 0.0005).min(1.0);
            // Termina exactamente en cero, sin un escalón al final.
            let tail = 1.0 - t / LENGTH_SECONDS;
            level * attack * (tone + knock * noise) * tail
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 44_100.0;

    /// Qué tan fuerte se oye, en decibeles: toda su energía con la curva A, que imita al oído.
    fn loudness(samples: &[f32]) -> f32 {
        let step = RATE / samples.len() as f32;
        let energy: f32 = (1..samples.len() / 2)
            .map(|bin| {
                let turn = TAU * bin as f32 / samples.len() as f32;
                let (sin, cos) =
                    samples.iter().enumerate().fold((0.0, 0.0), |(sin, cos), (n, s)| {
                        let (up, side) = (turn * n as f32).sin_cos();
                        (sin + s * up, cos + s * side)
                    });
                let f = (bin as f32 * step).powi(2);
                let [low, mid, high, top] = [20.6_f32, 107.7, 737.9, 12_194.0].map(|at| at * at);
                let ear =
                    top * f * f / ((f + low) * ((f + mid) * (f + high)).sqrt() * (f + top)) * 1.259;
                (sin * sin + cos * cos) * ear * ear
            })
            .sum();
        10.0 * energy.log10()
    }

    #[test]
    fn every_sound_is_as_loud_as_the_others() {
        let length = (RATE * LENGTH_SECONDS) as usize;
        let render = |sound, stroke| render(RATE as u32, length, sound, stroke);
        let usual = loudness(&render(Sound::Beep, Stroke::Beat));
        for sound in Sound::ALL {
            let [first, beat, between] =
                [Stroke::First, Stroke::Beat, Stroke::Between].map(|stroke| {
                    let samples = render(sound, stroke);
                    let peak = samples.iter().fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
                    // Más arriba lo frenaría el limitador, y con él a la banda.
                    assert!(peak < 0.89, "{sound:?} {stroke:?} llega a {peak}");
                    loudness(&samples) - usual
                });
            assert!(first.abs() < 1.5 && beat.abs() < 1.5, "{sound:?}: {first} y {beat}");
            assert!((-9.0..-6.0).contains(&between), "{sound:?}: {between}");
        }
    }
}
