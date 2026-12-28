/// Más rápido que esto ya no se entiende cada número, y se cuenta de a más golpes.
const SHORTEST_COUNT_SECONDS: f32 = 0.27;
/// En los compases de a tres (seis por ocho, doce por ocho) se pasa a contar de a tres mucho antes: así se
/// los marca con la mano.
const SHORTEST_THIRD_SECONDS: f32 = 0.36;
/// Lo que puede quedar de una palabra cuando empieza la otra: es su cola, y no se extraña.
const TAIL_SECONDS: f32 = 0.08;
const CUT_SECONDS: f32 = 0.006;

/// Lo que sabe decir la voz que avisa qué parte viene.
#[derive(Debug, Clone, Default)]
pub struct Speech {
    /// Una grabación por palabra, en un solo canal.
    pub words: Vec<Vec<f32>>,
    /// Las primeras son los números, desde el uno.
    pub numbers: usize,
    /// Con qué número termina cada una, o cero. Las que falten no terminan con ninguno.
    pub ends: Vec<usize>,
    /// Cuántos cuadros hay en cada una antes de lo que tiene que caer justo en el golpe. Una palabra
    /// empieza un poco antes de que se la oiga: «tres» se sigue por la vocal.
    pub lead: i64,
}

/// Cómo avisa la voz que viene una parte.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Telling {
    /// La nombra y cuenta: «Coro, dos, tres, cuatro».
    #[default]
    Count,
    /// Solo la nombra.
    Name,
    /// No dice nada.
    Nothing,
}

/// Una cuenta hacia una entrada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Count {
    /// Golpes que faltan, con el que está por sonar. Uno es el último.
    pub left: i64,
    pub interval: i64,
    /// Golpes por compás.
    pub per_bar: i64,
}

/// Qué va en un golpe de la cuenta.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Cue {
    /// Falta mucho, o ese golpe no se cuenta.
    Nothing,
    /// Todavía no es el último compás: solo cabe el nombre.
    Name,
    /// El nombre, si no se dijo, o este número.
    Number(usize),
}

impl Count {
    pub fn cue(self, rate: f32) -> Cue {
        let Self { left, interval, per_bar } = self;
        let step = self.step(rate);
        if interval <= 0 || left < 1 || left > self.told(rate) {
            return Cue::Nothing;
        }
        let gone = per_bar - left;
        match usize::try_from(gone) {
            Err(_) => Cue::Name,
            Ok(gone) if gone % step as usize == 0 => Cue::Number(gone / step as usize),
            Ok(_) => Cue::Nothing,
        }
    }

    /// Cuántos golpes antes se empieza a avisar.
    fn told(self, rate: f32) -> i64 {
        // Con solo dos números no hay tiempo de decir el nombre y contar: se avisa un compás antes.
        let numbers = self.per_bar / self.step(rate);
        self.per_bar * if numbers > 2 { 1 } else { 2 }
    }

    /// Cuántos golpes hay para decir otra cosa antes del nombre, si ya se está en el compás de antes. Con menos, no
    /// se entendería a quién le habla.
    pub fn spare(self, rate: f32) -> Option<i64> {
        let spare = self.left - self.told(rate);
        (1..=self.per_bar).contains(&spare).then_some(spare)
    }

    /// Cada cuántos golpes se cuenta.
    fn step(self, rate: f32) -> i64 {
        let seconds = self.interval as f32 / rate;
        let thirds = self.per_bar > 3 && self.per_bar % 3 == 0;
        if thirds && seconds < SHORTEST_THIRD_SECONDS {
            3
        } else if seconds < SHORTEST_COUNT_SECONDS {
            // En un compás impar rápido se dice solo el uno.
            if self.per_bar % 2 == 0 {
                2
            } else {
                self.per_bar.max(1)
            }
        } else {
            1
        }
    }
}

/// Una palabra y por dónde va. Al final queda en silencio.
#[derive(Clone, Copy, Default)]
struct Spoken {
    word: usize,
    at: usize,
}

/// La voz que avisa. Dice una cosa por vez: la que empieza corta a la anterior.
pub(crate) struct Voice {
    speech: Speech,
    now: Option<Spoken>,
    /// La que se cortó, que se apaga enseguida.
    before: Option<Spoken>,
    /// Lo que falta para que termine de apagarse, y cuánto dura eso.
    cutting: usize,
    cut: usize,
    tail: usize,
}

impl Voice {
    pub fn new(sample_rate: u32) -> Self {
        let frames = |seconds: f32| (sample_rate as f32 * seconds) as usize;
        Self {
            speech: Speech::default(),
            now: None,
            before: None,
            cutting: 0,
            cut: frames(CUT_SECONDS).max(1),
            tail: frames(TAIL_SECONDS),
        }
    }

    pub fn learn(&mut self, mut speech: Speech) {
        speech.numbers = speech.numbers.min(speech.words.len());
        speech.lead = speech.lead.max(0);
        (self.now, self.before) = (None, None);
        self.speech = speech;
    }

    pub fn can_talk(&self) -> bool {
        !self.speech.words.is_empty()
    }

    pub fn lead(&self) -> i64 {
        self.speech.lead
    }

    /// Cuánto dura una palabra desde el golpe en el que cae.
    pub fn length(&self, word: usize) -> i64 {
        self.speech.words.get(word).map_or(0, |word| word.len() as i64 - self.speech.lead)
    }

    pub fn say(&mut self, word: usize) {
        if word >= self.speech.words.len() {
            return;
        }
        self.cutting = self.cut.min(self.left());
        self.before = self.now;
        self.now = Some(Spoken { word, at: 0 });
    }

