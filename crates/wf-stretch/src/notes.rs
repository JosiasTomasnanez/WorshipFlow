//! Lo que tiene notas, en otro tono y a otra velocidad.
//!
//! Primero se le cambia la duración sin tocar las notas, y después se la pasa más rápido o más lento, como
//! un disco: así las notas quedan afinadas justo. La librería también sabe cambiar el tono sola, pero deja
//! algunas hasta 12 centésimos de semitono arriba, y con los demás instrumentos se nota.

use audio_stretch::{AudioInput, AudioStretch};

use crate::input::Input;
use crate::output::Output;
use crate::resample::{Resampler, FINE};
use crate::{Manner, Refused};

/// De a cuánto se mira el sonido, en segundos, y cada cuánto. Con menos se emborronan los graves; con
/// más, los ataques.
const BLOCK: f64 = 0.12;
const STEP: f64 = 0.03;
/// Cuadros que se hacen por vez.
const PIECE: u64 = 8192;
/// Lo que se puede errar en la afinación: 0,17 centésimos de semitono.
const CLOSE: f64 = 1e-4;

/// Lo que hay a mano, a partir de un lugar.
struct Ahead<'a>(&'a [Vec<f32>], usize);

impl AudioInput<f32> for Ahead<'_> {
    fn channels(&self) -> usize {
        self.0.len()
    }

    fn sample(&self, channel: usize, index: usize) -> f32 {
        self.0[channel][self.1 + index]
    }
}

pub(crate) fn stretch(
    input: &mut Input,
    Manner { semitones, speed }: Manner,
    voices: bool,
    frames: u64,
    output: &mut Output<'_>,
) -> Result<(), Refused> {
    let (up, down) = fraction(f64::from(semitones / 12.0).exp2());
    let mut discs: Vec<Resampler> = if up == down {
        Vec::new()
    } else {
        input.lanes.iter().map(|_| Resampler::new(up, down, 1, FINE)).collect()
    };
    // Lo que tiene que durar antes de pasarla como un disco.
    let frames = (frames * u64::from(up)).div_ceil(u64::from(down));
    let speed = speed * f64::from(down) / f64::from(up);

    let rate = f64::from(input.rate);
    // Siempre con la misma semilla: la misma pista tiene que salir igual todas las veces.
    let mut stretch = AudioStretch::<f32>::with_seed(1);
    let (block, step) = ((BLOCK * rate) as usize, (STEP * rate) as usize);
    stretch.configure(input.lanes.len(), block, step, false);
    if voices && up != down {
        // El disco va a correr también el timbre: se lo corre antes para el otro lado.
        stretch.set_formant_semitones(-semitones, false);
    }
    // Necesita ver un poco más adelante de lo que está haciendo.
    let ahead = stretch.output_seek_length(speed as f32) as u64;
    input.need(0, ahead)?;
    stretch.output_seek(&Ahead(&input.lanes, 0), ahead as usize);

    // Se cuenta siempre desde el principio: sumando pedazos, el redondeo correría la canción.
    let reached = |made: u64| ahead + (made as f64 * speed).round() as u64;
    let body = frames.saturating_sub((ahead as f64 / speed) as u64);
    let mut lanes = vec![Vec::new(); input.lanes.len()];
    let mut made = 0;
    while made < body {
        let count = PIECE.min(body - made);
        let (from, until) = (reached(made), reached(made + count));
        input.need(from, until)?;
        lanes.iter_mut().for_each(|lane: &mut Vec<f32>| lane.resize(count as usize, 0.0));
        let ahead = Ahead(&input.lanes, input.at(from));
        stretch.process(&ahead, (until - from) as usize, &mut lanes, count as usize);
        turn(&mut discs, &mut lanes, false);
        output.put(&mut lanes)?;
        made += count;
    }
    let rest = (frames - made) as usize;
    lanes.iter_mut().for_each(|lane| lane.resize(rest, 0.0));
    stretch.flush_with_rate(&mut lanes, rest, speed as f32);
    turn(&mut discs, &mut lanes, true);
    output.put(&mut lanes)
}

/// Pasa un pedazo como un disco más rápido o más lento.
fn turn(discs: &mut [Resampler], lanes: &mut [Vec<f32>], last: bool) {
    for (disc, lane) in discs.iter_mut().zip(lanes) {
        let heard = std::mem::take(lane);
        disc.push(&heard, lane);
        if last {
            disc.finish(lane);
        }
    }
}

/// La fracción de números más chicos que da casi `ratio`.
fn fraction(ratio: f64) -> (u32, u32) {
    (1..)
        .map(|down| ((ratio * f64::from(down)).round() as u32, down))
        .find(|(up, down)| (f64::from(*up) / f64::from(*down) / ratio - 1.0).abs() < CLOSE)
        .unwrap_or((1, 1))
}
