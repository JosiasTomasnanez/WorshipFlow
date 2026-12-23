/// Lo más alto que puede salir: un decibel menos que el máximo digital. Entre muestra y muestra la
/// onda sube un poco más, y sin ese margen los conversores baratos distorsionan.
const CEILING: f32 = 0.891;
const LOOKAHEAD_SECONDS: f32 = 0.0015;
const RELEASE_SECONDS: f32 = 0.12;
/// Ninguna suma de pistas llega acá. Un archivo dañado sí, y con números tan grandes la cuenta pierde
/// precisión y dejaría pasar un golpe.
const ABSURD: f32 = 64.0;

/// Evita que la suma de muchas pistas sature.
///
/// Mira un instante hacia adelante y baja el volumen antes de que llegue el pico, sin deformarlo.
/// Mientras nada se pasa, la señal sale intacta. Hay uno por canal: con el click de un lado y la
/// música del otro, un golpe del click no puede hacer bajar la música.
pub(crate) struct Limiter {
    /// Audio que espera su turno.
    delay: Box<[f32]>,
    /// Ganancias recientes, para promediarlas y que el volumen no cambie de golpe.
    recent: Box<[f32]>,
    sum: f64,
    at: usize,
    /// Candidatos a ganancia mínima de la ventana, de menor a mayor: valor y momento.
    lowest: Box<[(f32, u32)]>,
    first: usize,
    count: usize,
    now: u32,
    gain: f32,
    release: f32,
}

impl Limiter {
    pub fn new(sample_rate: u32) -> Self {
        let window = ((sample_rate as f32 * LOOKAHEAD_SECONDS) as usize).max(1);
        Self {
            delay: vec![0.0; window].into(),
            recent: vec![1.0; window].into(),
            sum: window as f64,
            at: 0,
            lowest: vec![(0.0, 0); window + 1].into(),
            first: 0,
            count: 0,
            now: 0,
            gain: 1.0,
            release: 1.0 - (-1.0 / (sample_rate as f32 * RELEASE_SECONDS)).exp(),
        }
    }

    /// Cuadros de demora que agrega.
    pub fn latency(&self) -> usize {
        self.delay.len() - 1
    }

    pub fn process(&mut self, channel: &mut [f32]) {
        let window = self.delay.len();
        for sample in channel {
            // Un número inválido dejaría el canal mudo para siempre.
            let input = if sample.is_finite() { sample.clamp(-ABSURD, ABSURD) } else { 0.0 };
            let needed = self.hold((CEILING / input.abs()).min(1.0));
            // Baja en el acto y se recupera de a poco.
            self.gain = needed.min(self.gain + (needed - self.gain) * self.release);

            self.sum += f64::from(self.gain) - f64::from(self.recent[self.at]);
            self.recent[self.at] = self.gain;
            self.delay[self.at] = input;
            self.at = if self.at + 1 == window { 0 } else { self.at + 1 };
            *sample = self.delay[self.at] * (self.sum / window as f64) as f32;
        }
    }

    /// La menor ganancia pedida en la última ventana.
    fn hold(&mut self, needed: f32) -> f32 {
        let size = self.lowest.len();
        while self.count > 0 && self.lowest[(self.first + self.count - 1) % size].0 >= needed {
            self.count -= 1;
        }
        self.lowest[(self.first + self.count) % size] = (needed, self.now);
        self.count += 1;
        if self.now.wrapping_sub(self.lowest[self.first].1) >= self.delay.len() as u32 {
            self.first = (self.first + 1) % size;
            self.count -= 1;
        }
        self.now = self.now.wrapping_add(1);
        self.lowest[self.first].0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(count: usize, scale: f32) -> Vec<f32> {
        let mut state = 7_u32;
        (0..count)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                (state as f32 / u32::MAX as f32 * 2.0 - 1.0) * scale
            })
            .collect()
    }

    #[test]
    fn quiet_audio_comes_out_untouched() {
        let mut limiter = Limiter::new(44_100);
        let input = noise(10_000, CEILING - 0.001);
        let mut output = input.clone();
        output.chunks_mut(128).for_each(|block| limiter.process(block));
        let delay = limiter.latency();
        assert_eq!(output[delay..], input[..input.len() - delay]);
    }

    #[test]
    fn nothing_goes_over_the_ceiling() {
        for scale in [1.0, 1.5, 4.0, 100.0, 1e30] {
            let mut limiter = Limiter::new(48_000);
            let mut audio = noise(50_000, scale);
            // Picos sueltos, que son los más difíciles de atajar.
            audio.iter_mut().step_by(977).for_each(|sample| *sample = -20.0);
            audio.chunks_mut(128).for_each(|block| limiter.process(block));
            let peak = audio.iter().fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
            assert!(peak <= CEILING * 1.000_01, "pico de {peak} con {scale}");
        }
    }

    #[test]
    fn the_volume_recovers_after_a_peak() {
        let mut limiter = Limiter::new(44_100);
        let mut audio = vec![0.5; 44_100];
        audio[100] = 3.0;
        limiter.process(&mut audio);
        let steps = audio[limiter.latency()..].windows(2).map(|pair| (pair[1] - pair[0]).abs());
        assert!(audio[200] < 0.4);
        assert!((audio[44_000] - 0.5).abs() < 0.001);
        // Salvo el pico, el volumen cambia sin escalones.
        assert_eq!(steps.filter(|step| *step > 0.02).count(), 2);
    }

    #[test]
    fn invalid_numbers_do_not_silence_the_channel() {
        let mut limiter = Limiter::new(44_100);
        let mut audio = vec![0.25; 2000];
        audio[10] = f32::NAN;
        audio[11] = f32::INFINITY;
        limiter.process(&mut audio);
        assert!(audio.iter().all(|sample| sample.is_finite()));
        assert!((audio[1999] - 0.25).abs() < 1e-3);
    }
}
