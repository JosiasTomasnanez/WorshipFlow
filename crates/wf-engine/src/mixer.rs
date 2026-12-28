/// A qué canal de salida va cada lado de una pista. Los canales se cuentan desde cero.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Route {
    pub left: u8,
    pub right: u8,
}

impl Route {
    pub const STEREO: Self = Self { left: 0, right: 1 };
    pub const LEFT: Self = Self::mono(0);
    pub const RIGHT: Self = Self::mono(1);

    /// Junta los dos lados en un solo canal.
    pub const fn mono(channel: u8) -> Self {
        Self { left: channel, right: channel }
    }

    /// Cuánto de cada lado llega a un canal de salida.
    fn share(self, output: usize) -> [f32; 2] {
        // Al sumar los dos lados se baja a la mitad: así nunca satura.
        let level = if self.left == self.right { 0.5 } else { 1.0 };
        [self.left, self.right].map(|to| if usize::from(to) == output { level } else { 0.0 })
    }
}

/// Qué hace una pista además de sonar.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Role {
    /// Es de la banda: se baja con ella.
    #[default]
    Band,
    /// Orienta a los músicos: sigue sonando con la banda baja.
    Guide,
    /// También, y es la voz que anuncia las partes en el orden en que se grabaron.
    Cues,
}

impl Role {
    pub const ALL: [Self; 3] = [Self::Band, Self::Guide, Self::Cues];
}

/// Un canal de la mezcla. Los cambios de volumen y de salida son graduales, para que mover una
/// perilla no haga ruido.
pub(crate) struct Strip {
    gains: Box<[Gain]>,
    ramp_left: usize,
    /// El primero de los dos canales por los que sale. Con una consola de muchos, no siempre es el cero.
    pair: usize,
}

#[derive(Clone, Copy, Default)]
struct Gain {
    now: [f32; 2],
    target: [f32; 2],
    step: [f32; 2],
    /// Lo que está saliendo por ese canal, para el medidor.
    level: f32,
}

impl Strip {
    pub fn new(outputs: usize) -> Self {
        let mut strip =
            Self { gains: vec![Gain::default(); outputs].into(), ramp_left: 0, pair: 0 };
        strip.set(1.0, Route::STEREO, 0);
        strip
    }

    pub fn set(&mut self, gain: f32, route: Route, ramp: usize) {
        // Un volumen inválido dejaría la pista muda para siempre.
        let gain = if gain.is_finite() { gain } else { 0.0 };
        self.pair = usize::from(route.left & !1);
        for (output, slot) in self.gains.iter_mut().enumerate() {
            slot.target = route.share(output).map(|share| share * gain);
            if ramp == 0 {
                slot.now = slot.target;
            } else {
                for side in 0..2 {
                    slot.step[side] = (slot.target[side] - slot.now[side]) / ramp as f32;
                }
            }
        }
        self.ramp_left = ramp;
    }

    /// Suma `input` (estéreo entrelazado) a cada canal de `out`, desde el cuadro `at`.
    pub fn mix(&mut self, input: &[f32], out: &mut [f32], stride: usize, at: usize) {
        let frames = input.len() / 2;
        let ramp = self.ramp_left.min(frames);
        for (channel, slot) in out.chunks_exact_mut(stride).zip(self.gains.iter_mut()) {
            let channel = &mut channel[at..at + frames];
            let (moving, steady) = channel.split_at_mut(ramp);
            for (out, frame) in moving.iter_mut().zip(input.chunks_exact(2)) {
                slot.now[0] += slot.step[0];
                slot.now[1] += slot.step[1];
                *out += frame[0] * slot.now[0] + frame[1] * slot.now[1];
            }
            if ramp == self.ramp_left {
                slot.now = slot.target;
            }
            let [left, right] = slot.now;
            if left != 0.0 || right != 0.0 {
                for (out, frame) in steady.iter_mut().zip(input[ramp * 2..].chunks_exact(2)) {
                    *out += frame[0] * left + frame[1] * right;
                }
            }
        }
        self.ramp_left -= ramp;
        self.measure(input);
    }

    fn measure(&mut self, input: &[f32]) {
        let [left, right] = input.chunks_exact(2).fold([0.0_f32; 2], |[left, right], frame| {
            [left.max(frame[0].abs()), right.max(frame[1].abs())]
        });
        for slot in &mut self.gains {
            let peak = left * slot.now[0] + right * slot.now[1];
            slot.level = decay(slot.level, input.len() / 2).max(peak);
        }
    }

    /// Nivel para el medidor de cada lado, cero o uno: sube de golpe y baja de a poco.
    pub fn level(&self, side: usize) -> f32 {
        self.gains.get(self.pair + side).map_or(0.0, |slot| slot.level)
    }
}

/// Cae a la mitad cada 0,1 segundos, más o menos.
pub(crate) fn decay(level: f32, frames: usize) -> f32 {
    let level = level * (1.0 - frames as f32 / 6400.0).max(0.0);
    // Los números casi nulos hacen trabajar de más al procesador.
    if level < 1e-5 {
        0.0
    } else {
        level
    }
}

