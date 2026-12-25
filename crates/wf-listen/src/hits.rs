//! Los golpes de una pista de click: cuándo cae cada uno, y cuáles suenan igual.

use crate::spectrum::{bands, Spectrum};

/// Un golpe.
#[derive(Debug, Clone)]
pub struct Hit {
    /// En qué segundo empieza.
    pub at: f64,
    /// Qué tan fuerte suena, en decibeles.
    pub level: f32,
    /// Cuánto hay de grave, de medio y de agudo, en decibeles contra lo que más hay.
    pub shape: [f32; BANDS],
    /// Los que suenan igual tienen el mismo número.
    pub kind: usize,
}

pub const BANDS: usize = 9;
/// Lo que se mira de cada golpe para compararlo con los otros, en segundos.
const LOOK: f64 = 0.03;
/// Un golpe es algo que de golpe suena tantas veces más fuerte que lo de recién.
const JUMP: f32 = 2.5;
/// Lo que está tanto más abajo que los golpes es ruido, o lo que se filtró de otra pista.
const FAINT: f32 = 0.02;
/// Dos golpes más juntos que esto, en milisegundos, son uno solo.
const APART: usize = 45;

/// Todos los golpes, en orden. Los que suenan igual ya vienen agrupados.
pub fn hits(sound: &[f32], rate: u32) -> Vec<Hit> {
    let step = (rate as usize / 1000).max(1);
    let peaks: Vec<f32> = sound
        .chunks(step)
        .map(|piece| piece.iter().fold(0.0_f32, |most, sample| most.max(sample.abs())))
        .collect();
    let floor = FAINT * loud(&peaks);
    if floor <= 0.0 {
        return Vec::new();
    }
    let most = |from: usize, to: usize| {
        peaks[from.min(peaks.len())..to.min(peaks.len())].iter().fold(0.0_f32, |a, b| a.max(*b))
    };
    let mut found = Vec::new();
    let mut now = 0;
    while now < peaks.len() {
        let before = most(now.saturating_sub(20), now.saturating_sub(1));
        let after = most(now, now + 4);
        if peaks[now] > floor && after > JUMP * before.max(floor / JUMP) {
            // Empieza donde pasa una parte de lo que va a llegar a sonar: no depende de cuán fuerte sea.
            let top = most(now, now + 12);
            let from = now.saturating_sub(3) * step;
            let to = ((now + 12) * step).min(sound.len());
            let first = sound[from..to].iter().position(|sample| sample.abs() >= 0.25 * top);
            found.push(from + first.unwrap_or(0));
            now += APART;
        } else {
            now += 1;
        }
    }
    let mut all = described(sound, rate, &found);
    grouped(&mut all);
    all
}

/// Qué tan fuerte suenan los golpes más fuertes, sin contar alguno suelto.
fn loud(peaks: &[f32]) -> f32 {
    // Un click suena una parte muy chica del tiempo: se mira lo más fuerte de cada medio segundo.
    let mut tops: Vec<f32> =
        peaks.chunks(500).map(|some| some.iter().fold(0.0_f32, |a, b| a.max(*b))).collect();
    tops.sort_by(f32::total_cmp);
    tops.get(tops.len() * 9 / 10).copied().unwrap_or(0.0)
}

fn described(sound: &[f32], rate: u32, starts: &[usize]) -> Vec<Hit> {
    let long = (LOOK * f64::from(rate)) as usize;
    let size = (long * 2).next_power_of_two();
    let mut spectrum = Spectrum::new(long, size);
    let high = (0.45 * rate as f32).min(7000.0);
    let edges = bands(BANDS, (180.0, high), rate, size);
    let mut power = Vec::new();
    starts
        .iter()
        .map(|&start| {
            // La ventana tapa el principio y el final: se la adelanta para que no se pierda el ataque.
            spectrum.power(sound, start as isize - long as isize / 4, &mut power);
            let mut shape = [0.0; BANDS];
            for (band, cell) in shape.iter_mut().enumerate() {
                *cell = power[edges[band]..edges[band + 1].min(power.len())].iter().sum::<f32>();
            }
            let all = shape.iter().sum::<f32>() + 1e-12;
            let top = shape.iter().fold(1e-12_f32, |a, b| a.max(*b));
            let shape = shape.map(|one| (10.0 * (one / top + 1e-9).log10()).max(-40.0));
            Hit { at: start as f64 / f64::from(rate), level: 10.0 * all.log10(), shape, kind: 0 }
        })
        .collect()
}

/// Cuánto se diferencian dos golpes. Hasta 1 son el mismo sonido.
fn difference(one: &Hit, other: &Hit) -> f32 {
    let (mut sum, mut weights) = (0.0, 0.0);
    for (a, b) in one.shape.iter().zip(&other.shape) {
        // Una banda casi vacía no dice nada: ahí hay solo ruido.
        let weight = 10.0_f32.powf(a.max(*b) / 20.0);
        sum += weight * (a - b).powi(2);
        weights += weight;
    }
    let shape = (sum / weights.max(1e-6)).sqrt() / 4.0;
    shape.max((one.level - other.level).abs() / 2.0)
}

fn grouped(hits: &mut [Hit]) {
    let mut kinds: Vec<(Hit, f32)> = Vec::new();
    for hit in hits.iter_mut() {
        let near = kinds
            .iter()
            .enumerate()
            .map(|(index, (model, _))| (difference(model, hit), index))
            .min_by(|a, b| a.0.total_cmp(&b.0));
        match near {
            Some((apart, index)) if apart < 1.0 => {
                let (model, count) = &mut kinds[index];
                *count += 1.0;
                model.level += (hit.level - model.level) / *count;
                for (a, b) in model.shape.iter_mut().zip(&hit.shape) {
                    *a += (b - *a) / *count;
                }
            }
            _ => kinds.push((hit.clone(), 1.0)),
        }
    }
    // Los que quedaron pegados son el mismo, visto en dos momentos.
    let mut same: Vec<usize> = (0..kinds.len()).collect();
    for one in 0..kinds.len() {
        for other in 0..one {
            if difference(&kinds[one].0, &kinds[other].0) < 0.8 {
                same[one] = same[other];
                break;
            }
        }
    }
    for hit in hits {
        let nearest = kinds
            .iter()
            .enumerate()
            .min_by(|a, b| difference(&a.1 .0, hit).total_cmp(&difference(&b.1 .0, hit)));
        hit.kind = nearest.map_or(0, |(index, _)| same[index]);
    }
}
