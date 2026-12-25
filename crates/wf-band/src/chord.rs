//! Los acordes: qué notas tiene cada uno y cómo se los reparte en un instrumento.

/// Un acorde. Las notas van de 0 (do) a 11 (si).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chord {
    pub root: u8,
    /// La nota más grave: la fundamental, o la que dice después de la barra.
    pub bass: u8,
    /// Sus notas, la fundamental primero y las demás de la que más lo distingue a la que menos.
    pub tones: Vec<u8>,
    /// La quinta, si no es una de las que lo distinguen. El bajo se apoya en ella.
    pub fifth: Option<u8>,
}

/// Lo que se va leyendo del nombre, en semitonos desde la fundamental.
struct Reading {
    third: Option<u8>,
    fifth: u8,
    major_seventh: bool,
    diminished: bool,
    more: Vec<u8>,
}

impl Chord {
    /// Lee un cifrado: `Bb`, `F#m7`, `Dsus4`, `G/B`. Lo que no se conoce se deja de lado: es mejor tocar el
    /// acorde más parecido que nada. Sin una nota al principio no hay acorde.
    pub fn parse(name: &str) -> Option<Self> {
        let (root, rest) = note(name.trim())?;
        // Después de la barra va el bajo, salvo en un 6/9.
        let (kind, bass) = match rest.rsplit_once('/').map(|(kind, low)| (kind, note(low))) {
            Some((kind, Some((bass, _)))) => (kind, bass),
            _ => (rest, root),
        };
        let mut read = Reading {
            third: Some(4),
            fifth: 7,
            major_seventh: false,
            diminished: false,
            more: Vec::new(),
        };
        read.kind(kind);
        let Reading { third, fifth, more, .. } = read;
        let mut steps = vec![0];
        steps.extend(third);
        // Una quinta cambiada es parte de su color. La común, en cambio, es la primera que se deja.
        if fifth != 7 {
            steps.push(fifth);
        }
        steps.extend(more);
        if fifth == 7 {
            steps.push(7);
        }
        let mut tones: Vec<u8> = Vec::new();
        for tone in steps.into_iter().map(|step| (root + step) % 12) {
            if !tones.contains(&tone) {
                tones.push(tone);
            }
        }
        Some(Self { root, bass, tones, fifth: Some((root + fifth) % 12) })
    }

    /// Las `count` notas que mejor lo dicen. Un acorde de tres va entero; en los demás, el bajo ya toca la
    /// fundamental y se la puede dejar.
    pub fn essence(&self, count: usize) -> Vec<u8> {
        if self.tones.len() <= count {
            return self.tones.clone();
        }
        self.tones[1..].iter().copied().take(count).collect()
    }
}

/// La nota del principio, y lo que sigue.
fn note(name: &str) -> Option<(u8, &str)> {
    let mut letters = name.chars();
    let natural = match letters.next()? {
        'C' => 0,
        'D' => 2,
        'E' => 4,
        'F' => 5,
        'G' => 7,
        'A' => 9,
        'B' => 11,
        _ => return None,
    };
    let rest = letters.as_str();
    let shift = match rest.chars().next() {
        Some('#' | '♯') => 1,
        Some('b' | '♭') => 11,
        _ => return Some((natural, rest)),
    };
    letters.next();
    Some(((natural + shift) % 12, letters.as_str()))
}

