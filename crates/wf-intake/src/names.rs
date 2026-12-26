//! Qué es cada pista, por el nombre de su archivo.

/// Con qué nombres se encuentra cada familia, en español y en inglés. Si un nombre entra en dos, gana la
/// que coincide en más palabras, y después la que está primero.
const FAMILIES: &[(&str, &[&str])] = &[
    (
        "click",
        &[
            "click",
            "clic",
            "click track",
            "clk",
            "metronome",
            "metronomo",
            "metro",
            "claqueta",
            "claquetas",
        ],
    ),
    (
        "guide",
        &[
            "guide",
            "guides",
            "guia",
            "guias",
            "voz guia",
            "voces guia",
            "vocal guide",
            "voice guide",
            "guide vocal",
            "guide vocals",
            "guide vox",
            "guide voice",
            "guide cues",
            "guide track",
            "cue",
            "cues",
            "cue track",
            "vocal cues",
            "voice cues",
            "count",
            "count in",
            "cuenta",
            "conteo",
            "talkback",
            "indicaciones",
        ],
    ),
    (
        "drums",
        &[
            "drums",
            "drum",
            "drum kit",
            "drum loop",
            "drum machine",
            "bass drum",
            "acoustic drums",
            "electric drums",
            "kit",
            "bateria",
            "baterias",
            "kick",
            "bombo",
            "snare",
            "redoblante",
            "caja",
            "tarola",
            "hat",
            "hats",
            "hi hat",
            "hi hats",
            "hihat",
            "hihats",
            "hh",
            "tom",
            "toms",
            "overhead",
            "overheads",
            "over head",
            "over heads",
            "oh",
            "cymbal",
            "cymbals",
            "platos",
            "platillos",
            "crash",
            "ride",
            "room",
            "rooms",
            "percussion",
            "percusion",
            "percusiones",
            "perc",
            "shaker",
            "tambourine",
            "tamb",
            "pandereta",
            "pandero",
            "loop",
            "loops",
            "beat",
            "beats",
            "cajon",
            "conga",
            "congas",
            "bongo",
            "bongos",
            "clap",
            "claps",
            "palmas",
            "snaps",
            "stomp",
            "stomps",
            "timbal",
            "timbales",
            "timpani",
            "guiro",
            "maracas",
            "cencerro",
            "cowbell",
            "triangle",
            "triangulo",
        ],
    ),
    (
        "bass",
        &[
            "bass",
            "bajo",
            "bajos",
            "bass guitar",
            "bass gtr",
            "electric bass",
            "bajo electrico",
            "synth bass",
            "bass synth",
            "key bass",
            "keys bass",
            "sub bass",
            "sub",
            "808",
            "upright",
            "upright bass",
            "contrabajo",
        ],
    ),
    (
        "keys",
        &[
            "keys",
            "keyboard",
            "keyboards",
            "piano",
            "pno",
            "acoustic piano",
            "electric piano",
            "piano electrico",
            "e piano",
            "grand piano",
            "ep",
            "teclado",
            "teclados",
            "organ",
            "organo",
            "hammond",
            "b3",
            "leslie",
            "rhodes",
            "wurli",
            "wurlitzer",
            "clav",
            "clavinet",
            "accordion",
            "acordeon",
            "bells",
            "campanas",
            "campanitas",
            "glock",
            "glockenspiel",
            "marimba",
            "vibraphone",
            "vibrafono",
            "celesta",
            "music box",
        ],
    ),
    (
        "guitar",
        &[
            "guitar",
            "guitarra",
            "guitarras",
            "gtr",
            "gtrs",
            "eg",
            "ag",
            "e gtr",
            "a gtr",
            "el gtr",
            "ac gtr",
            "elec gtr",
            "e guitar",
            "a guitar",
            "acoustic",
            "acoustic guitar",
            "acustica",
            "guitarra acustica",
            "electric",
            "electric guitar",
            "electrica",
            "guitarra electrica",
            "criolla",
            "nylon",
            "12 string",
            "12 cuerdas",
            "banjo",
            "mandolin",
            "mandolina",
            "ukulele",
            "uke",
            "charango",
            "pedal steel",
            "lap steel",
            "slide",
        ],
    ),
    (
        "strings",
        &[
            "strings",
            "string section",
            "cuerdas",
            "violin",
            "violines",
            "viola",
            "violas",
            "cello",
            "cellos",
            "chelo",
            "chelos",
            "orchestra",
            "orquesta",
            "orch",
            "harp",
            "arpa",
        ],
    ),
    (
        "winds",
        &[
            "brass",
            "metales",
            "winds",
            "vientos",
            "trumpet",
            "trompeta",
            "trompetas",
            "trombone",
            "trombon",
            "sax",
            "saxo",
            "saxophone",
            "saxofon",
            "horn",
            "horns",
            "flute",
            "flauta",
            "clarinet",
            "clarinete",
            "oboe",
            "tuba",
        ],
    ),
    (
        "synth",
        &[
            "synth",
            "sinte",
            "sintes",
            "sintetizador",
            "sintetizadores",
            "synth lead",
            "lead synth",
            "synth pad",
            "synth string",
            "synth strings",
            "pad",
            "arp",
            "arpeggio",
            "arpegio",
            "arpeggiator",
            "pluck",
            "ambient",
            "ambiente",
            "ambience",
            "atmosphere",
            "atmosfera",
            "texture",
            "textura",
            "drone",
            "swell",
            "swells",
        ],
    ),
    (
        "voices",
        &[
            "vocal",
            "voice",
            "voices",
            "voz",
            "voces",
            "vox",
            "lead vocal",
            "lead vox",
            "main vocal",
            "voz lider",
            "voz principal",
            "background vocal",
            "backing vocal",
            "bgv",
            "bgvs",
            "bv",
            "bvs",
            "bvox",
            "choir",
            "coro",
            "coros",
            "gang",
            "gang vocal",
            "harmony",
            "harmonies",
            "armonia",
            "armonias",
            "soprano",
            "alto",
            "tenor",
            "baritone",
            "baritono",
            "vocoder",
        ],
    ),
    (
        "other",
        &["fx", "sfx", "efecto", "efectos", "riser", "crowd", "publico", "sample", "samples"],
    ),
    (
        // La canción entera, para comparar: con las demás sonaría todo dos veces.
        "reference",
        &[
            "full mix",
            "full song",
            "full track",
            "stereo mix",
            "original mix",
            "original song",
            "rough mix",
            "main mix",
            "mix",
            "mezcla",
            "mezcla completa",
            "master",
            "reference",
            "referencia",
            "ref",
            "original",
            "cancion",
            "cancion completa",
            "demo",
            "bounce",
        ],
    ),
];

