use wf_encode::{FlacWriter, Sink};
use wf_engine::Limiter;

use crate::Refused;

const BITS: u32 = 16;

/// Guarda la pista ya cambiada.
///
/// Al rehacer una con notas algún pico queda más alto que en la grabación, a veces hasta el doble. Para
/// eso está `room`: si en el archivo no entraran habría que aplastarlos, y una canción grabada fuerte
/// sonaría más baja. Lo que ni así entra se baja un instante, y lo demás sale tal cual.
pub(crate) struct Output<'a> {
    writer: FlacWriter<&'a mut dyn Sink>,
    limiters: Vec<Limiter>,
    /// Lo primero que sale de un limitador es su demora: no va.
    late: usize,
    frames: u64,
    left: u64,
    mixed: Vec<f32>,
    progress: &'a mut dyn FnMut(f32),
}

impl<'a> Output<'a> {
    pub fn new(
        sink: &'a mut dyn Sink,
        rate: u32,
        channels: usize,
        frames: u64,
        room: u8,
        progress: &'a mut dyn FnMut(f32),
    ) -> Result<Self, Refused> {
        let writer = FlacWriter::new(sink, rate, channels, BITS, frames)
            .map_err(Refused::Write)?
            .with_room(room);
        let limiters: Vec<_> = (0..channels).map(|_| Limiter::new(rate, f32::from(room))).collect();
        let late = limiters[0].latency();
        Ok(Self { writer, limiters, late, frames, left: frames, mixed: Vec::new(), progress })
    }

    /// Lo que sigue, un canal por lista.
    pub fn put(&mut self, lanes: &mut [Vec<f32>]) -> Result<(), Refused> {
        for (lane, limiter) in lanes.iter_mut().zip(&mut self.limiters) {
            limiter.process(lane);
        }
        let skip = self.late.min(lanes[0].len());
        self.late -= skip;
        let count = (lanes[0].len() - skip).min(self.left.try_into().unwrap_or(usize::MAX));
        self.left -= count as u64;
        self.mixed.clear();
        for frame in skip..skip + count {
            self.mixed.extend(lanes.iter().map(|lane| lane[frame]));
        }
        self.writer.write(&self.mixed).map_err(Refused::Write)?;
        (self.progress)(1.0 - self.left as f32 / self.frames as f32);
        Ok(())
    }

    pub fn finish(mut self) -> Result<(), Refused> {
        // Lo que se quedó esperando en los limitadores.
        let mut rest = vec![vec![0.0; self.late + self.left as usize]; self.limiters.len()];
        self.put(&mut rest)?;
        self.writer.finish().map_err(Refused::Write)?;
        Ok(())
    }
}
