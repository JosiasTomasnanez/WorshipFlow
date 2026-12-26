//! Con qué fuerza entra cada músico. La pantalla lo lee de `entrances.json` para decir quiénes tocan en cada
//! parte: tiene que ser lo mismo que hacen.

use std::collections::BTreeMap;

use wf_band::score::{Given, Part, Score, Style};
use wf_band::Track;

const BARS: usize = 8;

/// Por compás, por estilo y por músico. El que no figura toca siempre.
type Entrances = BTreeMap<String, BTreeMap<String, BTreeMap<String, u8>>>;

/// Si toca en una parte de esa fuerza. El último compás no cuenta: ahí terminan todos.
fn plays(track: Track, style: Style, (beats_per_bar, beat_unit): (u32, u32), strength: u8) -> bool {
    let chords = vec![Given("G".into(), f64::from(beats_per_bar)); BARS];
    let parts = vec![Part { strength, chords }];
    let sheet = Score { bpm: 90.0, beats_per_bar, beat_unit, style, parts }.sheet().unwrap();
    let end = sheet.time(BARS - 1, 0);
    track.strikes(&sheet).iter().any(|strike| strike.at < end - 0.5 * sheet.step)
}

#[test]
fn the_written_entrances_match_what_is_played() {
    let written: Entrances = serde_json::from_str(include_str!("../entrances.json")).unwrap();
    let meters = [("4/4", (4, 4)), ("3/4", (3, 4)), ("6/8", (6, 8))];
    assert_eq!(written.len(), meters.len());
    for (name, meter) in meters {
        // La cumbia va siempre de a cuatro.
        let styles = if meter == (4, 4) { &Style::ALL[..] } else { &Style::ALL[..3] };
        assert_eq!(written[name].len(), styles.len());
        for &style in styles {
            let late = &written[name][&format!("{style:?}").to_lowercase()];
            for track in Track::ALL {
                let from = late.get(&format!("{track:?}").to_lowercase()).copied().unwrap_or(1);
                for strength in 1..=4 {
                    assert_eq!(
                        plays(track, style, meter, strength),
                        strength >= from,
                        "{track:?} {style:?} {name} {strength}"
                    );
                }
            }
        }
    }
}
