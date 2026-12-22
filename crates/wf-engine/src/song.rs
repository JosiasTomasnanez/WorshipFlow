use std::ops::Range;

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
}

impl Section {
    /// Una parte que empieza justo en el compás.
    pub fn at(start: i64) -> Self {
        Self { start, early: 0 }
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
        for section in &mut self.sections {
            section.early = section.early.clamp(0, section.start);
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
