//! El click dice todo: el tempo, el compás y cuál es el uno.
//!
//! Se buscan los golpes que suenan igual entre sí, que es lo que hace una máquina y nadie más. El más raro de los
//! que vuelven parejo es el uno, y lo que hay entre un uno y el otro dice cómo se cuenta.

use crate::bars::{segments, Bar, Meter};
use crate::hits::{hits, Hit};
use crate::Pulse;

/// Un sonido que aparece menos veces no marca nada.
const FEWEST: usize = 3;
/// Cuánto puede errar un golpe, contra lo que hay hasta el que sigue.
const OFF: f64 = 0.035;
/// Un compás no dura menos ni más que esto, en segundos.
const SHORTEST: f64 = 0.7;
const LONGEST: f64 = 8.0;
/// Lo que puede errar un golpe sin que haya cambiado el tempo, en segundos.
const LOOSE: f64 = 0.005;
/// Golpes por minuto. Más rápido que esto son mitades de otro más lento.
const FAST: f64 = 200.0;

/// Los golpes del click, sin lo que haya de otra cosa.
pub fn ticks(sound: &[f32], rate: u32) -> Vec<Hit> {
    let mut ticks = regular(hits(sound, rate));
    while let Some(kind) = echo(&ticks) {
        ticks.retain(|hit| hit.kind != kind);
    }
    ticks
}

/// Un sonido que siempre viene enseguida de otro más fuerte, a la misma distancia, es su eco.
fn echo(hits: &[Hit]) -> Option<usize> {
    kinds(hits).into_iter().find(|&kind| {
        let after: Vec<(f64, bool)> = hits
            .windows(2)
            .enumerate()
            .filter(|(_, two)| two[1].kind == kind)
            .map(|(index, two)| {
                let gap = two[1].at - two[0].at;
                // Las mitades caen en el medio. Un eco llega mucho antes.
                let alone = hits.get(index + 2).is_none_or(|next| next.at - two[1].at > 1.5 * gap);
                (gap, alone && two[0].kind != kind && two[0].level > two[1].level + 3.0)
            })
            .collect();
        let usual = median(after.iter().map(|(gap, _)| *gap).collect());
        let same = after.iter().filter(|(gap, weak)| *weak && (gap - usual).abs() < 0.004).count();
        usual < 0.25 && same >= FEWEST && same * 10 >= after.len() * 8
    })
}

/// Los momentos que tapa el click, desde y hasta qué segundo, contando los golpes que tapó la voz.
pub fn covered(sound: &[f32], rate: u32, hits: &[Hit]) -> Vec<(f64, f64)> {
    let times = filled(&hits.iter().map(|hit| hit.at).collect::<Vec<_>>());
    let step = (rate as usize / 1000).max(1);
    let level = |time: f64, after: usize| {
        let from = (time * f64::from(rate)) as usize + after * step;
        let piece = sound.get(from..from + step).unwrap_or(&[]);
        piece.iter().fold(0.0_f32, |most, sample| most.max(sample.abs()))
    };
    // Cuánto queda sonando un golpe: lo que pasa casi siempre, porque a veces la voz sigue encima.
    let usual = |after: usize| {
        let mut all: Vec<f32> = hits.iter().map(|hit| level(hit.at, after)).collect();
        all.sort_by(f32::total_cmp);
        all.get(all.len() * 2 / 5).copied().unwrap_or(0.0)
    };
    let top = (0..10).map(usual).fold(0.0, f32::max);
    let rings = (0..180).rev().find(|after| usual(*after) > 0.03 * top).unwrap_or(0);
    times.iter().map(|time| (time - 0.004, time + (rings + 8) as f64 / 1000.0)).collect()
}

/// `spoken` es cuándo habla la voz guía, desde y hasta qué segundo: sirve si el click no marca el uno.
pub fn pulse(hits: &[Hit], spoken: &[(f64, f64)]) -> Option<Pulse> {
    if hits.len() < 2 * FEWEST {
        return None;
    }
    let beats = hits.len();
    let by_place = if varied(hits) { placed(hits) } else { None };
    let hits = by_place.as_deref().unwrap_or(hits);
    if let Some(ones) = accents(hits, spoken) {
        let bars = counted(hits, &whole(hits, &ones));
        return Some(Pulse { segments: segments(&bars, LOOSE), beats, sure: true });
    }
    let (bars, sure) = guessed(hits, spoken);
    (!bars.is_empty()).then(|| Pulse { segments: segments(&bars, LOOSE), beats, sure })
}

