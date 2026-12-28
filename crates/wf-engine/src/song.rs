use std::ops::Range;

use crate::click::{Marking, Stroke};
use crate::voice::Telling;

/// Un golpe del pulso.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Beat {
    pub frame: i64,
    /// Primer golpe del compás.
    pub downbeat: bool,
}

/// Una parte de la canción. Llega hasta donde empieza la siguiente.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Section {
    pub start: i64,
    /// Cuántos cuadros antes ya se la oye, si la voz se adelanta al compás. Eso está grabado sobre
    /// el final de la parte de antes.
    pub early: i64,
    /// Adónde vuelve al repetirse. Es el principio, salvo que empiece con lo último de la de antes,
    /// que se está apagando: eso va una sola vez.
    pub again: i64,
    /// Hasta dónde llega antes de volver. Es el final, salvo que ahí ya se oiga lo que se adelanta de la que
    /// sigue: eso va recién al salir.
    pub until: i64,
    /// Se repite sola, hasta que alguien la suelte.
    pub hold: bool,
    /// Va sin click. El compás de antes de salir se cuenta igual, para que nadie entre de sorpresa.
    pub quiet: bool,
    /// Con qué palabra la anuncia la voz.
    pub name: Option<usize>,
    /// Con qué palabra se dice la indicación para los que tocan: «Suave», «Entra la batería».
    pub hint: Option<usize>,
    /// Cómo se la anuncia, si en esta eligieron otra cosa que en el resto.
    pub tell: Option<Telling>,
    /// Qué fila dice cuánto se oye cada pista. Sin fila, como en la mezcla.
    pub shade: Option<usize>,
    /// Cuántos cuadros después de empezar pasa a oírse así. Hasta ahí sigue como en la de antes.
    pub late: i64,
    /// Cuánto tarda en llegar. Sin nada, cambia de una.
    pub over: i64,
    /// Después viene lo mismo que en la grabación. Si no, la voz que traiga la canción anunciaría otra cosa.
    pub flows: bool,
    /// No es una parte: es lo que queda sonando después de la última. No hay nada que anunciar.
    pub tail: bool,
    /// En qué cuadro empieza en la canción como se grabó, para el código de tiempo. Nada si no está grabada.
    pub from: Option<i64>,
}

impl Section {
    /// Una parte común, que empieza justo en el compás.
    pub fn at(start: i64) -> Self {
        Self {
            start,
            early: 0,
            again: start,
            until: i64::MAX,
            hold: false,
            quiet: false,
            name: None,
            hint: None,
            tell: None,
            shade: None,
            late: 0,
            over: 0,
            flows: true,
            tail: false,
            from: None,
        }
    }
}

/// Lo que el motor necesita saber de una canción. Todo se mide en cuadros de audio.
#[derive(Debug, Clone, Default)]
pub struct Song {
    pub stems: usize,
    pub length: i64,
    /// En orden. Vacío si la canción no tiene un pulso marcado.
    pub beats: Vec<Beat>,
    /// En orden.
    pub sections: Vec<Section>,
}

/// En qué momento se hace un salto.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum When {
    Now,
    Beat,
    Bar,
    SectionEnd,
}

/// Separación entre golpes y golpes por compás, alrededor de un punto de la canción.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Pulse {
    pub interval: i64,
    pub per_bar: i64,
}

impl Pulse {
    /// Cuadros que pasaron desde el último golpe, si faltan `lead` para llegar a uno.
    pub fn gone(self, lead: i64) -> i64 {
        (-lead).rem_euclid(self.interval)
    }
}

impl Song {
    /// Ordena las marcas y saca las repetidas o de más. Una canción mal marcada puede sonar rara,
    /// pero no puede detener el motor.
    pub(crate) fn tidy(mut self) -> Self {
        let length = self.length.max(0);
        self.length = length;
        self.beats.retain(|beat| (0..=length).contains(&beat.frame));
        self.beats.sort_by_key(|beat| beat.frame);
        self.beats.dedup_by_key(|beat| beat.frame);
        self.sections.retain(|section| (0..length).contains(&section.start));
        self.sections.sort_by_key(|section| section.start);
        self.sections.dedup_by_key(|section| section.start);
        for index in 0..self.sections.len() {
            let range = self.section_range(index);
            let section = &mut self.sections[index];
            section.early = section.early.clamp(0, section.start);
            let range = range.unwrap_or(section.start..section.start);
            if !range.contains(&section.again) {
                section.again = section.start;
            }
            if section.until <= section.again {
                section.until = range.end;
            }
            section.until = section.until.min(range.end);
            section.late = section.late.clamp(0, range.end - range.start);
            section.over = section.over.clamp(0, range.end - range.start - section.late);
        }
        self
    }

