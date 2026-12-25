//! De dónde empieza cada compás, a los tramos que van al mismo tempo.

use serde::Serialize;

/// Unos compases con el mismo pulso.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    /// Dónde cae el primer uno.
    pub start_seconds: f64,
    /// Negras por minuto, aunque el compás se cuente en corcheas.
    pub bpm: f64,
    pub beats_per_bar: u32,
    pub beat_unit: u32,
    pub bars: u32,
    /// A qué tempo llega, si va cambiando de a poco.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_bpm: Option<f64>,
}

/// Cuántos golpes tiene un compás, y qué figura es cada uno.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Meter {
    pub beats: u32,
    pub unit: u32,
}

impl Meter {
    /// Cuántas negras dura.
    fn quarters(self) -> f64 {
        f64::from(self.beats * 4) / f64::from(self.unit)
    }
}

/// Un compás escuchado.
#[derive(Debug, Clone)]
pub struct Bar {
    pub start: f64,
    pub end: f64,
    pub meter: Meter,
}

/// Junta los compases que van al mismo tempo. Tienen que venir en orden. `loose` es lo que puede errar uno sin que
/// haya cambiado, en segundos.
pub fn segments(bars: &[Bar], loose: f64) -> Vec<Segment> {
    let mut found = Vec::new();
    let mut from = 0;
    while from < bars.len() {
        let mut to = from + 1;
        while to < bars.len()
            && follows(&bars[to - 1], &bars[to])
            && Line::through(&bars[from..=to]).worst < loose
        {
            to += 1;
        }
        found.push(from..to);
        from = to;
    }
    // El último compás de un tramo puede haber entrado de casualidad en el anterior.
    for index in 1..found.len() {
        let (before, after) = (found[index - 1].clone(), found[index].clone());
        if after.start != before.end || !follows(&bars[before.end - 1], &bars[after.start]) {
            continue;
        }
        let cost = |cut: usize| {
            Line::through(&bars[before.start..cut]).error
                + Line::through(&bars[cut..after.end]).error
        };
        let low = before.start.max(before.end.saturating_sub(4)) + 1;
        let best =
            (low..=before.end).min_by(|a, b| cost(*a).total_cmp(&cost(*b))).unwrap_or(before.end);
        found[index - 1].end = best;
        found[index].start = best;
    }
    let mut all: Vec<Segment> = Vec::new();
    let mut index = 0;
    while index < found.len() {
        // Muchos tramos cortos seguidos pueden ser uno que acelera o que frena.
        let run = found[index..].iter().take_while(|range| range.len() <= 2).count();
        let ramp = (2..=run).rev().find_map(|count| {
            let range = found[index].start..found[index + count - 1].end;
            Some((count, ramp(&bars[range], loose)?))
        });
        if let Some((count, segment)) = ramp {
            all.push(segment);
            index += count;
        } else {
            all.push(steady(&bars[found[index].clone()], loose));
            index += 1;
        }
    }
    all
}

/// El compás que sigue empieza donde termina este, y se cuenta igual.
fn follows(one: &Bar, next: &Bar) -> bool {
    one.meter == next.meter && (one.end - next.start).abs() < 1e-6
}

/// La recta que mejor pasa por donde empieza cada compás.
struct Line {
    start: f64,
    length: f64,
    /// Lo que más se aparta uno, y la suma de los cuadrados de todos.
    worst: f64,
    error: f64,
}

impl Line {
    fn through(bars: &[Bar]) -> Self {
        let edges = || bars.iter().map(|bar| bar.start).chain(bars.last().map(|bar| bar.end));
        let count = (bars.len() + 1) as f64;
        let middle = (count - 1.0) / 2.0;
        let mean = edges().sum::<f64>() / count;
        let (mut rise, mut run) = (0.0, 0.0);
        for (index, time) in edges().enumerate() {
            let along = index as f64 - middle;
            rise += along * (time - mean);
            run += along * along;
        }
        let length = rise / run.max(1e-9);
        let start = mean - middle * length;
        let (mut worst, mut error) = (0.0_f64, 0.0);
        for (index, time) in edges().enumerate() {
            let off = time - start - index as f64 * length;
            worst = worst.max(off.abs());
            error += off * off;
        }
        Self { start, length, worst, error }
    }
}

fn steady(bars: &[Bar], loose: f64) -> Segment {
    let meter = bars[0].meter;
    let line = Line::through(bars);
    let count = bars.len() as f64;
    let heard = 60.0 * meter.quarters() / line.length;
    // Casi nadie usa un tempo con decimales. Vale el más redondo que no se aparte de lo que se escuchó.
    let bpm = [1.0, 2.0, 10.0, 100.0, 1000.0]
        .iter()
        .map(|parts| (heard * parts).round() / parts)
        .find(|bpm| (60.0 * meter.quarters() / bpm - line.length).abs() * count < 0.6 * loose)
        .unwrap_or(heard);
    let length = 60.0 * meter.quarters() / bpm;
    let start = line.start + (line.length - length) * count / 2.0;
    Segment {
        start_seconds: start.max(0.0),
        bpm,
        beats_per_bar: meter.beats,
        beat_unit: meter.unit,
        bars: bars.len() as u32,
        end_bpm: None,
    }
}

/// Un tramo que cambia parejo de un tempo a otro, si es eso.
fn ramp(bars: &[Bar], loose: f64) -> Option<Segment> {
    let (first, last) = (bars.first()?, bars.last()?);
    if !bars.windows(2).all(|two| follows(&two[0], &two[1])) {
        return None;
    }
    let quarters = first.meter.quarters();
    let all = quarters * bars.len() as f64;
    let lasts = last.end - first.start;
    // Lo que dura y las negras que tiene dan el tempo del medio: falta saber cuánto cambia.
    let middle = 60.0 * all / lasts;
    let off = |change: f64| {
        let (from, growth) = (middle - change / 2.0, change / lasts);
        bars.iter()
            .enumerate()
            .map(|(index, bar)| {
                let gone = index as f64 * quarters;
                let time =
                    120.0 * gone / (from + (from * from + 120.0 * growth * gone).max(0.0).sqrt());
                (first.start + time - bar.start).abs()
            })
            .fold(0.0, f64::max)
    };
    let (mut low, mut high) = (-middle, middle);
    for _ in 0..60 {
        let (a, b) = (low + (high - low) / 3.0, high - (high - low) / 3.0);
        if off(a) < off(b) {
            high = b;
        } else {
            low = a;
        }
    }
    let change = (low + high) / 2.0;
    if off(change) > 2.0 * loose || change.abs() < 0.02 * middle {
        return None;
    }
    let tidy = |bpm: f64| (bpm * 10.0).round() / 10.0;
    Some(Segment {
        start_seconds: first.start,
        bpm: tidy(middle - change / 2.0),
        beats_per_bar: first.meter.beats,
        beat_unit: first.meter.unit,
        bars: bars.len() as u32,
        end_bpm: Some(tidy(middle + change / 2.0)),
    })
}
