use std::sync::Arc;

use wf_decode::{DecodeError, Source, StemReader};

/// Cuadros que se leen por vez.
const CHUNK: usize = 8192;
/// Lo que queda a mano detrás de donde se va, en cuadros. Al cortar entre golpes se vuelve un poquito
/// atrás, y volver a buscarlo en el archivo sería lento.
const BEHIND: u64 = 8192;

/// Una pista mientras se la lee de principio a fin, con lo que está alrededor siempre a mano.
pub(crate) struct Input {
    reader: StemReader,
    pub rate: u32,
    pub frames: u64,
    /// Un canal por lista. Empiezan en el cuadro `first`.
    pub lanes: Vec<Vec<f32>>,
    pub first: u64,
    chunk: Vec<f32>,
}

impl Input {
    pub fn open(source: Arc<dyn Source>) -> Result<Self, DecodeError> {
        let reader = StemReader::open(source)?;
        let info = reader.info();
        // La que se guardó con un solo canal se procesa así: tarda la mitad.
        let channels = info.channels.clamp(1, 2) as usize;
        Ok(Self {
            reader,
            rate: info.sample_rate,
            frames: info.frames.ok_or(DecodeError::Unsupported)?,
            lanes: vec![Vec::new(); channels],
            first: 0,
            chunk: vec![0.0; CHUNK * 2],
        })
    }

    /// Deja a mano desde `from` hasta `until`. Después del final hay silencio.
    pub fn need(&mut self, from: u64, until: u64) -> Result<(), DecodeError> {
        let end = self.first + self.lanes[0].len() as u64;
        if from < self.first || from > end {
            self.lanes.iter_mut().for_each(Vec::clear);
            self.first = from;
            self.reader.seek(from)?;
        } else {
            let used = from.saturating_sub(BEHIND).saturating_sub(self.first) as usize;
            self.lanes.iter_mut().for_each(|lane| drop(lane.drain(..used)));
            self.first += used as u64;
        }
        while self.first + (self.lanes[0].len() as u64) < until {
            let got = self.reader.read(&mut self.chunk)?;
            for (side, lane) in self.lanes.iter_mut().enumerate() {
                lane.extend(self.chunk[..got * 2].iter().skip(side).step_by(2));
                if got == 0 {
                    lane.resize((until - self.first) as usize, 0.0);
                }
            }
        }
        Ok(())
    }

    /// En qué lugar de las listas está un cuadro.
    pub fn at(&self, frame: u64) -> usize {
        (frame - self.first) as usize
    }
}