    pub fn section_at(&self, position: i64) -> Option<usize> {
        self.sections.partition_point(|section| section.start <= position).checked_sub(1)
    }

    pub fn section_range(&self, section: usize) -> Option<Range<i64>> {
        let start = self.sections.get(section)?.start;
        let end = self.sections.get(section + 1).map_or(self.length, |next| next.start);
        (start < end).then_some(start..end)
    }

    /// Cuánto se adelanta lo que empieza en `start`. Por el medio de una parte, nada.
    pub(crate) fn early(&self, start: i64) -> i64 {
        let found = self.sections.binary_search_by_key(&start, |section| section.start);
        found.map_or(0, |section| self.sections[section].early)
    }

    /// Próximo momento para saltar, desde `earliest` en adelante. `None` es "cuanto antes".
    pub(crate) fn boundary(&self, position: i64, earliest: i64, when: When) -> Option<i64> {
        match when {
            When::Now => None,
            When::Beat => self.next_beat(earliest, |_| true),
            When::Bar => self.next_beat(earliest, |beat| beat.downbeat),
            When::SectionEnd => {
                let section = self.section_at(position).and_then(|at| self.section_range(at));
                match section {
                    Some(range) if range.end >= earliest => Some(range.end),
                    // La sección se termina ya y no hay tiempo: al compás que sigue.
                    _ => self.boundary(position, earliest, When::Bar),
                }
            }
        }
    }

    /// Dónde vuelve a empezar una parte que se repite. Si ya no hay tiempo, al compás que sigue.
    pub(crate) fn turn(&self, section: usize, earliest: i64) -> Option<i64> {
        let until = self.sections.get(section).map(|section| section.until);
        until
            .filter(|until| *until >= earliest)
            .or_else(|| self.next_beat(earliest, |beat| beat.downbeat))
    }

    fn next_beat(&self, earliest: i64, wanted: impl Fn(&Beat) -> bool) -> Option<i64> {
        let from = self.beats.partition_point(|beat| beat.frame < earliest);
        let found = self.beats[from..].iter().find(|beat| wanted(beat)).map(|beat| beat.frame);
        // Casi siempre queda música después del último golpe marcado: el pulso sigue igual.
        let frame = found.or_else(|| {
            let mut marked = self.beats.iter().rev().filter(|beat| wanted(beat));
            let (last, previous) = (marked.next()?.frame, marked.next()?.frame);
            let length = (last - previous).max(1);
            let steps = (earliest - last).max(0) as u64;
            Some(last + steps.div_ceil(length as u64) as i64 * length)
        })?;
        Some(frame.min(self.length)).filter(|frame| *frame >= earliest)
    }

    /// El próximo golpe del click, desde `from` en adelante.
    pub(crate) fn stroke_from(&self, from: i64, marking: Marking) -> Option<(i64, Stroke)> {
        let next = self.beats.partition_point(|beat| beat.frame < from);
        let mut marked = (next..self.beats.len()).filter(|at| self.is_marked(*at, marking.every));
        // Primero lo que falte del golpe que ya empezó.
        let started = next.checked_sub(1).filter(|at| self.is_marked(*at, marking.every));
        let between = started.and_then(|at| {
            let start = self.beats[at].frame;
            let mut middles = marking.middles(self.pulse_at(start)?.interval);
            middles.find(|middle| start + middle >= from).map(|middle| start + middle)
        });
        between.map(|frame| (frame, Stroke::Between)).or_else(|| {
            let beat = self.beats[marked.next()?];
            Some((beat.frame, if beat.downbeat { Stroke::First } else { Stroke::Beat }))
        })
    }

    /// Cuánto dura el compás de antes de `target`, si va al mismo pulso que lo que empieza ahí: encima de él se
    /// puede contar. Nada si no hay uno entero, o si el tempo o el compás cambian justo ahí.
    pub(crate) fn run_up(&self, target: i64) -> Option<i64> {
        let Pulse { interval, per_bar } = self.pulse_at(target)?;
        // Los tempos que no caen en cuadros enteros se corren uno o dos.
        let slack = interval / 100 + 2;
        let falls = |n: i64| {
            let place = target - n * interval;
            let near = self.beats.partition_point(|beat| beat.frame < place - slack);
            self.beats
                .get(near)
                .is_some_and(|beat| beat.frame <= place + slack && beat.downbeat == (n == per_bar))
        };
        (per_bar > 0 && (1..=per_bar).all(falls)).then_some(per_bar * interval)
    }

    /// El último golpe que empieza en `frame` o antes.
    pub(crate) fn beat_before(&self, frame: i64) -> Option<i64> {
        let after = self.beats.partition_point(|beat| beat.frame <= frame);
        after.checked_sub(1).map(|at| self.beats[at].frame)
    }