/// Palabras que acompañan a un instrumento. Solas alcanzan, pero si hay otra gana la otra: «Electric Violin» es un
/// violín.
const WEAK: &[&str] = &[
    "acoustic",
    "acustica",
    "electric",
    "electrica",
    "alto",
    "tenor",
    "soprano",
    "synth",
    "loop",
    "room",
];

/// La familia de cada archivo, o `None` si el nombre no dice nada. `song` es el nombre de la canción, si
/// se sabe: así «Guitarras del cielo» no manda todo a las guitarras.
pub fn families(files: &[&str], song: Option<&str>) -> Vec<Option<&'static str>> {
    let song = song.map(|song| words(song, false)).unwrap_or_default();
    let names: Vec<[Vec<String>; 2]> = files
        .iter()
        .map(|file| {
            let name = without_ending(file);
            [true, false].map(|inside| words(name, inside))
        })
        .collect();
    // Lo que está en todos los archivos es el nombre de la canción o del disco.
    let shared = |which: usize, word: &String| {
        names.len() > 1 && names.iter().all(|name| name[which].contains(word))
    };
    names
        .iter()
        .map(|name| {
            let found = [0, 1].map(|which| {
                let own = present(without(&name[which], &song));
                let own: Vec<String> =
                    own.into_iter().filter(|word| !shared(which, word)).collect();
                // «Guitarra 1» y «Guitarra 2»: lo que comparten es justamente lo que son.
                let nothing = !own.iter().any(|word| word.chars().any(char::is_alphabetic));
                family_of(if nothing { &name[which] } else { &own })
            });
            // Con lo que coincide en más palabras. Si es igual, la familia que está primero.
            let best = found
                .into_iter()
                .flatten()
                .max_by_key(|(size, family)| (*size, std::cmp::Reverse(*family)));
            best.map(|(_, family)| FAMILIES[family].0)
        })
        .collect()
}

