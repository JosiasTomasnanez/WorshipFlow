//! Entiende qué parte de la canción nombra la voz guía: «Verso dos», «Chorus».
//!
//! No transcribe. Un modelo de voz chico se equivoca seguido si puede contestar cualquier cosa, pero elige bien entre
//! las cien frases que dice una guía. Todo pasa en el equipo, sin internet.

mod matrix;
mod net;
mod pack;
mod sound;

use matrix::log_sum;
use net::{Heard, Net, Said};
pub use pack::Damaged;
use pack::{Language, List, Pack, Phrase};
use sound::{listen, FRAMES};

/// Con cuánto silencio adelante se escucha, y cuánto de más a cada lado, en segundos.
const LEAD: f64 = 0.1;
const EDGE: f64 = 0.06;

/// Cuánto se descuenta lo que una frase se parece a no oír nada.
const DISCOUNT: f32 = 0.6;
/// Con menos seguridad que esto no se dice nada: que falte un nombre se nota, y uno equivocado puede pasar de largo.
const SURE: f32 = 0.8;
/// El número se confunde con la cuenta que viene atrás. Sin tanta seguridad, se dice la parte sola: «Coro».
const SURE_NUMBER: f32 = 0.95;
/// Si se dice que no es una parte y era, la parte desaparece: hay que estar más seguro.
const SURE_NONE: f32 = 0.998;
/// Con esto ya no hace falta escuchar otra de las veces que lo dice.
const PLENTY: f32 = 0.98;
/// De cada cosa se escuchan a lo sumo estas veces.
const TIMES: usize = 3;
/// Con cuántas frases alcanza para saber en qué idioma habla.
const FIRST: usize = 5;
/// Un comienzo tanto menos probable que el mejor, en logaritmos, ya no lo alcanza.
const MARGIN: f32 = 12.0;
/// Lo que se descartó en el camino vale tanto menos que lo peor que llegó al final.
const LOST: f32 = 3.0;

pub struct Words {
    net: Net,
    list: List,
}

/// Frases que empiezan igual, mientras se las compara.
struct Branch<'a> {
    /// Cuál es cada una y lo que le falta decir.
    ways: Vec<(usize, &'a [usize])>,
    /// Lo que viene ahora, y atrás de qué.
    piece: usize,
    before: usize,
    /// Qué tan probable es hasta acá, en logaritmos.
    likely: f32,
}

impl Words {
    pub fn open(file: &[u8]) -> Result<Self, Damaged> {
        let mut pack = Pack::open(file)?;
        let net = Net::read(&mut pack)?;
        Ok(Self { net, list: pack.finish()? })
    }

    /// Qué parte nombra cada cosa que dice la voz. De cada una llegan todas las veces que la dice, desde y hasta qué
    /// segundo. Vacío, si no es una parte. `None`, si no se sabe.
    pub fn name(
        &self,
        sound: &[f32],
        rate: u32,
        all: &[Vec<(f64, f64)>],
        mut progress: impl FnMut(f32),
    ) -> Vec<Option<String>> {
        let hear = |&(start, end): &(f64, f64)| {
            let place = |at: f64| ((at * f64::from(rate)).max(0.0) as usize).min(sound.len());
            let (from, to) = (place(start - EDGE), place(end + EDGE));
            self.hear(&sound[from..to.max(from)], rate)
        };
        // Para saber en qué idioma habla, las primeras se prueban en todos. Lo que dieron se guarda.
        let mut first = Vec::new();
        let mut fits = vec![0.0; self.list.languages.len()];
        for said in all.iter().take(FIRST) {
            first.push(said.first().map(|once| self.in_each(&hear(once), &mut fits)));
        }
        let language =
            (0..fits.len()).max_by(|&one, &other| fits[one].total_cmp(&fits[other])).unwrap_or(0);
        all.iter()
            .enumerate()
            .map(|(n, said)| {
                progress(n as f32 / all.len() as f32);
                let again = |once| self.compare(&hear(once), language, MARGIN);
                let times = said.iter().take(TIMES);
                match first.get_mut(n).and_then(Option::take) {
                    Some(mut once) => {
                        let once = once.swap_remove(language);
                        self.choose(language, std::iter::once(once).chain(times.skip(1).map(again)))
                    }
                    None => self.choose(language, times.map(again)),
                }
            })
            .collect()
    }