    /// El primero que empieza después de `frame`.
    pub(crate) fn beat_after(&self, frame: i64) -> Option<i64> {
        let after = self.beats.partition_point(|beat| beat.frame <= frame);
        self.beats.get(after).map(|beat| beat.frame)
    }

    /// Si a ese golpe le toca sonar cuando va uno de cada `every`, contando desde el primero del compás.
    fn is_marked(&self, at: usize, every: u32) -> bool {
        let place = || {
            let downbeat = |beat: &Beat| beat.downbeat;
            let before = self.beats[..=at].iter().rev().position(downbeat);
            // Lo que va antes del primer compás se cuenta para atrás desde ahí.
            before.or_else(|| self.beats[at..].iter().position(downbeat)).unwrap_or(at)
        };
        every <= 1 || place() % every as usize == 0
    }

    pub(crate) fn pulse_at(&self, position: i64) -> Option<Pulse> {
        let last = self.beats.len().checked_sub(2)?;
        let near = self.beats.partition_point(|beat| beat.frame < position).min(last);
        let interval = self.beats[near + 1].frame - self.beats[near].frame;
        let mut bars = self.beats[near..].iter().enumerate().filter(|(_, beat)| beat.downbeat);
        let per_bar = match (bars.next(), bars.next()) {
            (Some((first, _)), Some((second, _))) => (second - first) as i64,
            _ => 4,
        };
        (interval > 0).then_some(Pulse { interval, per_bar })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Compás de 4 a 100 cuadros por golpe, con secciones en 0, 800 y 1600.
    fn song() -> Song {
        Song {
            stems: 1,
            length: 2400,
            beats: (0..24).map(|n| Beat { frame: n * 100, downbeat: n % 4 == 0 }).collect(),
            sections: [0, 800, 1600].map(Section::at).into(),
        }
    }

    #[test]
    fn finds_the_section() {
        let song = song();
        assert_eq!(song.section_at(-1), None);
        assert_eq!(song.section_at(0), Some(0));
        assert_eq!(song.section_at(799), Some(0));
        assert_eq!(song.section_at(800), Some(1));
        assert_eq!(song.section_range(1), Some(800..1600));
        assert_eq!(song.section_range(2), Some(1600..2400));
        assert_eq!(song.section_range(3), None);
    }

    #[test]
    fn counts_over_the_bar_before_only_if_it_goes_the_same_way() {
        assert_eq!(song().run_up(800), Some(400));
        // Antes de la primera no hay nada, y por el medio de un compás no se entra contando.
        assert_eq!(song().run_up(0), None);
        assert_eq!(song().run_up(300), None);
        assert_eq!(song().run_up(900), None);
        // Un tempo que no cae en cuadros enteros.
        let mut uneven = song();
        uneven.beats[5].frame += 1;
        assert_eq!(uneven.run_up(800), Some(400));
        // Lo de antes iba más lento, o en tres.
        let mut slower = song();
        slower.beats.retain(|beat| beat.frame >= 800 || beat.frame % 200 == 0);
        assert_eq!(slower.run_up(800), None);
        let mut threes = song();
        for beat in &mut threes.beats[..8] {
            beat.downbeat = (800 - beat.frame) % 300 == 0;
        }
        assert_eq!(threes.run_up(800), None);
        assert_eq!(Song { length: 99, ..Song::default() }.run_up(50), None);
    }

    #[test]
    fn only_the_start_of_a_part_can_come_early() {
        let mut song = song();
        song.sections[1].early = 200;
        song.sections[2].early = -5;
        song.sections[0].early = 100;
        let song = song.tidy();
        assert_eq!([0, 800, 1600].map(|start| song.early(start)), [0, 200, 0]);
        assert_eq!([-1, 799, 801, 9999].map(|start| song.early(start)), [0; 4]);
    }

    #[test]
    fn a_part_only_repeats_from_inside_itself() {
        let mut song = song();
        song.sections[0].again = 400;
        song.sections[1].again = 799;
        song.sections[2].again = 2400;
        assert_eq!(
            song.tidy().sections.iter().map(|one| one.again).collect::<Vec<_>>(),
            [400, 800, 1600]
        );
    }

    /// Los golpes que suenan entre dos cuadros: `!` el primero del compás, `o` los demás, `.` los del medio.
    fn strokes(song: &Song, mut from: i64, to: i64, marking: Marking) -> Vec<(i64, char)> {
        let mut found = Vec::new();
        while let Some((frame, stroke)) = song.stroke_from(from, marking).filter(|(at, _)| *at < to)
        {
            let sign = match stroke {
                Stroke::First => '!',
                Stroke::Beat => 'o',
                Stroke::Between => '.',
            };
            found.push((frame, sign));
            from = frame + 1;
        }
        found
    }

    #[test]
    fn the_click_marks_every_beat_or_what_was_asked() {
        let song = song();
        let with = |every, split| Marking { every, split, ..Marking::default() };
        assert_eq!(
            strokes(&song, 400, 800, with(1, 1)),
            [(400, '!'), (500, 'o'), (600, 'o'), (700, 'o')]
        );
        assert_eq!(strokes(&song, 400, 800, with(2, 1)), [(400, '!'), (600, 'o')]);
        assert_eq!(strokes(&song, 401, 800, with(4, 1)), []);
        assert_eq!(
            strokes(&song, 400, 600, with(1, 3)),
            [(400, '!'), (433, '.'), (466, '.'), (500, 'o'), (533, '.'), (566, '.')]
        );
        // Entrando por el medio de un golpe, lo que falta de ese también suena.
        assert_eq!(strokes(&song, 440, 520, with(1, 4)), [(450, '.'), (475, '.'), (500, 'o')]);
        // El último golpe no tiene otro atrás con el que medirse.
        assert_eq!(strokes(&song, 2300, 9999, with(1, 2)), [(2300, 'o'), (2350, '.')]);
    }

    #[test]
    fn the_strong_beats_are_counted_from_the_bar() {
        let mut song = song();
        // Seis por ocho, con dos golpes sueltos antes del primer compás.
        let beat = |n: i64| Beat { frame: n * 50, downbeat: n % 6 == 2 };
        song.beats = (0..20).map(beat).collect();
        let marking = Marking { every: 3, ..Marking::default() };
        assert_eq!(
            strokes(&song, 0, 700, marking),
            [(100, '!'), (250, 'o'), (400, '!'), (550, 'o')]
        );
        // Sin compases marcados se cuenta desde el principio.
        song.beats.iter_mut().for_each(|beat| beat.downbeat = false);
        assert_eq!(strokes(&song, 0, 400, marking), [(0, 'o'), (150, 'o'), (300, 'o')]);
        song.beats.clear();
        assert_eq!(strokes(&song, 0, 400, marking), []);
    }

    #[test]
    fn boundaries_are_never_early() {
        let song = song();
        assert_eq!(song.boundary(110, 120, When::Now), None);
        assert_eq!(song.boundary(110, 120, When::Beat), Some(200));
        assert_eq!(song.boundary(110, 200, When::Beat), Some(200));
        assert_eq!(song.boundary(110, 120, When::Bar), Some(400));
        assert_eq!(song.boundary(110, 120, When::SectionEnd), Some(800));
        // Falta menos de lo que dura el fundido: se va al compás siguiente.
        assert_eq!(song.boundary(795, 805, When::SectionEnd), Some(1200));
        assert_eq!(song.boundary(2000, 2010, When::SectionEnd), Some(2400));
    }

    #[test]
    fn the_pulse_goes_on_after_the_last_beat() {
        let mut song = song();
        // En el último compás se espera a que termine: no se corta por la mitad.
        assert_eq!(song.boundary(2210, 2220, When::Bar), Some(2400));
        // La canción dura más que los golpes marcados, que llegan hasta 2300.
        song.length = 3500;
        assert_eq!(song.boundary(2210, 2220, When::Bar), Some(2400));
        assert_eq!(song.boundary(2810, 2820, When::Bar), Some(3200));
        assert_eq!(song.boundary(2810, 2820, When::Beat), Some(2900));
        assert_eq!(song.boundary(2800, 2800, When::Bar), Some(2800));
        // El último compás no entra completo: hasta el final.
        assert_eq!(song.boundary(3210, 3220, When::Bar), Some(3500));
        assert_eq!(song.boundary(3495, 3505, When::Bar), None);
    }

    #[test]
    fn works_without_a_pulse() {
        let song = Song { beats: Vec::new(), ..song() };
        assert_eq!(song.boundary(110, 120, When::Bar), None);
        assert_eq!(song.boundary(110, 120, When::SectionEnd), Some(800));
        assert_eq!(song.pulse_at(0), None);
    }

    #[test]
    fn measures_the_pulse_where_it_is() {
        let mut song = song();
        // Desde el compás 4 pasa a tres tiempos y más lento.
        song.beats.truncate(16);
        song.beats.extend((0..12).map(|n| Beat { frame: 1600 + n * 150, downbeat: n % 3 == 0 }));
        assert_eq!(song.pulse_at(0), Some(Pulse { interval: 100, per_bar: 4 }));
        assert_eq!(song.pulse_at(1600), Some(Pulse { interval: 150, per_bar: 3 }));
        assert_eq!(song.pulse_at(9999).map(|pulse| pulse.interval), Some(150));
    }
}