fn times<'a>(hits: &'a [Hit], kind: usize) -> impl Iterator<Item = f64> + 'a {
    hits.iter().filter(move |hit| hit.kind == kind).map(|hit| hit.at)
}

fn kinds(hits: &[Hit]) -> Vec<usize> {
    let mut all: Vec<usize> = hits.iter().map(|hit| hit.kind).collect();
    all.sort_unstable();
    all.dedup();
    all
}

fn median(mut all: Vec<f64>) -> f64 {
    all.sort_by(f64::total_cmp);
    all.get(all.len() / 2).copied().unwrap_or(0.0)
}

const RATIOS: [f64; 11] =
    [1.0, 2.0, 3.0, 4.0, 1.5, 4.0 / 3.0, 0.5, 1.0 / 3.0, 0.25, 2.0 / 3.0, 0.75];

/// Qué parte de las veces lo que hay hasta el próximo es lo mismo que recién, o el doble, o la mitad.
fn evenness(times: &[f64]) -> f64 {
    let gaps: Vec<f64> = times.windows(2).map(|two| two[1] - two[0]).collect();
    if gaps.len() < 2 {
        return 0.0;
    }
    let even = gaps
        .windows(2)
        .filter(|two| RATIOS.iter().any(|ratio| (two[1] / two[0] / ratio - 1.0).abs() < 0.03))
        .count();
    even as f64 / (gaps.len() - 1) as f64
}

/// Una máquina tiene pocos sonidos. Si con cuatro no alcanza, esto lo toca otra cosa. Unos pocos de más pueden ser de
/// una voz que se metió, pero esos caen fuera de lugar.
fn varied(hits: &[Hit]) -> bool {
    let mut many: Vec<usize> = kinds(hits).iter().map(|kind| times(hits, *kind).count()).collect();
    many.sort_unstable_by(|a, b| b.cmp(a));
    let usual = many.iter().take(4).sum::<usize>();
    many.len() > 4 && (tidy(hits) || usual * 10 < hits.len() * 8)
}

/// Un shaker nunca suena dos veces igual, y comprimido cambia todavía más. Ahí no sirve comparar golpes sueltos: se
/// mira cuánto suenan, en promedio, los que caen en el mismo lugar del compás. `None` si ninguno se destaca.
fn placed(hits: &[Hit]) -> Option<Vec<Hit>> {
    const APART: f64 = 2.5;
    let gaps: Vec<f64> = hits.windows(2).map(|two| two[1].at - two[0].at).collect();
    let (mut on, mut last) = (vec![(hits.first()?, 0)], hits.first()?.at);
    for (index, hit) in hits.iter().enumerate().skip(1) {
        let steps = (hit.at - last) / usual(&gaps, index - 1);
        // Lo que cae en el medio de dos no es del click.
        if steps > 0.5 && (steps - steps.round()).abs() < 0.12 {
            on.push((hit, on[on.len() - 1].1 + steps.round() as usize));
            last = hit.at;
        }
    }
    if on.len() * 10 < hits.len() * 8 {
        return None;
    }
    let averages = |count: usize| -> Vec<f64> {
        let mut sums = vec![(0.0, 0.0); count];
        for (hit, place) in &on {
            let (sum, many) = &mut sums[place % count];
            *sum += f64::from(hit.level);
            *many += 1.0;
        }
        sums.iter().map(|(sum, many)| if *many > 0.0 { sum / many } else { -200.0 }).collect()
    };
    let sorted = |mut all: Vec<f64>| {
        all.sort_by(|a, b| b.total_cmp(a));
        all
    };
    // El compás es la vuelta más larga en la que un solo lugar se destaca: en las más cortas se destaca cada golpe
    // entre sus mitades, y en las que son dos compases hay dos iguales.
    let stands = |count: usize| {
        let all = sorted(averages(count));
        all[0] - all[1]
    };
    let most = (2..=16).map(stands).fold(0.0, f64::max);
    let count = (2..=16).rev().find(|count| stands(*count) > APART.max(0.5 * most))?;
    let levels = averages(count);
    let steps = sorted(levels.clone());
    let kind = |place: usize| {
        let louder = steps.windows(2).filter(|two| two[0] > levels[place % count]);
        louder.filter(|two| two[0] - two[1] > APART).count()
    };
    Some(on.iter().map(|(hit, place)| Hit { kind: kind(*place), ..(*hit).clone() }).collect())
}

