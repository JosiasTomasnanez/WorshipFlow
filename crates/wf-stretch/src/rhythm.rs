//! Lo que marca el ritmo, a otra velocidad.
//!
//! Estirarlo como a las notas ablanda los golpes, y es justo lo que no puede pasar con una batería. Acá
//! cada golpe se copia tal cual y cae justo en su lugar. El tiempo que falta hasta el que sigue se consigue
//! repitiendo pedacitos de lo que quedó sonando; el que sobra, salteándolos. Se hace donde menos se nota:
//! cuando casi no hay sonido, o entre dos lugares donde la onda es parecida.

use wf_decode::StemReader;

use crate::input::Input;
use crate::output::Output;
use crate::{lasting, Refused};

/// Desde el cuadro `at` de la pista nueva se copia la grabación a partir de `from`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cut {
    pub at: u64,
    pub from: u64,
    /// Cuadros en que lo de antes se funde con lo que entra.
    pub fade: u32,
}

/// Para comparar dos pedazos alcanza con un cuadro de cada tantos.
const COARSE: usize = 4;
/// Los golpes se buscan de a pasitos de este largo, en segundos.
const HOP: f64 = 0.0014;
/// Un golpe es que de un paso al otro suene esto más fuerte, en decibeles…
const STRIKE: f32 = 6.0;
/// …comparando estos pasos de ahí en más con estos otros de antes.
const AFTER: usize = 4;
const BEFORE: usize = 12;
/// Más juntos que esto, en pasos, son el mismo golpe.
const APART: usize = 20;
/// Lo que está más abajo que esto no se oye: ahí nada es un golpe.
const SILENT: f32 = 3e-8;

/// Lo que dura el fundido de cada corte, en segundos.
const FADE: f64 = 0.008;
/// Lo que se deja intacto después de cada golpe, y lo que se arranca antes por las dudas.
const HOLD: f64 = 0.025;
const LEAD: f64 = 0.0015;
/// Y lo que se deja antes del que sigue.
const GUARD: f64 = 0.003;
/// Cuánto se repite o se saltea por vez. Más largo se empieza a oír como un eco; más corto, como un zumbido.
const LONGEST: f64 = 0.022;
const SHORTEST: f64 = 0.004;
/// En cuántos de los lugares más callados se prueba cada corte.
const PLACES: usize = 16;

/// Lo que se escuchó de todas las pistas que marcan el ritmo.
#[derive(Default)]
pub(crate) struct Groove {
    rate: u32,
    frames: usize,
    /// Todas sumadas, un cuadro de cada `COARSE`.
    sum: Vec<f32>,
    /// Con cuánta fuerza empieza algo en cada paso: en la pista donde más se nota.
    strikes: Vec<f32>,
}

impl Groove {
    /// Suma una pista. Si en el medio no se la puede leer más, vale lo que se alcanzó a oír.
    pub fn hear(&mut self, mut stem: StemReader, progress: &mut dyn FnMut(f32)) {
        self.rate = stem.info().sample_rate;
        let total = stem.info().frames.unwrap_or(0).max(1);
        let hop = self.hop();
        let mut chunk = vec![0.0; hop * 256 * 2];
        let (mut all, mut sharp) = (Vec::new(), Vec::new());
        let mut last = [0.0; 2];
        let mut heard = 0;
        while let Ok(got @ 1..) = stem.read(&mut chunk) {
            let samples = &chunk[..got * 2];
            for step in samples.chunks(hop * 2) {
                // Lo agudo aparte: así un platillo se distingue aunque el bombo siga sonando.
                let (mut power, mut high) = (0.0, 0.0);
                for frame in step.chunks(2) {
                    for (sample, last) in frame.iter().zip(&mut last) {
                        power += sample * sample;
                        high += (sample - *last) * (sample - *last);
                        *last = *sample;
                    }
                }
                all.push(power);
                sharp.push(high);
            }
            let from = heard / COARSE;
            self.sum.resize(self.sum.len().max(from + got.div_ceil(COARSE)), 0.0);
            for (sum, group) in self.sum[from..].iter_mut().zip(samples.chunks(COARSE * 2)) {
                *sum += group.iter().sum::<f32>();
            }
            heard += got;
            progress(heard as f32 / total as f32);
        }
        self.frames = self.frames.max(heard);
        self.strikes.resize(self.strikes.len().max(all.len()), 0.0);
        for steps in [all, sharp] {
            let floor = steps.iter().copied().fold(0.0, f32::max) * 1e-5 + SILENT * hop as f32;
            for (n, strike) in self.strikes.iter_mut().enumerate().take(steps.len()) {
                let mean = |steps: &[f32], count: usize| steps.iter().sum::<f32>() / count as f32;
                let before = mean(&steps[n.saturating_sub(BEFORE)..n], BEFORE);
                let after = mean(&steps[n..steps.len().min(n + AFTER)], AFTER);
                *strike = strike.max(10.0 * ((after + floor) / (before + floor)).log10());
            }
        }
    }

