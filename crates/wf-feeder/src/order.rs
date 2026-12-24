//! El orden en que se toca lo grabado.
//!
//! Si alguien arma "Intro, Coro, Coro, Puente", los archivos no cambian: el lector va de una parte a
//! otra adentro de ellos. Para el motor es una canción como cualquiera, con esas partes una atrás de
//! la otra, y todo lo demás (saltar, repetir, contar) anda igual.

use std::ops::Range;

/// Un punto donde se pegan dos partes que en los archivos no están seguidas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cut {
    /// Cuadro de la canción armada.
    pub at: i64,
    /// Cuadro de los archivos desde el que sigue.
    pub from: i64,
}

impl Cut {
    /// Lo que hay que sumarle a un cuadro de la canción para encontrarlo en los archivos.
    pub(crate) fn shift(self) -> i64 {
        self.from - self.at
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Order {
    pub(crate) cuts: Vec<Cut>,
    /// Donde lo que venía sonando se va apagando, para seguir con otra cosa.
    fades: Vec<Range<i64>>,
    ending: Range<i64>,
}

/// Lo que suena en un tramo de la canción armada.
pub(crate) enum Piece {
    /// Todavía no empezó.
    Silence,
    /// Lo que hay en los archivos, corrido tantos cuadros.
    Recorded(i64),
    /// El cruce que termina en ese corte.
    Seam(usize),
}

impl Default for Order {
    /// Como se grabó.
    fn default() -> Self {
        Self::new(Vec::new(), Vec::new(), i64::MAX..i64::MAX)
    }
}

impl Order {
    /// En cada tramo de `fades` la canción se va apagando. En `ending` también, y después queda en
    /// silencio. Los cortes imposibles se descartan: una canción mal armada puede sonar rara, pero no
    /// puede dejar de sonar. Un `from` antes de cero no es un error: antes de que empiecen los archivos hay
    /// silencio, y con eso se arma una parte donde la banda no toca.
    pub fn new(mut cuts: Vec<Cut>, fades: Vec<Range<i64>>, ending: Range<i64>) -> Self {
        cuts.retain(|cut| cut.at >= 0);
        cuts.sort_by_key(|cut| cut.at);
        cuts.dedup_by_key(|cut| cut.at);
        if cuts.first().is_none_or(|first| first.at > 0) {
            cuts.insert(0, Cut { at: 0, from: 0 });
        }
        Self { cuts, fades, ending }
    }

    /// Qué suena en `at`, y hasta qué cuadro.
    pub(crate) fn piece(&self, at: i64, fade: i64) -> (Piece, i64) {
        let next = self.cuts.partition_point(|cut| cut.at <= at);
        let now = match next.checked_sub(1) {
            Some(current) => Piece::Recorded(self.cuts[current].shift()),
            None => Piece::Silence,
        };
        match self.cuts.get(next) {
            None => (now, i64::MAX),
            Some(cut) => match self.seam_start(next, fade) {
                start if at < start => (now, start),
                _ => (Piece::Seam(next), cut.at),
            },
        }
    }

    /// El cruce termina justo en el corte: así el primer golpe de la parte nueva suena entero.
    pub(crate) fn seam_start(&self, cut: usize, fade: i64) -> i64 {
        let earliest = cut.checked_sub(1).map_or(i64::MIN, |before| self.cuts[before].at);
        (self.cuts[cut].at - fade).max(earliest)
    }

    /// Baja el volumen de `out`, que empieza en `from`, donde se está apagando.
    pub(crate) fn fade_out(&self, from: i64, out: &mut [f32]) {
        let frames = out.len() as i64 / 2;
        let place = |at: i64| at.saturating_sub(from).clamp(0, frames) as usize;
        let fades = self.fades.iter().map(|fade| (fade, place(fade.end)));
        for (Range { start, end }, until) in fades.chain([(&self.ending, frames as usize)]) {
            let length = end.saturating_sub(*start).max(1) as f32;
            let frames = out.chunks_exact_mut(2).enumerate().take(until);
            for (n, frame) in frames.skip(place(*start)) {
                let left = end.saturating_sub(from + n as i64).max(0) as f32 / length;
                // Se va rápido y termina suave, como un acorde que se deja sonar.
                let gain = left.min(1.0).powi(3);
                frame[0] *= gain;
                frame[1] *= gain;
            }
        }
    }
}