/// Si ninguno cae fuera de lugar, son todos del click, suenen como suenen.
fn tidy(hits: &[Hit]) -> bool {
    evenness(&hits.iter().map(|hit| hit.at).collect::<Vec<_>>()) > 0.95
}

/// Solo los golpes que marca una máquina: los que suenan igual y vuelven parejo.
fn regular(all: Vec<Hit>) -> Vec<Hit> {
    if tidy(&all) {
        return all;
    }
    let keep: Vec<usize> = kinds(&all)
        .into_iter()
        .filter(|&kind| {
            let times: Vec<f64> = times(&all, kind).collect();
            times.len() >= FEWEST && evenness(&times) >= 0.6
        })
        .collect();
    let kept: Vec<Hit> = all.iter().filter(|hit| keep.contains(&hit.kind)).cloned().collect();
    if kept.len() * 2 >= all.len() || kept.len() >= 16 {
        return kept;
    }
    // Un click grabado con un instrumento de verdad nunca suena dos veces igual.
    let times: Vec<f64> = all.iter().map(|hit| hit.at).collect();
    if evenness(&times) < 0.6 {
        return Vec::new();
    }
    all.into_iter().map(|hit| Hit { kind: 0, ..hit }).collect()
}

/// Cuándo suena el uno, si es distinto de los demás.
fn accents(hits: &[Hit], spoken: &[(f64, f64)]) -> Option<Vec<f64>> {
    let song = hits.last()?.at - hits.first()?.at;
    let loudness = |same: bool, kind: usize| {
        let some = hits.iter().filter(|hit| (hit.kind == kind) == same);
        median(some.map(|hit| f64::from(hit.level)).collect())
    };
    let mut best: Option<(usize, f32, Vec<f64>)> = None;
    for kind in kinds(hits) {
        let ones = expected(times(hits, kind).collect());
        let gaps: Vec<f64> = ones.windows(2).map(|two| two[1] - two[0]).collect();
        let bar = median(gaps.clone());
        // El tempo puede cambiar en el medio: se compara cada uno con los de al lado.
        let covered: f64 = gaps
            .iter()
            .enumerate()
            .filter(|(index, gap)| **gap < 1.6 * usual(&gaps, *index))
            .map(|(_, gap)| gap)
            .sum();
        // El uno vuelve parejo, aunque a veces falte. Lo que aparece salteado es otra cosa.
        let even = gaps
            .iter()
            .enumerate()
            .filter(|(index, gap)| {
                let times = *gap / usual(&gaps, *index);
                times > 0.9 && (times / times.round() - 1.0).abs() < OFF
            })
            .count();
        if !(SHORTEST..LONGEST).contains(&bar) || covered < 0.5 * song || even * 10 < gaps.len() * 7
        {
            continue;
        }
        let inside =
            |two: &[f64]| hits.iter().filter(|hit| hit.at >= two[0] && hit.at < two[1]).count();
        let count = median(ones.windows(2).map(|two| inside(two) as f64).collect()) as usize;
        let pulses = 60.0 * count as f64 / bar;
        // Uno sí y uno no, y rápido: son los golpes y sus mitades, y no se sabe cuál es el uno.
        if count < 2 || (count <= 3 && pulses > FAST) || (count > 12 && pulses < 240.0) {
            continue;
        }
        let (level, others) = (loudness(true, kind), loudness(false, kind));
        // El uno puede sonar distinto, pero no mucho más suave: eso es una mitad.
        if level < others - 3.0 {
            continue;
        }
        // Y despacio, si los otros son mucho más suaves o si la voz cuenta de a uno por fuerte.
        let halves = level > others + 5.0 || counts(spoken, bar) > counts(spoken, bar / 2.0);
        if count == 2 && halves {
            continue;
        }
        let better = best.as_ref().is_none_or(|(most, loudest, _)| {
            count > *most || (count == *most && level as f32 > *loudest)
        });
        if better {
            best = Some((count, level as f32, ones));
        }
    }
    let (count, _, ones) = best?;
    let pace = 60.0 * count as f64 / median(ones.windows(2).map(|two| two[1] - two[0]).collect());
    if count == 8 && pace < 130.0 {
        // Un acento cada dos compases.
        let middles = ones.windows(2).map(|two| f64::midpoint(two[0], two[1]));
        let mut all: Vec<f64> = ones.iter().copied().chain(middles).collect();
        all.sort_by(f64::total_cmp);
        return Some(all);
    }
    Some(ones)
}

