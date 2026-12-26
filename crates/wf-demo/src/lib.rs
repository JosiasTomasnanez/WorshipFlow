//! La canción de ejemplo.
//!
//! Sirve para probar un equipo sin tener ninguna canción cargada. Es un himno de dominio público
//! y todos los instrumentos se sintetizan en el momento, así que no hay ningún audio guardado.

mod parts;
mod synth;

use serde::Deserialize;

pub const SAMPLE_RATE: u32 = 44_100;

/// Valores por compás que da [`Demo::outline`].
pub const OUTLINE_PER_BAR: usize = 16;
/// Todas las pistas juntas llegan justo hasta arriba, como en una canción de verdad. Más fuerte, el
/// limitador estaría apretando la banda a cada golpe.
const HEADROOM: f32 = 0.56;

/// La ficha de la canción. La interfaz lee el mismo archivo.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Sheet {
    tempo: u32,
    beats_per_bar: usize,
    stems: Vec<StemSheet>,
    sections: Vec<SectionSheet>,
    form: Vec<String>,
    short_form: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct StemSheet {
    id: String,
}

#[derive(Debug, Deserialize)]
struct SectionSheet {
    name: String,
    kind: Kind,
    bars: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Intro,
    Verse,
    Chorus,
    Interlude,
    Ending,
}

/// La canción con sus secciones ya puestas en orden.
pub struct Demo {
    stems: Vec<String>,
    bars: Vec<Bar>,
    /// Cuadros por golpe.
    beat: usize,
    beats_per_bar: usize,
    length: usize,
}

/// Un compás, con el acorde de cada mitad.
#[derive(Debug, Clone)]
struct Bar {
    start: usize,
    chords: [Chord; 2],
    kind: Kind,
    /// Posición dentro de la sección.
    index: usize,
    /// Último compás de la sección.
    last: bool,
    /// Cuántas secciones pasaron: el arreglo crece a medida que avanza la canción.
    section: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Chord {
    /// Nota fundamental, de 0 (do) a 11 (si).
    root: u8,
    /// Distancia de cada nota a la fundamental.
    tones: &'static [u8],
}

impl Demo {
    /// La versión corta dura un minuto y alcanza para probar un equipo.
    pub fn new(short: bool) -> Self {
        let sheet: Sheet = serde_json::from_str(include_str!("../song.json"))
            .expect("la ficha de ejemplo viene con el programa");
        let beat = (SAMPLE_RATE * 60 / sheet.tempo) as usize;
        let bar_length = beat * sheet.beats_per_bar;
        let form = if short { &sheet.short_form } else { &sheet.form };
        let mut bars = Vec::new();
        for (order, name) in form.iter().enumerate() {
            let section = sheet.sections.iter().find(|section| section.name == *name);
            let section = section.expect("la forma solo nombra secciones que existen");
            for (index, chords) in section.bars.iter().enumerate() {
                let mut names = chords.split(' ');
                let first = Chord::parse(names.next().unwrap_or("D"));
                let second = names.next().map_or_else(|| first.clone(), Chord::parse);
                bars.push(Bar {
                    start: bars.len() * bar_length,
                    chords: [first, second],
                    kind: section.kind,
                    index,
                    last: index + 1 == section.bars.len(),
                    section: order,
                });
            }
        }
        Self {
            stems: sheet.stems.into_iter().map(|stem| stem.id).collect(),
            // Después del último compás queda un rato para que se apague el sonido.
            length: bars.len() * bar_length + bar_length,
            bars,
            beat,
            beats_per_bar: sheet.beats_per_bar,
        }
    }

    pub fn stems(&self) -> usize {
        self.stems.len()
    }

    pub fn stem_ids(&self) -> impl Iterator<Item = &str> {
        self.stems.iter().map(String::as_str)
    }

    /// Duración en cuadros.
    pub fn length(&self) -> usize {
        self.length
    }

    /// Genera una pista entera, en estéreo entrelazado.
    pub fn render(&self, stem: usize) -> Vec<f32> {
        let mut samples = parts::render(self, &self.stems[stem]);
        samples.iter_mut().for_each(|sample| *sample *= HEADROOM);
        samples
    }

    /// Qué tan fuerte suena la banda en cada momento, de 0 a 100. Es el dibujo de la canción.
    ///
    /// La interfaz lo lee ya hecho, de `wave.json`: para calcularlo hay que generar todo.
    pub fn outline(&self) -> Vec<u8> {
        let slot = self.beat * self.beats_per_bar / OUTLINE_PER_BAR;
        let mut mix = vec![0.0; self.bars.len() * OUTLINE_PER_BAR * slot * 2];
        for (index, id) in self.stems.iter().enumerate() {
            // El click no es música: aplanaría el dibujo.
            if id != "click" {
                let samples = self.render(index);
                mix.iter_mut().zip(samples).for_each(|(total, sample)| *total += sample);
            }
        }
        let power = |part: &[f32]| part.iter().map(|sample| sample * sample).sum::<f32>();
        let levels: Vec<f32> = mix.chunks_exact(slot * 2).map(|part| power(part).sqrt()).collect();
        let loudest = levels.iter().copied().fold(f32::EPSILON, f32::max);
        levels.iter().map(|level| (level / loudest * 100.0).round() as u8).collect()
    }
}

impl Chord {
    fn parse(name: &str) -> Self {
        let mut letters = name.chars();
        let natural = match letters.next() {
            Some('C') => 0,
            Some('D') => 2,
            Some('E') => 4,
            Some('F') => 5,
            Some('G') => 7,
            Some('A') => 9,
            _ => 11,
        };
        let rest = letters.as_str();
        let (shift, quality) = match rest.strip_prefix('#') {
            Some(quality) => (1, quality),
            None => rest.strip_prefix('b').map_or((0, rest), |quality| (11, quality)),
        };
        let tones: &[u8] = match quality {
            "m" => &[0, 3, 7],
            "7" => &[0, 4, 7, 10],
            "m7" => &[0, 3, 7, 10],
            _ => &[0, 4, 7],
        };
        Self { root: (natural + shift) % 12, tones }
    }

    /// Las primeras `count` notas del acorde desde `lowest` hacia arriba, en números MIDI.
    fn notes(&self, lowest: u8, count: usize) -> Vec<u8> {
        (lowest..128)
            .filter(|note| self.tones.contains(&((note + 12 - self.root) % 12)))
            .take(count)
            .collect()
    }

    /// La fundamental, en la octava que empieza en `lowest`.
    fn bass(&self, lowest: u8) -> u8 {
        lowest + (self.root + 12 - lowest % 12) % 12
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_chord_names() {
        assert_eq!(Chord::parse("D").notes(60, 4), [62, 66, 69, 74]);
        assert_eq!(Chord::parse("A7").notes(57, 4), [57, 61, 64, 67]);
        assert_eq!(Chord::parse("F#m").notes(54, 3), [54, 57, 61]);
        assert_eq!(Chord::parse("Bb").bass(36), 46);
        assert_eq!(Chord::parse("E").bass(40), 40);
    }

    #[test]
    fn the_sheet_is_complete() {
        for short in [true, false] {
            let demo = Demo::new(short);
            assert_eq!(demo.stems(), 16);
            assert_eq!(demo.beat, 31_500);
            assert_eq!(demo.length % (demo.beat * demo.beats_per_bar), 0);
            assert!(demo.bars.iter().filter(|bar| bar.last).count() >= 4);
        }
        assert!(Demo::new(false).length() > 2 * Demo::new(true).length());
    }
}