    /// Cuánto se parece a las frases de cada idioma. A `fits` le suma qué tan bien le queda cada uno: lo que le suena
    /// de entrada, y lo bien que calza en alguna de sus frases.
    fn in_each(&self, heard: &Heard, fits: &mut [f32]) -> Vec<Vec<f32>> {
        let languages = &self.list.languages;
        let start = languages[0].start[0];
        let (_, next) = self.net.say(heard, &mut Said::default(), &[(start, None)]);
        (languages.iter().zip(fits).enumerate())
            .map(|(which, (language, fit))| {
                let alike = self.compare(heard, which, MARGIN);
                let net = alike.iter().zip(&language.phrases);
                *fit += next[language.start[1]]
                    + language.lean
                    + log_sum(net.map(|(one, phrase)| one - DISCOUNT * phrase.plain));
                alike
            })
            .collect()
    }

    /// Escucha las veces que haga falta, hasta estar seguro.
    fn choose(&self, language: usize, times: impl Iterator<Item = Vec<f32>>) -> Option<String> {
        let phrases = &self.list.languages[language].phrases;
        let mut sums = vec![0.0; phrases.len()];
        let mut best = None;
        for alike in times {
            let least = alike.iter().copied().filter(|one| one.is_finite()).fold(0.0, f32::min);
            for ((sum, one), phrase) in sums.iter_mut().zip(alike).zip(phrases) {
                *sum += one.max(least - LOST) - DISCOUNT * phrase.plain;
            }
            let (part, share) = likeliest(&sums, phrases, |part| part);
            let enough = match part {
                None => SURE_NONE,
                Some(part) if part != unnumbered(part) => SURE_NUMBER,
                Some(_) => SURE,
            };
            best = if share > enough {
                Some(part.unwrap_or_default().to_string())
            } else {
                let (part, share) = likeliest(&sums, phrases, unnumbered);
                part.filter(|_| share > SURE).map(String::from)
            };
            if share > PLENTY && best.is_some() {
                break;
            }
        }
        best
    }

    /// Escucha un pedacito, desde donde empieza la palabra.
    fn hear(&self, sound: &[f32], rate: u32) -> Heard {
        let mut all = vec![0.0; (LEAD * f64::from(rate)) as usize];
        // El modelo junta los cuadros de a dos.
        let frames = self.list.frames * 2;
        let most = frames * rate as usize / FRAMES;
        all.extend(sound.iter().take(most.saturating_sub(all.len())));
        self.net.hear(&listen(&all, rate, frames))
    }

    /// Cuánto se parece a cada frase de ese idioma, en logaritmos.
    fn compare(&self, heard: &Heard, language: usize, margin: f32) -> Vec<f32> {
        let Language { start, phrases, .. } = &self.list.languages[language];
        let mut said = Said::default();
        let mut next = Vec::new();
        for (turn, piece) in start.iter().enumerate() {
            (_, next) = self.net.say(heard, &mut said, &[(*piece, turn.checked_sub(1))]);
        }
        let mut found: Vec<Vec<f32>> = vec![Vec::new(); phrases.len()];
        let ways = phrases
            .iter()
            .enumerate()
            .flat_map(|(n, one)| one.ways.iter().map(move |way| (n, way.as_slice())))
            .collect();
        // Todas a la vez, pedacito por pedacito: las que empiezan igual comparten el camino.
        let mut running = vec![Branch { ways, piece: 0, before: 0, likely: 0.0 }];
        let mut first = start.len() - 1;
        let mut best = f32::NEG_INFINITY;
        loop {
            let mut coming: Vec<Branch> = Vec::new();
            for (n, (branch, next)) in
                running.iter().zip(next.chunks_exact(self.list.pieces)).enumerate()
            {
                let from = coming.len();
                for &(phrase, way) in &branch.ways {
                    let Some((&piece, rest)) = way.split_first() else {
                        let whole = branch.likely + next[self.list.end];
                        best = best.max(whole);
                        found[phrase].push(whole);
                        continue;
                    };
                    match coming[from..].iter_mut().find(|one| one.piece == piece) {
                        Some(one) => one.ways.push((phrase, rest)),
                        None => coming.push(Branch {
                            ways: vec![(phrase, rest)],
                            piece,
                            before: first + n,
                            likely: branch.likely + next[piece],
                        }),
                    }
                }
            }
            let top = coming.iter().map(|one| one.likely).fold(best, f32::max);
            coming.retain(|one| one.likely > top - margin);
            if coming.is_empty() {
                break;
            }
            let pieces: Vec<_> = coming.iter().map(|one| (one.piece, Some(one.before))).collect();
            (first, next) = self.net.say(heard, &mut said, &pieces);
            running = coming;
        }
        found.iter().map(|ways| log_sum(ways.iter().copied())).collect()
    }