/// Sin los que cayeron entre dos que están justo donde tenían que estar: es la voz, que sonó parecido.
fn expected(times: Vec<f64>) -> Vec<f64> {
    let gaps: Vec<f64> = times.windows(2).map(|two| two[1] - two[0]).collect();
    let stray = |index: usize| {
        let around = index > 0 && index < gaps.len();
        let usual = usual(&gaps, index);
        around
            && ((gaps[index - 1] + gaps[index]) / usual - 1.0).abs() < OFF
            && (gaps[index] / usual - 1.0).abs() > OFF
    };
    times.iter().enumerate().filter(|(index, _)| !stray(*index)).map(|(_, time)| *time).collect()
}

/// Cuánto hay entre un golpe y el siguiente cerca de ese, casi siempre.
fn usual(gaps: &[f64], index: usize) -> f64 {
    median(gaps[index.saturating_sub(6)..(index + 7).min(gaps.len())].to_vec())
}

/// Cuántas veces la voz tarda eso entre una palabra y la que sigue.
fn counts(spoken: &[(f64, f64)], beat: f64) -> usize {
    spoken.windows(2).filter(|two| ((two[1].0 - two[0].0) / beat - 1.0).abs() < 0.1).count()
}

/// Dónde empieza cada compás, con los que no se oyeron: porque los tapó la voz, o porque el click se calló.
fn whole(hits: &[Hit], ones: &[f64]) -> Vec<f64> {
    let gaps: Vec<f64> = ones.windows(2).map(|two| two[1] - two[0]).collect();
    let mut all = Vec::new();
    for (index, two) in ones.windows(2).enumerate() {
        all.push(two[0]);
        let usual = usual(&gaps, index);
        let times = (gaps[index] / usual).round();
        if times >= 2.0 && (gaps[index] / usual / times - 1.0).abs() < OFF {
            all.extend((1..times as usize).map(|n| two[0] + gaps[index] * n as f64 / times));
        }
    }
    all.extend(ones.last());
    // Una cuenta de entrada puede ir sin acentos: son compases enteros antes del primer uno.
    if let ([first, second, ..], Some(opening)) = (all.as_slice(), hits.first()) {
        let (first, bar) = (*first, second - first);
        let before = ((first - opening.at) / bar + OFF).floor() as usize;
        let mut added: Vec<f64> = (1..=before).rev().map(|n| first - bar * n as f64).collect();
        added.append(&mut all);
        all = added;
    }
    // El último compás también se cuenta, aunque después no venga otro uno.
    if let [.., before, last] = all[..] {
        all.push(last + (last - before) * slowing(&all));
    }
    all
}

/// Cuántas veces más largo va a ser el compás que sigue. Muchas canciones terminan frenando.
fn slowing(edges: &[f64]) -> f64 {
    let [.., a, b, c, d] = *edges else { return 1.0 };
    let (first, second) = ((c - b) / (b - a), (d - c) / (c - b));
    let same = (first > 1.01) == (second > 1.01) && (first < 0.99) == (second < 0.99);
    let slow = (second - 1.0).abs() > 0.01 && (first - second).abs() < 0.04;
    if same && slow {
        second
    } else {
        1.0
    }
}