    fn hop(&self) -> usize {
        self.span(HOP).next_multiple_of(COARSE)
    }

    fn span(&self, seconds: f64) -> usize {
        (seconds * f64::from(self.rate)) as usize
    }

    /// Dónde empieza cada golpe, en cuadros.
    fn beats(&self) -> Vec<usize> {
        let (hop, edge) = (self.hop(), self.span(0.02));
        let mut last = None;
        let mut beats = Vec::new();
        for (n, strike) in self.strikes.iter().enumerate() {
            if *strike < STRIKE || last.is_some_and(|last| n <= last + APART) {
                continue;
            }
            let near =
                &self.strikes[n.saturating_sub(APART)..self.strikes.len().min(n + APART + 1)];
            if near.iter().all(|other| other <= strike) {
                last = Some(n);
                beats.push((n * hop).saturating_sub(self.span(LEAD)));
            }
        }
        beats.retain(|beat| (edge..self.frames.saturating_sub(edge)).contains(beat));
        beats
    }

    /// Los cortes para que vaya a esa velocidad.
    pub fn cuts(&self, speed: f64) -> Vec<Cut> {
        let mut cuts = vec![Cut { at: 0, from: 0, fade: 0 }];
        let place = |frame: usize| lasting(frame as u64, speed) as usize;
        let mut start = 0;
        for end in self.beats().into_iter().chain([self.frames]) {
            self.fill(start..end, place(start)..place(end), &mut cuts);
            start = end;
        }
        cuts
    }

    /// Los de un golpe al que sigue: lo que está en `heard` tiene que ocupar `wanted`.
    fn fill(
        &self,
        heard: std::ops::Range<usize>,
        wanted: std::ops::Range<usize>,
        cuts: &mut Vec<Cut>,
    ) {
        let gap = heard.len();
        // Para que dure más se vuelve un poco atrás, y para que dure menos se saltea.
        let back = wanted.len() > gap;
        let mut rest = wanted.len().abs_diff(gap);
        let fade = self.span(FADE).min(gap / 6);
        let open = heard.start + self.span(HOLD).min(gap / 4);
        let close = heard.end - self.span(GUARD).min(gap / 10) - fade;
        let longest = self.span(LONGEST).min((close - open) / 2).max(1);
        let turns = rest.div_ceil(longest);
        let (mut at, mut reading) = (wanted.start, heard.start);
        for turn in 0..turns {
            if rest == 0 {
                break;
            }
            // Los que faltan después de este también tienen que alcanzar.
            let others = (turns - turn - 1) * longest;
            let small = rest.saturating_sub(others).max(self.span(SHORTEST).min(longest)).min(rest);
            let large = if others == 0 { rest } else { longest.min(rest).max(small) };
            // Repartidos parejo, cada uno busca su lugar cerca de donde le toca.
            let share = |turn: usize| open + (close - open) * turn / turns;
            let (first, last) = if back {
                let first = share(turn).max(reading).max(open + small);
                (first, share(turn + 1).max(first))
            } else {
                let last = share(turn + 1).min(close.saturating_sub(rest)).max(reading);
                (share(turn).clamp(reading, last), last)
            };
            let bounds = if back { open..usize::MAX } else { 0..close + 1 };
            let (from, jump) = self.quietest(first..=last, small..=large, back, bounds, fade);
            at += from - reading;
            reading = if back { from - jump } else { from + jump };
            // Dos seguidos sin nada en el medio son uno más largo.
            cuts.pop_if(|cut| cut.at == at as u64);
            cuts.push(Cut { at: at as u64, from: reading as u64, fade: fade as u32 });
            rest -= jump;
        }
    }