/// La familia que mejor coincide, y con cuánto.
fn family_of(name: &[String]) -> Option<(usize, usize)> {
    let mut best: Option<(usize, usize)> = None;
    for (family, (_, phrases)) in FAMILIES.iter().enumerate() {
        for phrase in *phrases {
            let phrase_words = words(phrase, false);
            let there = name.windows(phrase_words.len()).any(|some| {
                some.iter().zip(&phrase_words).all(|(one, other)| singular(one) == singular(other))
            });
            // Una palabra débil vale menos que cualquier otra.
            let size = 2 * phrase_words.len() - usize::from(WEAK.contains(phrase));
            if there && best.is_none_or(|(most, _)| size > most) {
                best = Some((size, family));
            }
        }
    }
    best
}

fn without_ending(file: &str) -> &str {
    let name = file.rsplit(['/', '\\']).next().unwrap_or(file);
    match name.rsplit_once('.') {
        Some((name, ending)) if !name.is_empty() && ending.len() <= 4 => name,
        _ => name,
    }
}

/// Sin lo que el nombre dice que no está: «Drums (No Click)» es la batería.
fn present(name: Vec<String>) -> Vec<String> {
    let denied = |place: usize| {
        let no = |word: &String| ["no", "sin", "without"].contains(&word.as_str());
        no(&name[place]) || place.checked_sub(1).is_some_and(|before| no(&name[before]))
    };
    (0..name.len()).filter(|place| !denied(*place)).map(|place| name[place].clone()).collect()
}

/// Las palabras de un nombre, en minúsculas y sin acentos. Los números van aparte: «EG1» es «eg» y «1». Con
/// `inside`, también separa las que se distinguen por una mayúscula, como «HiHat».
fn words(name: &str, inside: bool) -> Vec<String> {
    let letters: Vec<char> =
        name.chars().filter(|letter| !('\u{300}'..='\u{36f}').contains(letter)).collect();
    let mut all = vec![String::new()];
    for (place, letter) in letters.iter().enumerate() {
        let before = place.checked_sub(1).map(|place| letters[place]);
        let after = letters.get(place + 1);
        let starts = before.is_some_and(|before| {
            let number = before.is_ascii_digit() != letter.is_ascii_digit();
            let capital = letter.is_uppercase()
                && (before.is_lowercase()
                    || (before.is_uppercase() && after.is_some_and(|after| after.is_lowercase())));
            number || (inside && capital)
        });
        if starts || !letter.is_alphanumeric() {
            all.push(String::new());
        }
        if letter.is_alphanumeric() {
            if let Some(word) = all.last_mut() {
                word.extend(letter.to_lowercase().map(plain));
            }
        }
    }
    all.retain(|word| !word.is_empty());
    all
}

/// La letra sin su acento.
fn plain(letter: char) -> char {
    match letter {
        'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        other => other,
    }
}

/// «Pads» y «pad» son lo mismo. Los plurales que cambian más que eso están en la lista.
fn singular(word: &str) -> &str {
    match word.strip_suffix('s') {
        Some(one) if one.len() > 1 && !one.ends_with('s') => one,
        _ => word,
    }
}