/// Cómo se cuenta cada compás.
fn counted(hits: &[Hit], edges: &[f64]) -> Vec<Bar> {
    /// Cuánto dura, cuántos golpes tiene adentro y cómo parece contarse.
    type Heard = (f64, usize, Option<Meter>);
    let heard: Vec<Heard> = edges
        .windows(2)
        .map(|two| {
            let (start, end) = (two[0], two[1]);
            let inside: Vec<&Hit> =
                hits.iter().filter(|hit| hit.at > start + 0.02 && hit.at < end - 0.02).collect();
            (end - start, inside.len(), meter(&inside, start, end))
        })
        .collect();
    let vote = |same: &dyn Fn(&Heard) -> bool| -> Option<(Meter, usize)> {
        let mut votes: Vec<(Meter, usize)> = Vec::new();
        for meter in heard.iter().filter(|bar| same(bar)).filter_map(|(_, _, meter)| *meter) {
            match votes.iter_mut().find(|(other, _)| *other == meter) {
                Some((_, count)) => *count += 1,
                None => votes.push((meter, 1)),
            }
        }
        votes.into_iter().max_by_key(|(_, count)| *count)
    };
    edges
        .windows(2)
        .zip(&heard)
        .map(|(two, (long, count, _))| {
            // Los compases que duran lo mismo se cuentan igual, aunque en alguno el click marque las mitades. Y si
            // va frenando, ninguno dura lo mismo, pero tiene los mismos golpes.
            let as_long = vote(&|(other, _, _)| (other / long - 1.0).abs() < 0.015);
            let as_many = || vote(&|(_, other, _)| other == count);
            let known = match as_long {
                Some((_, votes)) if votes >= FEWEST => as_long,
                _ => as_many().or(as_long),
            };
            let meter = known.map_or(Meter { beats: 4, unit: 4 }, |(meter, _)| meter);
            Bar { start: two[0], end: two[1], meter }
        })
        .collect()
}

/// El compás, por los golpes que hay adentro. `None` si no hay ninguno.
fn meter(inside: &[&Hit], start: f64, end: f64) -> Option<Meter> {
    let bar = end - start;
    let places = |count: usize| -> Option<Vec<usize>> {
        let step = bar / count as f64;
        inside
            .iter()
            .map(|hit| {
                let place = (hit.at - start) / step;
                let off = (place - place.round()).abs();
                (off < 0.12 && off * step < 0.025).then_some(place.round() as usize)
            })
            .collect()
    };
    if inside.is_empty() {
        return None;
    }
    let (count, places) = (2..=24).find_map(|count| Some((count, places(count)?)))?;
    let pulses = 60.0 * count as f64 / bar;
    // Si hay golpes fuertes y suaves, los fuertes cuentan y los otros son sus mitades o sus tercios.
    let every = strong(inside, &places, count);
    Some(match (count, every) {
        (_, Some(3)) if count >= 6 => Meter { beats: count as u32, unit: 8 },
        (4, Some(2)) if pulses <= FAST => Meter { beats: 4, unit: 4 },
        (_, Some(every)) if count / every >= 2 => Meter { beats: (count / every) as u32, unit: 4 },
        (6, _) if pulses > 250.0 => Meter { beats: 3, unit: 4 },
        (6, _) if pulses < 100.0 => Meter { beats: 6, unit: 4 },
        (6 | 9 | 12, _) => Meter { beats: count as u32, unit: 8 },
        (7, _) if pulses > FAST => Meter { beats: 7, unit: 8 },
        (8, _) => Meter { beats: 4, unit: 4 },
        (10, _) => Meter { beats: 5, unit: 4 },
        (16, _) => Meter { beats: 4, unit: 4 },
        (24, _) => Meter { beats: 12, unit: 8 },
        _ => Meter { beats: count as u32, unit: 4 },
    })
}

/// Cada cuántos golpes hay uno que suena más fuerte que los de al lado, sin contar el uno.
fn strong(inside: &[&Hit], places: &[usize], count: usize) -> Option<usize> {
    [2, 3, 4].into_iter().find(|&every| {
        if !count.is_multiple_of(every) || count == every {
            return false;
        }
        let part = |on: bool| -> Vec<&Hit> {
            let here = inside.iter().zip(places).filter(|(_, place)| (*place % every == 0) == on);
            here.map(|(hit, _)| *hit).collect()
        };
        let (on, between) = (part(true), part(false));
        let (Some(first), false) = (on.first(), between.is_empty()) else { return false };
        // Todos los fuertes suenan igual, y ninguno de los otros suena como ellos.
        on.iter().all(|hit| hit.kind == first.kind)
            && between.iter().all(|hit| hit.kind != first.kind)
            && on.len() + 1 >= count / every
    })
}