impl Reading {
    fn kind(&mut self, mut kind: &str) {
        // De los más largos a los más cortos: `maj` empieza con la misma letra que `m`.
        type Meaning = fn(&mut Reading);
        const WORDS: [(&str, Meaning); 35] = [
            ("maj", |read| read.major_seventh = true),
            ("Maj", |read| read.major_seventh = true),
            ("MAJ", |read| read.major_seventh = true),
            ("ma", |read| read.major_seventh = true),
            ("min", |read| read.third = Some(3)),
            ("mi", |read| read.third = Some(3)),
            ("dim", Reading::diminish),
            ("aug", |read| read.fifth = 8),
            ("sus2", |read| read.third = Some(2)),
            ("sus4", |read| read.third = Some(5)),
            ("sus", |read| read.third = Some(5)),
            ("add", |_| {}),
            ("b5", |read| read.fifth = 6),
            ("#5", |read| read.fifth = 8),
            ("b9", |read| read.more.push(1)),
            ("#9", |read| read.more.push(3)),
            ("#11", |read| read.more.push(6)),
            ("b13", |read| read.more.push(8)),
            ("11", |read| {
                read.up_to(&[2]);
                read.eleventh();
            }),
            ("13", |read| read.up_to(&[2, 9])),
            ("m", |read| read.third = Some(3)),
            ("-", |read| read.third = Some(3)),
            ("M", |read| read.major_seventh = true),
            ("△", |read| read.major_seventh = true),
            ("Δ", |read| read.major_seventh = true),
            ("°", Reading::diminish),
            ("o", Reading::diminish),
            ("ø", |read| (read.third, read.fifth, read.more) = (Some(3), 6, vec![10])),
            ("+", |read| read.fifth = 8),
            ("7", |read| read.up_to(&[])),
            // «C9», sin más, en una canción de iglesia es casi siempre C con la novena agregada. Con la séptima
            // menor sería otro acorde, que en ese tono desentona.
            ("9", |read| {
                if read.third == Some(4) && !read.major_seventh && read.more.is_empty() {
                    read.more.push(2);
                } else {
                    read.up_to(&[2]);
                }
            }),
            ("6", |read| read.more.push(9)),
            ("5", |read| read.third = None),
            ("4", |read| read.third = Some(5)),
            ("2", |read| read.more.push(2)),
        ];
        while !kind.is_empty() {
            // Lo que se agrega no trae la séptima: `add9` no es lo mismo que `9`.
            if let Some(rest) = kind.strip_prefix("add") {
                let added = [("9", 2), ("2", 2), ("11", 5), ("4", 5), ("6", 9), ("13", 9)];
                if let Some((word, step)) = added.iter().find(|(word, _)| rest.starts_with(word)) {
                    self.more.push(*step);
                    kind = &rest[word.len()..];
                    continue;
                }
            }
            // Y `6/9` tampoco.
            if let Some(rest) = kind.strip_prefix("6/9").or(kind.strip_prefix("69")) {
                self.more.extend([9, 2]);
                kind = rest;
                continue;
            }
            if let Some(rest) = kind.strip_prefix('(') {
                let (inside, rest) = rest.split_once(')').unwrap_or((rest, ""));
                self.added(inside);
                kind = rest;
                continue;
            }
            let word = WORDS.iter().find(|(word, _)| kind.starts_with(word));
            let used = match word {
                Some((word, meaning)) => {
                    meaning(self);
                    word.len()
                }
                None => kind.chars().next().map_or(1, char::len_utf8),
            };
            kind = &kind[used..];
        }
    }

    /// Lo que va entre paréntesis se suma tal cual: `6(9)` no trae la séptima, y `7(4)` cambia la tercera.
    fn added(&mut self, inside: &str) {
        for word in inside.split([',', '/', ' ']) {
            match word.strip_prefix("add").unwrap_or(word) {
                "2" | "9" => self.more.push(2),
                "4" => self.third = Some(5),
                "11" => self.eleventh(),
                "6" | "13" => self.more.push(9),
                "no3" | "omit3" => self.third = None,
                word if word.starts_with("no") || word.starts_with("omit") => {}
                word => self.kind(word),
            }
        }
    }

    /// Choca con la tercera mayor, y nadie toca las dos. Con la menor queda bien.
    fn eleventh(&mut self) {
        self.third = self.third.filter(|&third| third == 3);
        self.more.push(5);
    }

    fn diminish(&mut self) {
        (self.third, self.fifth, self.diminished) = (Some(3), 6, true);
    }

    /// La séptima, y lo que se apila arriba de ella.
    fn up_to(&mut self, above: &[u8]) {
        let seventh = if self.diminished {
            9
        } else if self.major_seventh {
            11
        } else {
            10
        };
        self.more.push(seventh);
        self.more.extend(above);
    }
}

/// Las notas de un acorde alrededor de `center`, lo más cerca posible de las que venían sonando: así se
/// pasa de uno a otro sin saltos, como lo haría una persona. Van de grave a agudo.
pub fn near(classes: &[u8], center: f32, before: &[u8]) -> Vec<u8> {
    let mut best: Option<(f32, Vec<u8>)> = None;
    for lowest in (center as i32 - 14).max(0) as u8..=(center as i32 + 8) as u8 {
        if !classes.contains(&(lowest % 12)) {
            continue;
        }
        let mut notes = vec![lowest];
        while notes.len() < classes.len() {
            let last = notes[notes.len() - 1];
            let used = |class: u8| notes.iter().any(|note| note % 12 == class);
            let Some(next) = (last + 1..last + 13)
                .find(|note| classes.contains(&(note % 12)) && !used(note % 12))
            else {
                break;
            };
            notes.push(next);
        }
        let mean = notes.iter().map(|&note| f32::from(note)).sum::<f32>() / notes.len() as f32;
        let moved: f32 = notes
            .iter()
            .map(|&note| {
                let distances = before.iter().map(|&old| (f32::from(note) - f32::from(old)).abs());
                distances.fold(f32::INFINITY, f32::min)
            })
            .filter(|distance| distance.is_finite())
            .sum();
        // Quedarse cerca del centro pesa menos que moverse poco, pero alcanza para no irse de a poco.
        let cost = moved + 0.6 * (mean - center).abs();
        if best.as_ref().is_none_or(|(least, _)| cost < *least) {
            best = Some((cost, notes));
        }
    }
    best.map(|(_, notes)| notes).unwrap_or_default()
}

