const LENGTH_SECONDS: f32 = 0.05;

/// El sonido del metrónomo: uno agudo para el primer golpe del compás y otro para el resto.
pub(crate) struct Click {
    accent: Box<[f32]>,
    normal: Box<[f32]>,
    accented: bool,
    /// Próxima muestra a tocar. Al final del sonido queda en silencio.
    at: usize,
}

impl Click {
    pub fn new(sample_rate: u32) -> Self {
        let accent = render(sample_rate, 1760.0);
        let at = accent.len();
        Self { accent, normal: render(sample_rate, 1174.7), accented: false, at }
    }

    pub fn trigger(&mut self, accented: bool) {
        self.accented = accented;
        self.at = 0;
    }

    pub fn silence(&mut self) {
        self.at = self.accent.len();
    }

    /// Llena `out` (estéreo entrelazado) con lo que sigue.
    pub fn read(&mut self, out: &mut [f32]) {
        let sound = if self.accented { &self.accent } else { &self.normal };
        let mut rest = sound[self.at..].iter();
        for frame in out.chunks_exact_mut(2) {
            frame.fill(rest.next().copied().unwrap_or(0.0));
        }
        self.at = (self.at + out.len() / 2).min(sound.len());
    }
}

/// Un golpe corto y seco que se distingue por encima de la banda.
fn render(sample_rate: u32, frequency: f32) -> Box<[f32]> {
    let rate = sample_rate as f32;
    (0..(rate * LENGTH_SECONDS) as usize)
        .map(|n| {
            let t = n as f32 / rate;
            let tone = |multiple: f32| (t * frequency * multiple * std::f32::consts::TAU).sin();
            let attack = (t / 0.0005).min(1.0);
            let body = tone(1.0) * (-t * 90.0).exp() + 0.35 * tone(2.76) * (-t * 260.0).exp();
            // Termina exactamente en cero, sin un escalón al final.
            let tail = 1.0 - t / LENGTH_SECONDS;
            0.7 * attack * body * tail
        })
        .collect()
}