/// Todos los golpes suenan igual: el tempo se sabe, y el compás se supone.
fn guessed(hits: &[Hit], spoken: &[(f64, f64)]) -> (Vec<Bar>, bool) {
    // Si uno sí y uno no suenan distinto, cuentan los más fuertes.
    let loudest = kinds(hits)
        .into_iter()
        .map(|kind| {
            let own = hits.iter().filter(|hit| hit.kind == kind);
            (kind, median(own.map(|hit| f64::from(hit.level)).collect()))
        })
        .filter(|(kind, _)| {
            let own = times(hits, *kind).count();
            own * 4 >= hits.len()
        })
        .max_by(|a, b| a.1.total_cmp(&b.1));
    let strong: Vec<f64> = match loudest {
        Some((kind, _)) => times(hits, kind).collect(),
        None => hits.iter().map(|hit| hit.at).collect(),
    };
    let all: Vec<f64> = hits.iter().map(|hit| hit.at).collect();
    let step = |times: &[f64]| median(times.windows(2).map(|two| two[1] - two[0]).collect());
    let (every, each) = (step(&strong), step(&all));
    // Solo si los fuertes son uno de cada dos o de cada tres. Si no, es un click que cambia de sonido.
    let parts = (every / each).round();
    let halves = (parts == 2.0 || parts == 3.0)
        && (every / each / parts - 1.0).abs() < OFF
        && 60.0 / every < FAST;
    let chosen = if halves { strong } else { all };
    let compound = halves && parts == 3.0;
    let mut beats = filled(&chosen);
    if 60.0 / step(&beats) > 1.2 * FAST {
        beats = beats.into_iter().step_by(2).collect();
    }
    let (per_bar, first, known) = phase(&beats, spoken, if compound { 2 } else { 4 });
    let meter = if compound {
        Meter { beats: 3 * per_bar as u32, unit: 8 }
    } else {
        Meter { beats: per_bar as u32, unit: 4 }
    };
    let ones: Vec<f64> = beats.iter().skip(first).step_by(per_bar).copied().collect();
    let mut bars: Vec<Bar> =
        ones.windows(2).map(|two| Bar { start: two[0], end: two[1], meter }).collect();
    if let Some(last) = bars.last().cloned() {
        bars.push(Bar { start: last.end, end: 2.0 * last.end - last.start, meter });
    }
    (bars, known)
}

/// Los golpes seguidos, con los que faltan en el medio.
fn filled(times: &[f64]) -> Vec<f64> {
    let gaps: Vec<f64> = times.windows(2).map(|two| two[1] - two[0]).collect();
    let mut all = Vec::new();
    for (index, two) in times.windows(2).enumerate() {
        all.push(two[0]);
        let count = (gaps[index] / usual(&gaps, index)).round();
        if count >= 2.0 {
            all.extend((1..count as usize).map(|n| two[0] + gaps[index] * n as f64 / count));
        }
    }
    all.extend(times.last());
    all
}

