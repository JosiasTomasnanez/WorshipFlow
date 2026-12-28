use std::f32::consts::TAU;

/// Con qué suena el click.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Sound {
    #[default]
    Beep,
    Soft,
    Digital,
    Wood,
    Sticks,
    Rim,
    Claves,
    Cowbell,
    Bell,
    Clap,
    Shaker,
    /// El que trajo cada uno, con [`Click::own`]. Mientras no haya ninguno suena el de siempre.
    Own,
}

impl Sound {
    pub const ALL: [Self; 12] = [
        Self::Beep,
        Self::Soft,
        Self::Digital,
        Self::Wood,
        Self::Sticks,
        Self::Rim,
        Self::Claves,
        Self::Cowbell,
        Self::Bell,
        Self::Clap,
        Self::Shaker,
        Self::Own,
    ];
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

/// Los del medio de un golpe van más suaves.
const BETWEEN: f32 = 0.42;
/// Lo más que puede durar un golpe propio, en segundos.
const LONGEST: f32 = 0.5;
/// Si un golpe corta al anterior, lo que quedaba de ese se apaga en un instante. De un salto haría un chasquido.
const LEFTOVER_SECONDS: f32 = 0.0004;
const NOTHING: f32 = 1e-5;

/// El sonido del metrónomo. Todos los golpes están hechos de antes: al tocar no se calcula nada.
pub(crate) struct Click {
    pub marking: Marking,
    /// De cada sonido, el primer golpe del compás y los demás.
    strokes: Box<[[Box<[f32]>; 2]]>,
    /// Hasta dónde llega cada golpe propio. El lugar está pedido de antes: se lo puede cambiar tocando.
    own: [usize; 2],
    /// El golpe que está sonando.
    sound: usize,
    stroke: usize,
    gain: f32,
    /// Próxima muestra a tocar. Al final del sonido queda en silencio.
    at: usize,
    leftover: f32,
    fall: f32,
}

impl Click {
    pub fn new(sample_rate: u32) -> Self {
        let longest = (sample_rate as f32 * LONGEST) as usize;
        let strokes = Sound::ALL
            .map(|sound| {
                [true, false].map(|first| match recipe(sound) {
                    Some(recipe) => render(sample_rate, &recipe, first),
                    None => vec![0.0; longest].into(),
                })
            })
            .into();
        Self {
            marking: Marking::default(),
            strokes,
            own: [0; 2],
            sound: 0,
            stroke: 0,
            gain: 0.0,
            at: usize::MAX,
            leftover: 0.0,
            fall: (-1.0 / (LEFTOVER_SECONDS * sample_rate as f32)).exp(),
        }
    }

    /// Dónde escribir un golpe propio de ese largo. `None` si es más largo de lo que entra.
    pub fn own(&mut self, first: bool, length: usize) -> Option<&mut [f32]> {
        let stroke = usize::from(!first);
        let place = self.strokes[Sound::Own as usize][stroke].get_mut(..length)?;
        self.own[stroke] = length;
        if self.sound == Sound::Own as usize {
            self.at = usize::MAX;
        }
        Some(place)
    }

    pub fn trigger(&mut self, stroke: Stroke) {
        self.leftover = self.sample();
        self.stroke = usize::from(stroke != Stroke::First || !self.marking.accent);
        self.gain = if stroke == Stroke::Between { BETWEEN } else { 1.0 };
        self.sound = self.marking.sound as usize;
        if self.marking.sound == Sound::Own && self.own.contains(&0) {
            self.sound = Sound::Beep as usize;
        }
        self.at = 0;
    }

    pub fn silence(&mut self) {
        (self.at, self.leftover) = (usize::MAX, 0.0);
    }

    fn sounding(&self) -> &[f32] {
        let sound = &self.strokes[self.sound][self.stroke];
        if self.sound == Sound::Own as usize {
            &sound[..self.own[self.stroke]]
        } else {
            sound
        }
    }

    /// Lo que está por sonar.
    fn sample(&self) -> f32 {
        self.leftover + self.sounding().get(self.at).map_or(0.0, |sample| sample * self.gain)
    }