    /// Desde dónde saltar, y cuánto, para que se note lo menos posible.
    fn quietest(
        &self,
        places: std::ops::RangeInclusive<usize>,
        jumps: std::ops::RangeInclusive<usize>,
        back: bool,
        bounds: std::ops::Range<usize>,
        fade: usize,
    ) -> (usize, usize) {
        let piece = |frame: usize| {
            let from = (frame / COARSE).min(self.sum.len());
            &self.sum[from..self.sum.len().min(from + (fade / COARSE).max(1))]
        };
        let mut found: Vec<(f32, usize)> = places
            .clone()
            .step_by(self.span(0.001).max(1))
            .map(|place| (piece(place).iter().map(|x| x * x).sum(), place))
            .collect();
        found.sort_by(|one, other| one.0.total_cmp(&other.0));
        let mut best = (f32::INFINITY, *places.end(), *jumps.start());
        for (_, place) in found.into_iter().take(PLACES) {
            let sizes = jumps.clone().step_by(COARSE).chain([*jumps.end()]);
            for jump in sizes {
                let Some(to) = (if back { place.checked_sub(jump) } else { Some(place + jump) })
                else {
                    continue;
                };
                if bounds.contains(&to) {
                    let apart = distance(piece(place), piece(to));
                    if apart < best.0 {
                        best = (apart, place, jump);
                    }
                }
            }
        }
        (best.1, best.2)
    }
}

/// Qué tan distintos son dos pedazos.
fn distance(one: &[f32], other: &[f32]) -> f32 {
    const LANES: usize = 8;
    let mut sums = [0.0; LANES];
    for (one, other) in one.chunks(LANES).zip(other.chunks(LANES)) {
        for (sum, (a, b)) in sums.iter_mut().zip(one.iter().zip(other)) {
            *sum += (a - b) * (a - b);
        }
    }
    sums.iter().sum()
}

/// Copia la pista con sus cortes.
pub(crate) fn splice(
    input: &mut Input,
    cuts: &[Cut],
    frames: u64,
    output: &mut Output<'_>,
) -> Result<(), Refused> {
    /// Cuadros que se copian por vez.
    const PIECE: u64 = 8192;

    let mut lanes = vec![Vec::new(); input.lanes.len()];
    let mut before = Cut { at: 0, from: 0, fade: 0 };
    let ends = cuts.iter().skip(1).map(|next| next.at).chain([u64::MAX]);
    for (cut, end) in cuts.iter().zip(ends) {
        let end = end.min(frames);
        let length = end.saturating_sub(cut.at);
        let fade = u64::from(cut.fade).min(length);
        // Por dónde seguía lo de antes.
        let leaving = before.from + (cut.at - before.at);
        input.need(leaving.min(cut.from), leaving.max(cut.from) + fade)?;
        let (out, into) = (input.at(leaving), input.at(cut.from));
        blend(&input.lanes, out, into, fade as usize, &mut lanes);
        output.put(&mut lanes)?;
        let mut done = fade;
        while done < length {
            let count = PIECE.min(length - done);
            let from = cut.from + done;
            input.need(from, from + count)?;
            let at = input.at(from);
            for (lane, heard) in lanes.iter_mut().zip(&input.lanes) {
                lane.clear();
                lane.extend_from_slice(&heard[at..at + count as usize]);
            }
            output.put(&mut lanes)?;
            done += count;
        }
        before = *cut;
    }
    Ok(())
}