/// El nombre, sin el de la canción si está entero.
fn without(name: &[String], song: &[String]) -> Vec<String> {
    let place = (!song.is_empty())
        .then(|| name.windows(song.len()).position(|some| some == song))
        .flatten();
    match place {
        Some(place) => [&name[..place], &name[place + song.len()..]].concat(),
        None => name.to_vec(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn family(file: &str) -> &'static str {
        families(&[file], None)[0].unwrap_or("?")
    }

    #[test]
    fn knows_the_usual_names() {
        for (expected, files) in [
            ("click", &["Click.wav", "CLICK TRACK.wav", "01 - Click.m4a", "Metrónomo.mp3"][..]),
            ("guide", &["Guide.wav", "Voz guía.wav", "Cues.m4a", "Guide Vocals.wav", "Guía.mp3"]),
            ("drums", &["Kick In.wav", "SNARE TOP.wav", "HiHat.wav", "Batería.wav", "Perc 2.wav"]),
            (
                "drums",
                &["Bass Drum.wav", "Drum Loop.wav", "OH L.wav", "Platillos.wav", "Loops.wav"],
            ),
            ("bass", &["Bass.wav", "Bajo.wav", "Synth Bass.wav", "Sub.wav", "BASS DI.wav"]),
            ("keys", &["Piano.wav", "Keys 1.wav", "Electric Piano.wav", "Órgano.wav", "B3.wav"]),
            (
                "guitar",
                &["EG 1.wav", "AG.wav", "Acoustic.wav", "E Gtr 2.wav", "Guitarra líder.wav"],
            ),
            ("guitar", &["12 String.wav", "EG1.wav", "EGtr.wav", "Guitarras.wav"]),
            ("strings", &["Strings.wav", "Violines.wav", "Cello.wav"]),
            ("winds", &["Brass.wav", "Trompeta 2.wav", "Alto Sax.wav"]),
            ("synth", &["Pad.wav", "Pads.wav", "Synth Lead.wav", "Arp.wav", "Sintetizador.wav"]),
            ("voices", &["BGVs.wav", "Coros.wav", "Lead Vocal.wav", "Voz líder.wav", "Choir.wav"]),
            ("reference", &["Full Mix.wav", "Original.mp3", "Referencia.wav", "Mezcla.wav"]),
            ("other", &["FX.wav"]),
            ("?", &["Pista 7.wav", "Audio.wav"]),
        ] {
            for file in files {
                assert_eq!(family(file), expected, "{file}");
            }
        }
    }

    #[test]
    fn the_song_is_not_an_instrument() {
        let files =
            ["Arpa del cielo - Click.wav", "Arpa del cielo - Bajo.wav", "Arpa del cielo - Voz.wav"];
        let found = families(&files, None);
        assert_eq!(found, [Some("click"), Some("bass"), Some("voices")]);
        let alone = families(&["Arpa del cielo - Piano.wav"], Some("Arpa del cielo"));
        assert_eq!(alone, [Some("keys")]);
        let nothing = families(&["Arpa del cielo 7.wav", "Arpa del cielo - Bajo.wav"], None);
        assert_eq!(nothing[1], Some("bass"));
        let unknown = families(&["Arpa - Pista 7.wav", "Arpa - Bajo.wav"], None);
        assert_eq!(unknown, [None, Some("bass")]);
        // Lo que tienen en común puede ser justamente lo que son.
        assert_eq!(families(&["Guitarra 1.wav", "Guitarra 2.wav"], None), [Some("guitar"); 2]);
    }

    #[test]
    fn an_adjective_is_not_the_instrument() {
        for (expected, file) in [
            ("strings", "Electric Violin.wav"),
            ("strings", "Violín eléctrico.wav"),
            ("winds", "Tenor Sax.wav"),
            ("keys", "Synth Organ.wav"),
            ("bass", "Acoustic Bass.wav"),
            ("guitar", "Electric.wav"),
            ("synth", "SYNTH 2.wav"),
            ("voices", "Alto.wav"),
            ("drums", "Drums (No Click).wav"),
            ("bass", "Bajo sin click.wav"),
        ] {
            assert_eq!(family(file), expected, "{file}");
        }
    }
}