    /// Llena `out` (estéreo entrelazado) con lo que sigue.
    pub fn read(&mut self, out: &mut [f32]) {
        let (gain, fall, mut leftover) = (self.gain, self.fall, self.leftover);
        let mut rest = self.sounding().get(self.at..).unwrap_or_default().iter();
        for frame in out.chunks_exact_mut(2) {
            frame.fill(rest.next().map_or(0.0, |sample| sample * gain) + leftover);
            leftover = if leftover.abs() > NOTHING { leftover * fall } else { 0.0 };
        }
        self.leftover = leftover;
        self.at = self.at.saturating_add(out.len() / 2);
    }
}

/// Un tono que se apaga: cuántas veces la nota, qué tan fuerte y qué tan rápido se va.
type Partial = (f32, f32, f32);

/// Cómo está hecho un sonido.
#[derive(Clone, Copy)]
struct Recipe {
    /// La nota del primer golpe del compás, y la de los demás.
    notes: [f32; 2],
    partials: &'static [Partial],
    /// El toque: un ruidito que dura dos milésimas.
    knock: f32,
    /// Ruido entre dos alturas, contadas en notas, y qué tan rápido se va.
    hiss: Option<(f32, f32, f32)>,
    /// Cuándo pega el ruido, en segundos. Dos manos nunca llegan juntas.
    hits: &'static [f32],
    /// Cuánto tarda en llegar a lo más fuerte.
    attack: f32,
    level: f32,
    seconds: f32,
}

const PLAIN: Recipe = Recipe {
    notes: [1.0, 1.0],
    partials: &[],
    knock: 0.0,
    hiss: None,
    hits: &[0.0],
    attack: 0.0005,
    level: 1.0,
    seconds: 0.05,
};

/// Golpes cortos y secos que se distinguen por encima de la banda. Se oyen todos igual de fuertes: cambiarlo no
/// obliga a tocar el volumen. Los signos evitan que todo sume en el mismo instante.
fn recipe(sound: Sound) -> Option<Recipe> {
    Some(match sound {
        Sound::Beep => Recipe {
            notes: [1760.0, 1174.7],
            partials: &[(1.0, 1.0, 90.0), (2.76, 0.35, 260.0)],
            level: 0.7,
            ..PLAIN
        },
        // Redondo y más grave, para quien lo lleva en el oído todo el ensayo.
        Sound::Soft => Recipe {
            notes: [880.0, 622.3],
            partials: &[(1.0, 1.0, 55.0), (2.0, 0.12, 90.0)],
            attack: 0.004,
            level: 0.76,
            seconds: 0.09,
            ..PLAIN
        },
        // Como los de los relojes: los armónicos impares lo hacen cuadrado.
        Sound::Digital => Recipe {
            notes: [2637.0, 1975.5],
            partials: &[(1.0, 1.0, 45.0), (3.0, 0.33, 45.0), (5.0, 0.2, 45.0), (7.0, 0.14, 45.0)],
            level: 0.5,
            seconds: 0.04,
            ..PLAIN
        },
        Sound::Wood => Recipe {
            notes: [1180.0, 880.0],
            partials: &[(1.0, 1.0, 100.0), (2.42, -0.5, 150.0), (4.1, 0.2, 300.0)],
            knock: -0.2,
            level: 0.73,
            ..PLAIN
        },
        Sound::Sticks => Recipe {
            notes: [2600.0, 2150.0],
            partials: &[(1.0, 1.0, 115.0), (1.71, -0.4, 180.0), (3.3, -0.2, 380.0)],
            knock: 0.25,
            level: 0.71,
            ..PLAIN
        },
        // El palo cruzado sobre el borde del redoblante.
        Sound::Rim => Recipe {
            notes: [540.0, 440.0],
            partials: &[(1.0, 0.7, 80.0), (3.66, 0.9, 85.0), (6.1, -0.3, 260.0)],
            knock: 0.2,
            level: 0.59,
            ..PLAIN
        },
        Sound::Claves => Recipe {
            notes: [3136.0, 2349.3],
            partials: &[(1.0, 1.0, 34.0), (2.75, 0.08, 120.0)],
            level: 0.4,
            seconds: 0.1,
            ..PLAIN
        },
        // Dos notas que no encajan entre sí, cada una con sus armónicos impares: suena a metal.
        Sound::Cowbell => Recipe {
            notes: [700.0, 560.0],
            partials: &[
                (1.0, 0.7, 55.0),
                (1.48, 1.0, 45.0),
                (3.0, 0.23, 90.0),
                (4.44, 0.33, 75.0),
                (5.0, 0.14, 130.0),
                (7.4, 0.2, 110.0),
            ],
            knock: 0.1,
            level: 0.53,
            ..PLAIN
        },
        // Una barra de metal: queda sonando un momento.
        Sound::Bell => Recipe {
            notes: [2093.0, 1568.0],
            partials: &[(1.0, 1.0, 16.0), (2.76, 0.3, 30.0), (5.4, 0.12, 60.0)],
            level: 0.28,
            seconds: 0.25,
            ..PLAIN
        },
        Sound::Clap => Recipe {
            notes: [1.35, 1.0],
            hiss: Some((900.0, 2600.0, 160.0)),
            hits: &[0.0, 0.008, 0.017],
            level: 2.9,
            seconds: 0.08,
            ..PLAIN
        },
        Sound::Shaker => Recipe {
            notes: [1.25, 1.0],
            hiss: Some((4500.0, 9000.0, 40.0)),
            attack: 0.004,
            level: 4.65,
            seconds: 0.08,
            ..PLAIN
        },
        Sound::Own => return None,
    })
}

fn render(sample_rate: u32, recipe: &Recipe, first: bool) -> Box<[f32]> {
    let rate = sample_rate as f32;
    let note = recipe.notes[usize::from(!first)];
    let mut noise = {
        let mut seed = 0x02F6_E2B1u32;
        move || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as f32 / u32::MAX as f32 * 2.0 - 1.0
        }
    };
    let (low, high, fall) = recipe.hiss.unwrap_or_default();
    let [rise, soft] = [low, high].map(|edge| 1.0 - (-TAU * edge * note / rate).exp());
    let mut filter = [0.0_f32; 4];
    (0..(rate * recipe.seconds) as usize)
        .map(|n| {
            let t = n as f32 / rate;
            let tone: f32 = recipe
                .partials
                .iter()
                // Lo que no entra en la frecuencia del equipo volvería como otra nota.
                .filter(|(multiple, ..)| note * multiple < rate * 0.45)
                .map(|(multiple, gain, fall)| {
                    gain * (t * note * multiple * TAU).sin() * (-t * fall).exp()
                })
                .sum();
            let noise = noise();
            let knock = recipe.knock * noise * (-t * 900.0).exp();
            let mut hiss = 0.0;
            if recipe.hiss.is_some() {
                // Dos veces cada filtro: con una sola se colaría de los dos lados.
                filter[0] += soft * (noise - filter[0]);
                filter[1] += soft * (filter[0] - filter[1]);
                filter[2] += rise * (filter[1] - filter[2]);
                let once = filter[1] - filter[2];
                filter[3] += rise * (once - filter[3]);
                let hits = recipe.hits.iter().filter(|hit| **hit <= t);
                hiss = (once - filter[3]) * hits.map(|hit| (-(t - hit) * fall).exp()).sum::<f32>();
            }
            let attack = (t / recipe.attack).min(1.0);
            // Termina exactamente en cero, sin un escalón al final.
            let tail = 1.0 - t / recipe.seconds;
            recipe.level * attack * (tone + knock + hiss) * tail
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 44_100.0;

    /// Qué tan fuerte se oye, en decibeles: toda su energía con la curva A, que imita al oído.
    fn loudness(samples: &[f32]) -> f32 {
        let pole = |edge: f32| 1.0 - (-TAU * edge / RATE).exp();
        let mut cut = [20.6, 20.6, 107.7, 737.9].map(|edge| (pole(edge), 0.0_f32));
        let mut top = [12_194.0, 12_194.0].map(|edge| (pole(edge), 0.0_f32));
        let ear = |sample: f32| {
            let above = cut.iter_mut().fold(sample, |sample, (pole, below)| {
                *below += *pole * (sample - *below);
                sample - *below
            });
            top.iter_mut().fold(above, |sample, (pole, now)| {
                *now += *pole * (sample - *now);
                *now
            }) * 1.259
        };
        let energy: f32 = samples.iter().copied().map(ear).map(|sample| sample * sample).sum();
        10.0 * energy.log10()
    }

    fn peak(samples: &[f32]) -> f32 {
        samples.iter().fold(0.0_f32, |peak, sample| peak.max(sample.abs()))
    }

    #[test]
    fn every_sound_is_as_loud_as_the_others() {
        let usual = recipe(Sound::Beep).map(|beep| render(RATE as u32, &beep, false)).unwrap();
        let mut uneven = Vec::new();
        for sound in Sound::ALL {
            let Some(recipe) = recipe(sound) else { continue };
            for first in [true, false] {
                let samples = render(RATE as u32, &recipe, first);
                let (peak, more) = (peak(&samples), loudness(&samples) - loudness(&usual));
                // Más arriba lo frenaría el limitador, y con él a la banda.
                if peak > 0.89 || more.abs() > 1.0 {
                    uneven.push(format!("{sound:?} {first}: {more:.2} dB, llega a {peak:.2}"));
                }
            }
        }
        assert!(uneven.is_empty(), "{uneven:#?}");
    }

    /// Lo que se oye si suena un golpe, y a los `gap` cuadros otro.
    fn two(click: &mut Click, gap: usize) -> Vec<f32> {
        let mut heard = vec![0.0; 2 * (gap + RATE as usize / 2)];
        let (before, after) = heard.split_at_mut(2 * gap);
        click.trigger(Stroke::First);
        click.read(before);
        click.trigger(Stroke::Between);
        click.read(after);
        heard.iter().step_by(2).copied().collect()
    }

    #[test]
    fn a_stroke_over_another_does_not_pop() {
        let mut click = Click::new(RATE as u32);
        for sound in [Sound::Bell, Sound::Claves, Sound::Soft] {
            click.marking.sound = sound;
            let steepest = |heard: &[f32]| {
                heard.windows(2).map(|two| (two[1] - two[0]).abs()).fold(0.0, f32::max)
            };
            let alone = steepest(&two(&mut click, RATE as usize / 2));
            for gap in 400..440 {
                let heard = two(&mut click, gap);
                assert!(steepest(&heard) < 1.2 * alone, "{sound:?} a los {gap}");
                assert_eq!(heard.last(), Some(&0.0));
            }
        }
    }

    #[test]
    fn an_own_sound_waits_until_both_strokes_are_there() {
        let mut click = Click::new(RATE as u32);
        click.marking.sound = Sound::Own;
        let heard = |click: &mut Click, stroke| {
            let mut out = [0.0; 200];
            click.silence();
            click.trigger(stroke);
            click.read(&mut out);
            out[2]
        };
        let usual = heard(&mut click, Stroke::Beat);
        assert!(usual != 0.0);
        click.own(false, 50).unwrap().fill(0.5);
        assert_eq!(heard(&mut click, Stroke::Beat), usual);
        click.own(true, 80).unwrap().fill(0.25);
        assert_eq!(heard(&mut click, Stroke::Beat), 0.5);
        assert_eq!(heard(&mut click, Stroke::Between), 0.5 * BETWEEN);
        assert_eq!(heard(&mut click, Stroke::First), 0.25);
        click.marking.accent = false;
        assert_eq!(heard(&mut click, Stroke::First), 0.5);
        assert!(click.own(true, RATE as usize).is_none());
        // Sacarlo no deja a nadie sin click.
        click.own(false, 0).unwrap();
        assert_eq!(heard(&mut click, Stroke::Beat), usual);
    }
}