    /// Cuánto se parece cada frase de cada idioma a no oír nada: silencio, o ruido más o menos fuerte. Se calcula una
    /// sola vez, al armar el archivo.
    pub fn plain(&self) -> Vec<Vec<f32>> {
        const RATE: u32 = 16_000;
        const WORST: f32 = -80.0;
        let mut seed = 1_u32;
        let mut any = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            seed as f32 / u32::MAX as f32 - 0.5
        };
        let nothing = [0.0, 0.01, 0.1].map(|size| {
            // La suma de varios al azar se reparte como el ruido de verdad.
            let noise: Vec<f32> =
                (0..RATE).map(|_| size * (0..12).map(|_| any()).sum::<f32>()).collect();
            self.hear(&noise, RATE)
        });
        (0..self.list.languages.len())
            .map(|language| {
                let all = nothing.each_ref().map(|one| self.compare(one, language, f32::INFINITY));
                let mean = |n: usize| all.iter().map(|one| one[n].max(WORST)).sum::<f32>() / 3.0;
                (0..all[0].len()).map(mean).collect()
            })
            .collect()
    }
}

/// «Coro 2» es un coro.
fn unnumbered(part: &str) -> &str {
    part.trim_end_matches(|one: char| one.is_ascii_digit()).trim_end()
}

/// La parte con más chances, sumando todas las maneras de decirla, y cuántas tiene de uno. `named` dice cuáles se
/// cuentan como la misma.
fn likeliest<'a>(
    sums: &[f32],
    phrases: &'a [Phrase],
    named: impl Fn(&'a str) -> &'a str,
) -> (Option<&'a str>, f32) {
    let all = log_sum(sums.iter().copied());
    let mut parts: Vec<(Option<&str>, f32)> = Vec::new();
    for (sum, phrase) in sums.iter().zip(phrases) {
        let (part, share) = (phrase.part.as_deref().map(&named), (sum - all).exp());
        match parts.iter_mut().find(|one| one.0 == part) {
            Some(one) => one.1 += share,
            None => parts.push((part, share)),
        }
    }
    parts.into_iter().max_by(|one, other| one.1.total_cmp(&other.1)).unwrap_or((None, 0.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn phrase(part: Option<&str>) -> Phrase {
        Phrase { part: part.map(String::from), ways: Vec::new(), plain: 0.0 }
    }

    #[test]
    fn adds_every_way_to_say_the_same_part() {
        let phrases = [Some("Final"), Some("Coro"), Some("Final"), None].map(phrase);
        let shares = [0.3, 0.4, 0.2, 0.1].map(f32::ln);
        let (part, share) = likeliest(&shares, &phrases, |part| part);
        assert_eq!(part, Some("Final"));
        assert!((share - 0.5).abs() < 1e-5);
        assert_eq!(likeliest(&[], &[], |part| part), (None, 0.0));
    }

    #[test]
    fn a_doubtful_number_still_leaves_the_part() {
        let phrases = [Some("Coro"), Some("Coro 2"), Some("Último coro"), None].map(phrase);
        let shares = [0.45, 0.42, 0.1, 0.03].map(f32::ln);
        assert_eq!(likeliest(&shares, &phrases, |part| part).0, Some("Coro"));
        let (part, share) = likeliest(&shares, &phrases, unnumbered);
        assert_eq!(part, Some("Coro"));
        assert!((share - 0.87).abs() < 1e-5);
        assert_eq!(unnumbered("Último coro"), "Último coro");
    }

    #[test]
    fn a_damaged_file_is_refused() {
        let short = |list: &str| {
            let size = (list.len() as u32).to_le_bytes();
            [b"WFW1", size.as_slice(), list.as_bytes()].concat()
        };
        let list =
            r#"{"bits":5,"layers":4,"pieces":9,"frames":9,"longest":9,"end":0,"languages":[]}"#;
        for file in [
            Vec::new(),
            b"<!doctype html>".to_vec(),
            [b"WFW1".as_slice(), &[255; 8]].concat(),
            short("{}"),
            short(list),
        ] {
            assert!(Words::open(&file).is_err());
        }
    }
}