/// Cuántos golpes tiene el compás y cuál es el primer uno, por la voz: anuncia cada parte justo antes de que empiece.
fn phase(beats: &[f64], spoken: &[(f64, f64)], usual: usize) -> (usize, usize, bool) {
    let mut ones = Vec::new();
    for (index, (start, end)) in spoken.iter().enumerate() {
        let next = beats.partition_point(|beat| beat - start < 0.0).clamp(1, beats.len() - 1);
        let beat = beats[next] - beats[next - 1];
        // Mientras sigue contando no terminó de anunciar.
        if spoken.get(index + 1).is_some_and(|(start, _)| start - end < 1.5 * beat) {
            continue;
        }
        // La última palabra puede pasarse un poco del uno. Pero el golpe en el que se la dice no es.
        let one = beats.partition_point(|time| *time < (end - 0.35 * beat).max(start + 0.3 * beat));
        if one < beats.len() {
            ones.push(one);
        }
    }
    // Cuántos caen en el mismo golpe del compás, y en cuál.
    let agree = |per_bar: usize| {
        (0..per_bar)
            .map(|first| (ones.iter().filter(|one| *one % per_bar == first).count(), first))
            .max_by_key(|(count, first)| (*count, per_bar - first))
            .unwrap_or((0, 0))
    };
    let (votes, first) = agree(usual);
    let all = ones.len();
    if usual == 4 && all >= 4 && votes * 5 < all * 3 {
        let (threes, first) = agree(3);
        if threes * 10 >= all * 9 {
            return (3, first, true);
        }
    }
    if votes >= 2 && votes * 2 > all {
        (usual, first, true)
    } else {
        (usual, 0, false)
    }
}

#[cfg(test)]
mod tests {
    use crate::testing::{Chance, Tape, BEAT, CHORUS, FOUR, HALF, ONE, RATE, THREE, TWO};
    use crate::{click, guides_together, Segment};

    /// Compases iguales: el tempo en golpes por minuto, cuántos tiene cada uno y cuántos compases.
    fn bars(tape: &mut Tape, from: f64, pace: f64, beats: usize, bars: usize) -> f64 {
        let beat = 60.0 / pace;
        for n in 0..beats * bars {
            tape.tick(from + beat * n as f64, if n % beats == 0 { ONE } else { BEAT });
        }
        from + beat * (beats * bars) as f64
    }

    fn told(segment: &Segment) -> (f64, u32, u32, u32) {
        (segment.bpm, segment.beats_per_bar, segment.beat_unit, segment.bars)
    }

    #[test]
    fn hears_tempo_meter_and_the_first_beat() {
        for (pace, beats, expected) in [
            (84.0, 4, (84.0, 4, 4, 20)),
            (74.5, 4, (74.5, 4, 4, 20)),
            (148.0, 4, (148.0, 4, 4, 20)),
            (92.0, 3, (92.0, 3, 4, 20)),
            (96.0, 2, (96.0, 2, 4, 20)),
            (110.0, 5, (110.0, 5, 4, 20)),
            // Seis corcheas: la negra va a dos tercios de eso.
            (174.0, 6, (87.0, 6, 8, 20)),
        ] {
            let mut tape = Tape::new(120.0);
            bars(&mut tape, 1.37, pace, beats, 20);
            let heard = click(&tape.0, RATE).unwrap();
            assert!(heard.sure);
            let [only] = &heard.segments[..] else { panic!("{pace}: {:?}", heard.segments) };
            assert_eq!(told(only), expected);
            assert!((only.start - 1.37).abs() < 0.002, "{pace}: {}", only.start);
        }
    }

    #[test]
    fn halves_do_not_change_the_count() {
        for (pace, parts) in [(72.0, 2), (120.0, 2), (66.0, 4)] {
            let mut tape = Tape::new(90.0);
            bars(&mut tape, 0.0, pace, 4, 16);
            for n in (0..64 * parts).filter(|n| n % parts != 0) {
                tape.tick(60.0 / pace * n as f64 / parts as f64, HALF);
            }
            let heard = click(&tape.0, RATE).unwrap();
            assert_eq!(told(&heard.segments[0]), (pace, 4, 4, 16), "{parts}");
        }
    }

    #[test]
    fn a_shaker_never_sounds_twice_the_same() {
        let mut tape = Tape::new(90.0);
        let mut chance = Chance(7);
        for n in 0..128 {
            let loud = [0.8, 0.13, 0.33, 0.13][n % 4] * if n % 8 == 4 { 0.42 } else { 1.0 };
            tape.add(0.4 + 0.4 * n as f64, 0.02, |time| {
                loud * chance.next() * (-250.0 * time).exp()
            });
        }
        let heard = click(&tape.0, RATE).unwrap();
        let [only] = &heard.segments[..] else { panic!("{:?}", heard.segments) };
        assert_eq!(told(only), (75.0, 4, 4, 16));
        assert!((only.start - 0.4).abs() < 0.004, "{}", only.start);
    }