/// Un volumen que va de a poco hacia otro.
pub(crate) struct Ramp {
    now: f32,
    target: f32,
    step: f32,
    left: usize,
}

impl Ramp {
    pub fn at(value: f32) -> Self {
        Self { now: value, target: value, step: 0.0, left: 0 }
    }

    pub fn go(&mut self, target: f32, frames: usize) {
        let target = if target.is_finite() { target } else { 0.0 };
        self.target = target;
        self.left = frames.max(1);
        self.step = (target - self.now) / self.left as f32;
    }

    /// Cuadros que faltan para llegar.
    pub fn left(&self) -> usize {
        self.left
    }

    /// Hacia dónde va, aunque todavía no haya llegado.
    pub fn target(&self) -> f32 {
        self.target
    }

    /// Escribe en `gains` el volumen de cada cuadro. Devuelve si hay algo que aplicar: lo normal es
    /// que valga uno todo el tiempo.
    pub fn fill(&mut self, gains: &mut [f32]) -> bool {
        if self.left == 0 && self.now == 1.0 {
            return false;
        }
        for gain in gains {
            if self.left > 0 {
                self.left -= 1;
                // Se cuenta desde el final. Sumando de a pasos se junta error, y en un fundido largo
                // el último daba un saltito.
                self.now = self.target - self.step * self.left as f32;
            }
            *gain = self.now;
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mix_once(strip: &mut Strip, input: &[f32], outputs: usize) -> Vec<Vec<f32>> {
        let frames = input.len() / 2;
        let mut out = vec![0.0; frames * outputs];
        strip.mix(input, &mut out, frames, 0);
        out.chunks(frames).map(<[f32]>::to_vec).collect()
    }

    #[test]
    fn each_route_goes_where_it_says() {
        let input = [0.4, 0.2];
        for (route, expected) in [
            (Route::STEREO, [0.4, 0.2, 0.0, 0.0]),
            (Route::LEFT, [0.3, 0.0, 0.0, 0.0]),
            (Route::RIGHT, [0.0, 0.3, 0.0, 0.0]),
            (Route { left: 2, right: 3 }, [0.0, 0.0, 0.4, 0.2]),
            (Route::mono(3), [0.0, 0.0, 0.0, 0.3]),
            // Una salida que este equipo no tiene: silencio, no un error.
            (Route::mono(9), [0.0; 4]),
        ] {
            let mut strip = Strip::new(4);
            strip.set(1.0, route, 0);
            let out = mix_once(&mut strip, &input, 4);
            for (channel, value) in expected.into_iter().enumerate() {
                assert!((out[channel][0] - value).abs() < 1e-7, "{route:?} canal {channel}");
            }
        }
    }

    #[test]
    fn moving_a_fader_never_jumps() {
        let mut strip = Strip::new(2);
        let input = [1.0; 200];
        strip.set(0.0, Route::STEREO, 441);
        let mut last = 1.0;
        for block in 0..8 {
            if block == 2 {
                // Se arrepiente en el medio, y además cambia de salida.
                strip.set(0.8, Route::LEFT, 441);
            }
            for value in &mix_once(&mut strip, &input, 2)[0] {
                assert!((value - last).abs() < 0.004, "salto de {last} a {value}");
                last = *value;
            }
        }
        assert_eq!(last, 0.8);
        assert_eq!(mix_once(&mut strip, &input, 2)[1], [0.0; 100]);
    }

    #[test]
    fn the_meter_rises_at_once_and_falls_slowly() {
        let mut strip = Strip::new(2);
        mix_once(&mut strip, &[0.5; 256], 2);
        assert_eq!(strip.level(0), 0.5);
        mix_once(&mut strip, &[0.0; 256], 2);
        assert!(strip.level(0) > 0.4);
        for _ in 0..1000 {
            mix_once(&mut strip, &[0.0; 256], 2);
        }
        assert_eq!(strip.level(0), 0.0);
    }

    #[test]
    fn the_meter_tells_each_side_apart() {
        for (route, expected) in
            [(Route::STEREO, [0.4, 0.2]), (Route::LEFT, [0.3, 0.0]), (Route::RIGHT, [0.0, 0.3])]
        {
            let mut strip = Strip::new(2);
            strip.set(1.0, route, 0);
            mix_once(&mut strip, &[0.4, -0.2], 2);
            for (side, level) in expected.into_iter().enumerate() {
                assert!((strip.level(side) - level).abs() < 1e-7, "{route:?} lado {side}");
            }
        }
        // Por otros dos canales de la consola, los lados son los de esos dos.
        for (route, expected) in [
            (Route { left: 4, right: 5 }, [0.4, 0.2]),
            (Route::mono(6), [0.3, 0.0]),
            (Route::mono(7), [0.0, 0.3]),
        ] {
            let mut strip = Strip::new(8);
            strip.set(1.0, route, 0);
            mix_once(&mut strip, &[0.4, -0.2], 8);
            for (side, level) in expected.into_iter().enumerate() {
                assert!((strip.level(side) - level).abs() < 1e-7, "{route:?} lado {side}");
            }
        }
        // Una salida que no hay no mide nada.
        assert_eq!(Strip::new(1).level(1), 0.0);
    }
}