/// Lo que estaba sonando se va mientras entra lo otro, siempre con el mismo volumen: si son la misma
/// onda se suman enteras, y si no se parecen en nada, como dos sonidos cualquiera.
fn blend(heard: &[Vec<f32>], out: usize, into: usize, fade: usize, lanes: &mut [Vec<f32>]) {
    let (mut both, mut old, mut new) = (0.0, 1e-12, 1e-12);
    for lane in heard {
        for (a, b) in lane[out..out + fade].iter().zip(&lane[into..into + fade]) {
            both += a * b;
            old += a * a;
            new += b * b;
        }
    }
    let alike = (both / f32::sqrt(old * new)).clamp(0.0, 1.0);
    for (lane, heard) in lanes.iter_mut().zip(heard) {
        lane.clear();
        lane.extend((0..fade).map(|n| {
            let turn = std::f32::consts::PI * (n as f32 + 0.5) / fade as f32;
            let (up, down) = (0.5 - 0.5 * turn.cos(), 0.5 + 0.5 * turn.cos());
            let even = (up * up + down * down + 2.0 * alike * up * down).sqrt();
            (down * heard[out + n] + up * heard[into + n]) / even
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 44_100;

    /// Un ruido que se apaga después de cada golpe.
    fn struck(beats: &[usize], frames: usize) -> Groove {
        let mut state = 7_u32;
        let mut level = 0.0_f32;
        let mut noise = move |frame: usize| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            level = if beats.contains(&frame) { 0.8 } else { level * 0.9995 };
            let sample = (state as f32 / u32::MAX as f32 * 2.0 - 1.0) * level;
            [sample, sample]
        };
        let samples: Vec<f32> = (0..frames).flat_map(&mut noise).collect();
        let mut writer =
            wf_encode::FlacWriter::new(Vec::new(), RATE, 2, 16, frames as u64).unwrap();
        writer.write(&samples).unwrap();
        let file = std::sync::Arc::new(writer.finish().unwrap());
        let mut groove = Groove::default();
        groove.hear(StemReader::open(file).unwrap(), &mut |_| ());
        groove
    }

    /// De qué cuadro de la grabación sale uno de la pista nueva.
    fn origin(cuts: &[Cut], at: u64) -> u64 {
        let cut = cuts.iter().rfind(|cut| cut.at <= at).unwrap();
        cut.from + (at - cut.at)
    }

    #[test]
    fn finds_every_strike() {
        let beats = [5_000, 9_000, 20_000, 22_500, 60_000];
        let found = struck(&beats, 80_000).beats();
        assert_eq!(found.len(), beats.len(), "{found:?}");
        for (beat, found) in beats.iter().zip(&found) {
            // Un poco antes, para que entre entero.
            assert!((*found..found + 180).contains(beat), "{beat}: {found}");
        }
    }

    #[test]
    fn strikes_are_copied_whole_and_in_their_place() {
        let beats: Vec<usize> = (1..90).map(|n| n * 7_919 + (n * n * 37) % 2_000).collect();
        let groove = struck(&beats, 90 * 7_919 + 3_000);
        let found = groove.beats();
        assert_eq!(found.len(), beats.len());
        for speed in [0.6, 0.8, 0.92, 0.997, 1.003, 1.08, 1.2, 1.6] {
            let cuts = groove.cuts(speed);
            assert!(cuts.is_sorted_by(|one, other| one.at < other.at), "{speed}");
            for beat in &found {
                let at = lasting(*beat as u64, speed);
                // Desde el golpe hasta que se empieza a apagar, y también lo último antes de él.
                for near in [0, 1, 300, 900] {
                    assert_eq!(origin(&cuts, at + near), *beat as u64 + near, "{speed}, {beat}");
                }
                let quiet = cuts.iter().all(|cut| {
                    let end = cut.at + u64::from(cut.fade);
                    end <= at || cut.at >= at + 900
                });
                assert!(quiet, "{speed}: hay un corte sobre el golpe de {beat}");
            }
            let total = groove.frames as u64;
            assert_eq!(origin(&cuts, lasting(total, speed)), total, "{speed}");
        }
    }

    #[test]
    fn crowded_or_empty_recordings_have_cuts_too() {
        let crowded: Vec<usize> = (1..200).map(|n| n * 1_300).collect();
        for (beats, frames) in [(&crowded[..], 200 * 1_300), (&[], 100_000), (&[], 1), (&[], 40)] {
            let groove = struck(beats, frames);
            for speed in [0.6, 0.93, 1.0, 1.07, 1.6] {
                let cuts = groove.cuts(speed);
                assert!(cuts.is_sorted_by(|one, other| one.at < other.at), "{frames} {speed}");
                let end = origin(&cuts, lasting(frames as u64, speed));
                assert_eq!(end, frames as u64, "{frames} {speed}");
                assert!(cuts.iter().all(|cut| cut.from <= frames as u64), "{frames} {speed}");
            }
        }
        assert_eq!(Groove::default().cuts(0.9), [Cut { at: 0, from: 0, fade: 0 }]);
    }

    #[test]
    fn same_speed_has_no_cuts() {
        let groove = struck(&[5_000, 30_000], 60_000);
        assert_eq!(groove.cuts(1.0).len(), 1);
    }
}