    #[test]
    fn follows_the_changes() {
        let mut tape = Tape::new(120.0);
        let second = bars(&mut tape, 0.0, 100.0, 4, 12);
        let third = bars(&mut tape, second, 100.0, 2, 1);
        let fourth = bars(&mut tape, third, 100.0, 4, 8);
        bars(&mut tape, fourth, 124.0, 4, 10);
        let heard = click(&tape.0, RATE).unwrap();
        let found: Vec<_> = heard.segments.iter().map(told).collect();
        let expected = [(100.0, 4, 4, 12), (100.0, 2, 4, 1), (100.0, 4, 4, 8), (124.0, 4, 4, 10)];
        assert_eq!(found, expected);
        for (segment, start) in heard.segments.iter().zip([0.0, second, third, fourth]) {
            assert!((segment.start - start).abs() < 0.004, "{} {start}", segment.start);
        }
    }

    #[test]
    fn slowing_down_is_one_segment() {
        let mut tape = Tape::new(90.0);
        let from = bars(&mut tape, 0.0, 90.0, 4, 16);
        // Baja parejo, dos golpes por minuto en cada segundo.
        for n in 0..16 {
            let gone = 120.0 * f64::from(n);
            let at = from + gone / (90.0 + (90.0 * 90.0 - 2.0 * gone).sqrt());
            tape.tick(at, if n % 4 == 0 { ONE } else { BEAT });
        }
        let heard = click(&tape.0, RATE).unwrap();
        let [steady, slowing] = &heard.segments[..] else { panic!("{:?}", heard.segments) };
        assert_eq!(told(steady).0, 90.0);
        assert!(slowing.end_bpm.unwrap() < 70.0, "{slowing:?}");
    }

    #[test]
    fn silence_in_the_middle_moves_nothing() {
        let mut tape = Tape::new(80.0);
        bars(&mut tape, 0.0, 96.0, 4, 28);
        let (from, to) = (20 * RATE as usize - 700, 40 * RATE as usize - 700);
        tape.0[from..to].fill(0.0);
        let heard = click(&tape.0, RATE).unwrap();
        assert_eq!(heard.segments.iter().map(told).collect::<Vec<_>>(), [(96.0, 4, 4, 28)]);
    }

    #[test]
    fn an_echo_is_not_a_beat() {
        let mut tape = Tape::new(60.0);
        bars(&mut tape, 0.0, 80.0, 4, 16);
        for n in (RATE as usize / 11..tape.0.len()).rev() {
            tape.0[n] += 0.3 * tape.0[n - RATE as usize / 11];
        }
        assert_eq!(told(&click(&tape.0, RATE).unwrap().segments[0]), (80.0, 4, 4, 16));
    }

    #[test]
    fn the_voice_says_which_is_the_first_beat() {
        // Todos los golpes iguales, y la voz que anuncia en el último compás de cada parte.
        let mut tape = Tape::new(80.0);
        let beat = 0.75;
        for n in 0..100 {
            tape.tick(0.5 + beat * f64::from(n), BEAT);
        }
        let alone = click(&tape.0, RATE).unwrap();
        assert!(!alone.sure);
        for part in 0..5 {
            // El uno es el tercer golpe de los que suenan.
            let bar = 0.5 + beat * f64::from(2 + 16 * part + 12);
            for (n, word) in [CHORUS, TWO, THREE, FOUR].into_iter().enumerate() {
                tape.say(bar + beat * n as f64, word, 0.4);
            }
        }
        let (pulse, said) = guides_together(&tape.0, RATE);
        let pulse = pulse.unwrap();
        assert_eq!(said.phrases.len(), 20, "{said:?}");
        assert!(pulse.sure);
        let place = (pulse.segments[0].start - 0.5) / beat;
        assert!((place.rem_euclid(4.0) - 2.0).abs() < 0.01, "{place}");
    }

    #[test]
    fn what_is_not_a_click_gives_nothing() {
        assert!(click(&[], RATE).is_none());
        assert!(click(&vec![0.0; 100_000], RATE).is_none());
        let mut tape = Tape::new(20.0);
        tape.hiss(0.3);
        assert!(click(&tape.0, RATE).is_none());
    }
}