/// Cómo lo pisaría un guitarrista cerca de la cejuela, de la cuerda más grave a la más aguda. Las que no
/// se tocan van sin nota.
pub fn on_guitar(chord: &Chord) -> [Option<u8>; 6] {
    const OPEN: [u8; 6] = [40, 45, 50, 55, 59, 64];
    /// Más lejos la mano no llega.
    const REACH: u8 = 4;
    /// Por debajo de esto una tercera suena a barro.
    const MUDDY: u8 = 52;
    let mut strings = [None; 6];
    let mut last = None;
    for (string, open) in OPEN.into_iter().enumerate() {
        strings[string] = (open..=open + REACH).find(|&note| {
            let class = note % 12;
            let Some(last) = last else {
                // La primera que suena es la del bajo. En las cuerdas agudas ya no hay lugar para él.
                return class == chord.bass && string < 3;
            };
            let third = matches!((class + 12 - chord.root) % 12, 3 | 4);
            note > last && chord.tones.contains(&class) && !(third && note < MUDDY)
        });
        last = strings[string].or(last);
    }
    strings
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tones(name: &str) -> Vec<u8> {
        let mut tones = Chord::parse(name).unwrap().tones;
        tones.sort_unstable();
        tones
    }

    #[test]
    fn reads_the_usual_chords() {
        for (name, expected) in [
            ("C", vec![0, 4, 7]),
            ("Am", vec![0, 4, 9]),
            ("F#m", vec![1, 6, 9]),
            ("Bb", vec![2, 5, 10]),
            ("E♭", vec![3, 7, 10]),
            ("G7", vec![2, 5, 7, 11]),
            ("Cmaj7", vec![0, 4, 7, 11]),
            ("CM7", vec![0, 4, 7, 11]),
            ("Dm7", vec![0, 2, 5, 9]),
            ("D-7", vec![0, 2, 5, 9]),
            ("Dsus4", vec![2, 7, 9]),
            ("Dsus", vec![2, 7, 9]),
            ("Dsus2", vec![2, 4, 9]),
            ("D4", vec![2, 7, 9]),
            ("D2", vec![2, 4, 6, 9]),
            ("Cadd9", vec![0, 2, 4, 7]),
            ("C9", vec![0, 2, 4, 7]),
            ("C79", vec![0, 2, 4, 7, 10]),
            ("Cm9", vec![0, 2, 3, 7, 10]),
            ("Cmaj9", vec![0, 2, 4, 7, 11]),
            ("C6", vec![0, 4, 7, 9]),
            ("C6/9", vec![0, 2, 4, 7, 9]),
            ("C11", vec![0, 2, 5, 7, 10]),
            ("Cm11", vec![0, 2, 3, 5, 7, 10]),
            ("A7sus4", vec![2, 4, 7, 9]),
            ("Bdim", vec![2, 5, 11]),
            ("B°7", vec![2, 5, 8, 11]),
            ("Bm7b5", vec![2, 5, 9, 11]),
            ("Bm7(b5)", vec![2, 5, 9, 11]),
            ("Caug", vec![0, 4, 8]),
            ("C+", vec![0, 4, 8]),
            ("C5", vec![0, 7]),
            ("CmMaj7", vec![0, 3, 7, 11]),
            ("CΔ7", vec![0, 4, 7, 11]),
        ] {
            assert_eq!(tones(name), expected, "{name}");
        }
    }

    #[test]
    fn what_goes_in_brackets_is_only_added() {
        for (name, expected) in [
            ("C(9)", vec![0, 2, 4, 7]),
            ("C(add9)", vec![0, 2, 4, 7]),
            ("C6(9)", vec![0, 2, 4, 7, 9]),
            ("C7(9)", vec![0, 2, 4, 7, 10]),
            ("C7(4)", vec![0, 5, 7, 10]),
            ("C4(7)", vec![0, 5, 7, 10]),
            ("C7(4)(9)", vec![0, 2, 5, 7, 10]),
            ("C7(9/13)", vec![0, 2, 4, 7, 9, 10]),
            ("C7(b9)", vec![0, 1, 4, 7, 10]),
            ("C7(#5)", vec![0, 4, 8, 10]),
            ("Cm7(b5)", vec![0, 3, 6, 10]),
            ("Cm7(11)", vec![0, 3, 5, 7, 10]),
            ("C7(11)", vec![0, 5, 7, 10]),
            ("Cmaj7(#11)", vec![0, 4, 6, 7, 11]),
            ("Cm(maj7)", vec![0, 3, 7, 11]),
            ("C(no3)", vec![0, 7]),
            ("C7(no5)", vec![0, 4, 7, 10]),
            ("C7(", vec![0, 4, 7, 10]),
        ] {
            assert_eq!(tones(name), expected, "{name}");
        }
        assert_eq!(Chord::parse("C7(9)/E").unwrap().bass, 4);
    }

    #[test]
    fn the_bass_goes_after_the_slash() {
        let chord = Chord::parse("D/F#").unwrap();
        assert_eq!((chord.root, chord.bass), (2, 6));
        assert_eq!(Chord::parse("Am7/G").unwrap().bass, 7);
        assert_eq!(Chord::parse("C").unwrap().bass, 0);
        assert_eq!(Chord::parse("C6/9").unwrap().bass, 0);
    }

    #[test]
    fn what_it_does_not_know_still_plays() {
        assert_eq!(tones("Cxyz"), [0, 4, 7]);
        assert_eq!(tones("Am7*"), tones("Am7"));
        for nothing in ["", "N.C.", "H", "x", "%", "♭"] {
            assert_eq!(Chord::parse(nothing), None, "{nothing}");
        }
    }

    #[test]
    fn says_the_chord_with_few_notes() {
        let three = |name| Chord::parse(name).unwrap().essence(3);
        assert_eq!(three("C"), [0, 4, 7]);
        // Tercera y séptima antes que la quinta.
        assert_eq!(three("G7"), [11, 5, 2]);
        assert_eq!(three("Cadd9"), [4, 2, 7]);
    }

    #[test]
    fn moves_as_little_as_possible_from_one_chord_to_the_next() {
        let mut before = Vec::new();
        for name in ["G", "D", "Em", "C", "Am", "D7", "G", "Bb", "F", "Eb", "G"] {
            let notes = near(&Chord::parse(name).unwrap().essence(3), 64.0, &before);
            assert_eq!(notes.len(), 3, "{name}");
            assert!(notes.windows(2).all(|pair| pair[0] < pair[1]), "{name}: {notes:?}");
            assert!(notes.iter().all(|&note| (52..=77).contains(&note)), "{name}: {notes:?}");
            for (note, old) in notes.iter().zip(&before) {
                assert!(note.abs_diff(*old) <= 5, "{name}: {before:?} → {notes:?}");
            }
            before = notes;
        }
    }

    #[test]
    fn fingers_the_chords_every_guitarist_knows() {
        let played = |name| on_guitar(&Chord::parse(name).unwrap());
        let shape = |frets: [i8; 6]| {
            let open = [40, 45, 50, 55, 59, 64];
            std::array::from_fn(|n| (frets[n] >= 0).then(|| (open[n] + frets[n]) as u8))
        };
        assert_eq!(played("C"), shape([-1, 3, 2, 0, 1, 0]));
        assert_eq!(played("D"), shape([-1, -1, 0, 2, 3, 2]));
        assert_eq!(played("E"), shape([0, 2, 2, 1, 0, 0]));
        assert_eq!(played("Em"), shape([0, 2, 2, 0, 0, 0]));
        assert_eq!(played("Am"), shape([-1, 0, 2, 2, 1, 0]));
        assert_eq!(played("A"), shape([-1, 0, 2, 2, 2, 0]));
        assert_eq!(played("F"), shape([1, 3, 3, 2, 1, 1]));
        assert_eq!(played("Bm"), shape([-1, 2, 4, 4, 3, 2]));
    }

    #[test]
    fn a_guitar_can_play_any_chord_with_its_bass() {
        let notes = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
        for root in notes {
            for kind in ["", "m", "7", "maj7", "m7", "sus4", "add9", "dim", "aug", "5"] {
                for bass in [None, Some("G"), Some("F#"), Some("C")] {
                    let name =
                        format!("{root}{kind}{}", bass.map_or(String::new(), |b| format!("/{b}")));
                    let chord = Chord::parse(&name).unwrap();
                    let strings = on_guitar(&chord);
                    let heard: Vec<u8> = strings.into_iter().flatten().collect();
                    assert!(heard.len() >= 3, "{name}: {strings:?}");
                    assert_eq!(heard[0] % 12, chord.bass, "{name}: {strings:?}");
                    assert!(heard.windows(2).all(|pair| pair[0] < pair[1]), "{name}: {strings:?}");
                    assert!(
                        heard[1..].iter().all(|note| chord.tones.contains(&(note % 12))),
                        "{name}"
                    );
                }
            }
        }
    }
}