    /// Un número no pisa al nombre: si todavía se lo está diciendo, ese golpe va sin voz. Tampoco lo repite:
    /// «Verso dos, dos, tres, cuatro» confunde, y el nombre ya lo dijo.
    pub fn count(&mut self, number: usize) {
        let ends = self.now.and_then(|now| self.speech.ends.get(now.word)).copied().unwrap_or(0);
        let repeats = number > 0 && ends == number + 1;
        if number < self.speech.numbers && self.left() <= self.tail && !repeats {
            self.say(number);
        }
    }

    pub fn silence(&mut self) {
        (self.now, self.before, self.cutting) = (None, None, 0);
    }

    /// Lo que falta de la palabra que está sonando.
    fn left(&self) -> usize {
        self.now.map_or(0, |now| self.speech.words[now.word].len().saturating_sub(now.at))
    }

    /// Llena `out` (estéreo entrelazado) con lo que sigue.
    pub fn read(&mut self, out: &mut [f32]) {
        out.fill(0.0);
        if let Some(now) = &mut self.now {
            let rest = &self.speech.words[now.word][now.at..];
            for (frame, sample) in out.chunks_exact_mut(2).zip(rest) {
                frame.fill(*sample);
            }
            now.at += rest.len().min(out.len() / 2);
        }
        if let Some(before) = &mut self.before {
            let rest = &self.speech.words[before.word][before.at..];
            let falling = (0..self.cutting).rev().map(|left| left as f32 / self.cut as f32);
            for ((frame, sample), gain) in out.chunks_exact_mut(2).zip(rest).zip(falling) {
                frame[0] += sample * gain;
                frame[1] += sample * gain;
            }
            before.at = (before.at + out.len() / 2).min(self.speech.words[before.word].len());
            self.cutting = self.cutting.saturating_sub(out.len() / 2);
            self.before = self.before.filter(|_| self.cutting > 0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 44_100.0;

    /// Lo que se dice en cada golpe de los últimos dos compases, si el nombre no llegara a tapar nada:
    /// `n` es que ahí ya puede ir el nombre, y `.` es callarse.
    fn count(seconds: f32, per_bar: i64) -> String {
        (1..=2 * per_bar)
            .rev()
            .map(|left| Count { left, interval: (seconds * RATE) as i64, per_bar })
            .map(|count| match count.cue(RATE) {
                Cue::Nothing => '.',
                Cue::Name => 'n',
                Cue::Number(number) => char::from_digit(number as u32 + 1, 16).unwrap(),
            })
            .collect()
    }

    #[test]
    fn counts_the_last_bar_the_way_people_do() {
        // 4/4 a 70 y a 140.
        assert_eq!(count(0.857, 4), "....1234");
        assert_eq!(count(0.428, 4), "....1234");
        // A 230 nadie dice los cuatro: van dos, y se avisa un compás antes.
        assert_eq!(count(0.26, 4), "nnnn1.2.");
        assert_eq!(count(0.5, 3), "...123");
        assert_eq!(count(0.5, 2), "nn12");
        // 6/8 lento se cuenta de a uno, y el común de a tres.
        assert_eq!(count(0.4, 6), "......123456");
        assert_eq!(count(0.3, 6), "nnnnnn1..2..");
        assert_eq!(count(0.2, 12), "............1..2..3..4..");
        // Un tres por cuatro muy rápido: solo el uno.
        assert_eq!(count(0.2, 3), "nnn1..");
    }

    #[test]
    fn broken_counts_say_nothing() {
        for (interval, per_bar) in [(0, 4), (-5, 4), (100, 0), (100, -3)] {
            for left in -2..5 {
                let _ = Count { left, interval, per_bar }.cue(RATE);
            }
        }
        assert_eq!(Count { left: 0, interval: 9999, per_bar: 4 }.cue(RATE), Cue::Nothing);
    }

    #[test]
    fn a_word_cuts_the_one_before_without_a_click() {
        let mut voice = Voice::new(RATE as u32);
        voice.learn(Speech {
            words: vec![vec![0.5; 4000], vec![0.25; 300]],
            numbers: 1,
            ..Speech::default()
        });
        let mut heard = Vec::new();
        let mut block = [9.0; 200];
        voice.say(0);
        for n in 0..12 {
            if n == 4 {
                voice.say(1);
            }
            voice.read(&mut block);
            heard.extend(block.iter().step_by(2).copied());
        }
        assert!(heard[..400].iter().all(|sample| *sample == 0.5));
        let steps = heard[400..660].windows(2).map(|two| (two[1] - two[0]).abs());
        assert!(steps.fold(0.0_f32, f32::max) < 0.01);
        assert!((heard[400] - 0.75).abs() < 0.01);
        assert!(heard[670..700].iter().all(|sample| *sample == 0.25));
        assert!(heard[700..].iter().all(|sample| *sample == 0.0));
    }

    #[test]
    fn a_number_waits_for_the_name_to_end() {
        let mut voice = Voice::new(RATE as u32);
        voice.learn(Speech {
            words: vec![vec![0.1; 10], vec![0.2; 6000]],
            numbers: 1,
            ..Speech::default()
        });
        voice.say(1);
        voice.read(&mut [0.0; 200]);
        voice.count(0);
        assert_eq!(voice.now.unwrap().word, 1);
        voice.read(&mut [0.0; 6000]);
        voice.count(0);
        assert_eq!(voice.now.unwrap().word, 0);
        // Lo que no se sabe decir no se dice.
        voice.count(1);
        voice.say(9);
        assert_eq!(voice.now.unwrap().word, 0);
    }
}
