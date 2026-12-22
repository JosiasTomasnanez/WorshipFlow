use crate::click::Click;
use crate::limiter::Limiter;
use crate::mixer::{decay, Ramp, Route, Strip};
use crate::song::{Pulse, Song, When};

pub const DECKS: usize = 2;
/// Cuadros que tiene que tener listos un plato para empezar a sonar.
pub const READY_FRAMES: u64 = 4096;
const MAX_BLOCK: usize = 128;

/// Lo que el motor recibe del hilo que lee los archivos.
pub trait Feed {
    /// Pide preparar un plato desde el cuadro `origin` de la canción. Puede ser negativo: antes
    /// del comienzo hay silencio. Descarta lo que ese plato tuviera y pone en cero lo consumido.
    fn request(&mut self, deck: usize, generation: u32, origin: i64);

    /// Cuadros listos desde el origen. Cero si ese pedido todavía no se atendió.
    fn filled(&self, deck: usize, generation: u32) -> u64;

    /// Copia lo que sigue desde `from`, contado desde el origen. Van todos los cuadros de una
    /// pista, en estéreo entrelazado, después todos los de la siguiente, y así.
    fn read(&mut self, deck: usize, from: u64, out: &mut [f32]);

    /// Avisa hasta dónde se usó, para que ese lugar se vuelva a llenar.
    fn consumed(&mut self, deck: usize, frames: u64);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Stopped,
    CountIn,
    Playing,
}

/// Dónde queda parada la canción cuando se detiene.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rest {
    Here,
    Start,
}

/// Lo que la pantalla necesita mostrar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Status {
    pub phase: Phase,
    /// Próximo cuadro que va a sonar. En la cuenta previa avanza hasta llegar al comienzo.
    pub position: i64,
    /// Ya se puede empezar, o saltar, sin esperar.
    pub ready: bool,
    pub pending: Option<Pending>,
    pub looping: Option<usize>,
    /// Está bajando el volumen para detenerse.
    pub ending: bool,
    /// Veces que faltó audio a tiempo.
    pub dropouts: u32,
}

/// Un salto que todavía no se hizo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pending {
    pub target: i64,
    /// Cuadros que faltan. `None` si va a ser en cuanto esté listo.
    pub lead: Option<i64>,
    /// Lo puso la repetición, no una persona.
    pub looped: bool,
}

/// Cuándo empieza a sonar el plato que se está preparando.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Start {
    /// Espera la orden.
    Held,
    /// En cuanto esté listo.
    Ready,
    /// Dentro de esta cantidad de cuadros.
    In(i64),
}

#[derive(Clone, Copy)]
struct Next {
    target: i64,
    start: Start,
    when: When,
    looped: bool,
}

#[derive(Clone, Copy, Default)]
struct Deck {
    generation: u32,
    origin: i64,
    read: u64,
    requested: bool,
    starved: bool,
    /// Cuadros que faltan para volver a pleno volumen después de un corte.
    recovering: usize,
}

pub struct Engine {
    song: Song,
    outputs: usize,
    phase: Phase,
    /// Próximo cuadro de la canción que va a sonar en el plato actual.
    position: i64,
    next_beat: usize,
    decks: [Deck; DECKS],
    current: usize,
    /// Lo que se prepara en el otro plato.
    next: Option<Next>,
    /// Los dos platos están sonando, uno bajando y el otro subiendo.
    fading: bool,
    /// Un salto pedido durante el fundido de otro.
    queued: Option<(i64, When)>,
    looping: Option<usize>,
    pulse: Pulse,
    rest: Option<Rest>,
    ready: bool,
    dropouts: u32,

    master: Ramp,
    strips: Box<[Strip]>,
    click: Click,
    click_strip: Strip,
    limiters: Box<[Limiter]>,
    levels: Box<[f32]>,
    /// Volumen del plato que entra, cuadro por cuadro. El que sale lo recorre al revés.
    curve: Box<[f32]>,
    playing: Box<[f32]>,
    incoming: Box<[f32]>,
}

impl Engine {
    pub fn new(sample_rate: u32, outputs: usize, song: Song) -> Self {
        let song = song.tidy();
        let outputs = outputs.max(1);
        // Diez milisegundos: no se oye el corte ni se pierde el golpe que sigue.
        let fade = (sample_rate as usize / 100).max(1);
        let curve = (0..fade)
            .map(|n| ((n as f32 + 0.5) / fade as f32 * std::f32::consts::FRAC_PI_2).sin())
            .collect();
        let samples = song.stems.max(1) * MAX_BLOCK * 2;
        let mut engine = Self {
            outputs,
            phase: Phase::Stopped,
            position: 0,
            next_beat: 0,
            decks: [Deck::default(); DECKS],
            current: 0,
            next: None,
            fading: false,
            queued: None,
            looping: None,
            pulse: Pulse { interval: 1, per_bar: 4 },
            rest: None,
            ready: false,
            dropouts: 0,
            master: Ramp::at(1.0),
            strips: (0..song.stems).map(|_| Strip::new(outputs)).collect(),
            click: Click::new(sample_rate),
            click_strip: Strip::new(outputs),
            limiters: (0..outputs).map(|_| Limiter::new(sample_rate)).collect(),
            levels: vec![0.0; outputs].into(),
            curve,
            playing: vec![0.0; samples].into(),
            incoming: vec![0.0; samples].into(),
            song,
        };
        engine.arm(0, Start::Held, When::Now, false);
        engine
    }

    // Órdenes

    /// Empieza desde donde está parada, con `count_in` golpes de cuenta previa. Si se estaba
    /// terminando, sigue como si nada.
    pub fn play(&mut self, count_in: u32) {
        if self.keep_going() || self.phase != Phase::Stopped || self.fading {
            return;
        }
        let Some(next) = &mut self.next else { return };
        match self.song.pulse_at(next.target) {
            Some(pulse) if count_in > 0 => {
                self.pulse = pulse;
                self.phase = Phase::CountIn;
                next.start = Start::In(pulse.interval * i64::from(count_in));
            }
            _ => next.start = Start::Ready,
        }
    }

    /// Baja el volumen durante `fade` cuadros y se detiene.
    pub fn stop(&mut self, fade: u32, rest: Rest) {
        self.rest = Some(rest);
        self.queued = None;
        if rest == Rest::Start {
            self.looping = None;
        }
        if self.phase == Phase::Playing || self.fading {
            if !self.fading {
                self.next = None;
            }
            self.master.go(0.0, (fade as usize).max(self.curve.len()));
        } else {
            self.halt();
        }
    }

    /// Va a otro punto de la canción. Si está sonando, en el momento que indica `when`.
    pub fn jump(&mut self, target: i64, when: When) {
        let target = target.clamp(0, (self.song.length - 1).max(0));
        self.looping = None;
        self.keep_going();
        if self.fading {
            self.queued = Some((target, when));
        } else if self.phase == Phase::Playing {
            let start = self.start_from(self.position + self.fade(), when);
            self.arm(target, start, when, false);
        } else {
            self.position = target;
            let start = self.next.map_or(Start::Held, |next| next.start);
            self.arm(target, start, when, false);
        }
    }

    pub fn cancel_jump(&mut self) {
        self.queued = None;
        if self.phase == Phase::Playing && !self.fading {
            self.next = self.next.filter(|next| next.looped);
        }
    }

    /// Repite una sección hasta que se pida otra cosa. Con `None` sigue de largo.
    pub fn set_loop(&mut self, section: Option<usize>) {
        self.looping = section;
        if self.phase == Phase::Playing && !self.fading {
            self.next = self.next.filter(|next| !next.looped);
        }
    }

    pub fn set_stem(&mut self, stem: usize, gain: f32, route: Route) {
        if let Some(strip) = self.strips.get_mut(stem) {
            strip.set(gain, route, self.curve.len());
        }
    }

    pub fn set_click(&mut self, gain: f32, route: Route) {
        self.click_strip.set(gain, route, self.curve.len());
    }

    // Consultas

    pub fn song(&self) -> &Song {
        &self.song
    }

    pub fn status(&self) -> Status {
        let lead = match self.next {
            Some(Next { start: Start::In(lead), .. }) => Some(lead),
            _ => None,
        };
        let counting = if self.phase == Phase::CountIn { lead.unwrap_or(0) } else { 0 };
        Status {
            phase: self.phase,
            position: self.position - counting,
            ready: self.ready,
            pending: self.next.filter(|next| next.start != Start::Held).map(|next| Pending {
                target: next.target,
                lead,
                looped: next.looped,
            }),
            looping: self.looping,
            ending: self.rest.is_some(),
            dropouts: self.dropouts,
        }
    }

    pub fn stem_level(&self, stem: usize) -> f32 {
        self.strips.get(stem).map_or(0.0, Strip::level)
    }

    pub fn click_level(&self) -> f32 {
        self.click_strip.level()
    }

    pub fn output_level(&self, output: usize) -> f32 {
        self.levels.get(output).copied().unwrap_or(0.0)
    }

    /// Cuadros entre que algo se mezcla y sale.
    pub fn latency(&self) -> usize {
        self.limiters[0].latency()
    }

    // Audio

    /// Genera lo que sigue. `out` trae un tramo por cada canal de salida, uno detrás del otro.
    pub fn process(&mut self, feed: &mut impl Feed, out: &mut [f32]) {
        let stride = out.len() / self.outputs;
        out.fill(0.0);
        let mut at = 0;
        // Se avanza de a tramos en los que nada cambia: cada salto y cada golpe caen exactos.
        while at < stride {
            self.settle(feed);
            let frames = (stride - at).min(self.until_event());
            self.render(feed, out, stride, at, frames);
            at += frames;
        }
        if stride > 0 {
            let channels = out.chunks_exact_mut(stride).zip(&mut self.limiters);
            for ((channel, limiter), level) in channels.zip(&mut self.levels) {
                limiter.process(channel);
                let peak = channel.iter().fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
                *level = decay(*level, stride).max(peak);
            }
        }
        for (deck, state) in self.decks.iter().enumerate() {
            feed.consumed(deck, state.read);
        }
    }

    /// Resuelve todo lo que tiene que pasar justo en este cuadro.
    fn settle(&mut self, feed: &mut impl Feed) {
        if self.rest.is_some() && self.master.left() == 0 {
            self.halt();
        }
        if self.fading && matches!(self.next, Some(Next { start: Start::In(..=0), .. })) {
            self.arrive();
        }
        if self.phase == Phase::Playing && !self.fading && self.position >= self.song.length {
            self.end();
        }
        self.arm_loop();
        for (index, deck) in self.decks.iter_mut().enumerate() {
            if !deck.requested && deck.generation > 0 {
                feed.request(index, deck.generation, deck.origin);
                deck.requested = true;
            }
        }
        self.open_fade(feed);
        self.tick();
    }

    /// Cuadros que se pueden generar de corrido hasta que algo cambie.
    fn until_event(&self) -> usize {
        let mut frames = MAX_BLOCK as i64;
        if let Some(Next { start: Start::In(lead), .. }) = self.next {
            frames = frames.min(if self.fading { lead } else { lead - self.fade() });
            if self.phase == Phase::CountIn {
                frames = frames.min((lead - 1) % self.pulse.interval + 1);
            }
        }
        if self.phase == Phase::Playing {
            let beat = self.song.beats.get(self.next_beat).map(|beat| beat.frame - self.position);
            let left = beat.filter(|left| *left > 0).unwrap_or(i64::MAX);
            frames = frames.min(left).min(self.song.length - self.position);
        }
        if self.rest.is_some() {
            frames = frames.min(self.master.left() as i64);
        }
        frames.max(1) as usize
    }

    fn render(
        &mut self,
        feed: &mut impl Feed,
        out: &mut [f32],
        stride: usize,
        at: usize,
        frames: usize,
    ) {
        let samples = self.song.stems * frames * 2;
        let playing = &mut self.playing[..samples];
        if self.phase == Phase::Playing {
            let deck = &mut self.decks[self.current];
            self.dropouts += deck.pull(self.current, feed, playing, frames, &self.curve);
        } else {
            playing.fill(0.0);
        }

        if let (true, Some(Next { start: Start::In(lead), .. })) = (self.fading, self.next) {
            let incoming = &mut self.incoming[..samples];
            let idle = 1 - self.current;
            let deck = &mut self.decks[idle];
            self.dropouts += deck.pull(idle, feed, incoming, frames, &self.curve);
            let done = self.curve.len() - lead as usize;
            let rising = &self.curve[done..done + frames];
            let falling = &self.curve[lead as usize - frames..lead as usize];
            let stems = playing.chunks_exact_mut(frames * 2).zip(incoming.chunks_exact(frames * 2));
            for (old, new) in stems {
                let gains = rising.iter().zip(falling.iter().rev());
                for ((old, new), (up, down)) in
                    old.chunks_exact_mut(2).zip(new.chunks_exact(2)).zip(gains)
                {
                    old[0] = old[0] * down + new[0] * up;
                    old[1] = old[1] * down + new[1] * up;
                }
            }
        }

        for (strip, input) in self.strips.iter_mut().zip(playing.chunks_exact(frames * 2)) {
            strip.mix(input, out, stride, at);
        }
        let click = &mut self.incoming[..frames * 2];
        self.click.read(click);
        self.click_strip.mix(click, out, stride, at);
        self.master.apply(out, stride, at, frames);

        if self.phase == Phase::Playing {
            self.position += frames as i64;
        }
        if let Some(Next { start: Start::In(lead), .. }) = &mut self.next {
            *lead -= frames as i64;
        }
    }

    // Transiciones

    /// Prepara el plato libre en `target`.
    fn arm(&mut self, target: i64, start: Start, when: When, looped: bool) {
        let prepared = self.next.is_some_and(|next| next.target == target);
        self.next = Some(Next { target, start, when, looped });
        if !prepared {
            let origin = target - self.fade();
            let deck = &mut self.decks[1 - self.current];
            // El cero queda para "nunca se pidió nada".
            let generation = deck.generation.wrapping_add(1).max(1);
            *deck = Deck { generation, origin, ..Deck::default() };
            self.ready = false;
        }
    }

    fn arm_loop(&mut self) {
        if self.phase != Phase::Playing || self.next.is_some() || self.rest.is_some() {
            return;
        }
        let range = self.looping.and_then(|section| self.song.section_range(section));
        if let Some(range) = range.filter(|range| range.contains(&self.position)) {
            let start = self.start_from(self.position + self.fade(), When::SectionEnd);
            self.arm(range.start, start, When::SectionEnd, true);
        }
    }

    /// Abre el fundido hacia el otro plato si es el momento y ya está listo.
    fn open_fade(&mut self, feed: &impl Feed) {
        let idle = 1 - self.current;
        let Some(next) = self.next else {
            self.ready = false;
            return;
        };
        self.ready = feed.filled(idle, self.decks[idle].generation) >= READY_FRAMES;
        let due = match next.start {
            Start::Held => false,
            Start::Ready => true,
            Start::In(lead) => lead <= self.fade(),
        };
        if self.fading || !due {
            return;
        }
        let start = match next.start {
            _ if self.ready => {
                self.fading = true;
                Start::In(self.fade())
            }
            // Llegó el momento y el audio no está. Nunca se corta la música para saltar: se
            // sigue tocando hasta la próxima oportunidad.
            Start::In(lead) if self.phase == Phase::CountIn => {
                Start::In(lead + self.pulse.interval)
            }
            Start::In(_) => {
                let when = if next.when == When::Beat { When::Beat } else { When::Bar };
                self.start_from(self.position + self.fade() + 1, when)
            }
            waiting => waiting,
        };
        self.next = Some(Next { start, ..next });
    }

    /// El plato nuevo ya suena solo.
    fn arrive(&mut self) {
        let Some(next) = self.next.take() else { return };
        self.fading = false;
        self.current = 1 - self.current;
        self.phase = Phase::Playing;
        self.position = next.target;
        // Si el golpe quedó marcado apenas antes de la sección, igual tiene que sonar.
        let from = next.target - self.fade() / 2;
        self.next_beat = self.song.beats.partition_point(|beat| beat.frame < from);
        if let Some((target, when)) = self.queued.take() {
            self.jump(target, when);
        }
    }

    /// Se terminó la canción.
    fn end(&mut self) {
        match self.next {
            // Había un salto que no llegó a tiempo: se hace igual, apenas esté listo.
            Some(next) => {
                self.phase = Phase::Stopped;
                self.next = Some(Next { start: Start::Ready, ..next });
            }
            None => {
                self.rest = Some(Rest::Start);
                self.halt();
            }
        }
    }

    /// Queda parada, con el otro plato listo para volver a empezar.
    fn halt(&mut self) {
        let position = match self.rest.take() {
            Some(Rest::Here) => self.position.clamp(0, (self.song.length - 1).max(0)),
            _ => 0,
        };
        self.phase = Phase::Stopped;
        self.position = position;
        self.fading = false;
        self.queued = None;
        self.master = Ramp::at(1.0);
        self.click.silence();
        self.next = None;
        self.arm(position, Start::Held, When::Now, false);
    }

    /// Cancela un final en curso. Devuelve si había uno.
    fn keep_going(&mut self) -> bool {
        let ending = self.rest.take().is_some();
        if ending {
            self.master.go(1.0, self.curve.len() * 5);
        }
        ending
    }

    /// Dispara el click si en este cuadro hay un golpe.
    fn tick(&mut self) {
        match (self.phase, self.next) {
            (Phase::CountIn, Some(Next { start: Start::In(lead), .. })) => {
                if lead % self.pulse.interval == 0 {
                    self.click.trigger(lead / self.pulse.interval % self.pulse.per_bar == 0);
                }
            }
            // Durante el fundido manda el plato que entra, y su golpe suena al llegar.
            (Phase::Playing, _) if !self.fading => {
                while let Some(beat) = self.song.beats.get(self.next_beat) {
                    if beat.frame > self.position {
                        break;
                    }
                    self.click.trigger(beat.downbeat);
                    self.next_beat += 1;
                }
            }
            _ => {}
        }
    }

    fn start_from(&self, earliest: i64, when: When) -> Start {
        match self.song.boundary(self.position, earliest, when) {
            Some(frame) => Start::In(frame - self.position),
            None => Start::Ready,
        }
    }

    fn fade(&self) -> i64 {
        self.curve.len() as i64
    }
}

impl Deck {
    /// Trae lo que sigue. Si no llegó a tiempo suena silencio, pero el reloj no se detiene: la
    /// banda sigue en tempo. Devuelve uno si acá empezó un corte.
    fn pull(
        &mut self,
        index: usize,
        feed: &mut impl Feed,
        out: &mut [f32],
        frames: usize,
        curve: &[f32],
    ) -> u32 {
        let from = self.read;
        self.read += frames as u64;
        if feed.filled(index, self.generation) < self.read {
            out.fill(0.0);
            return u32::from(!std::mem::replace(&mut self.starved, true));
        }
        feed.read(index, from, out);
        if std::mem::take(&mut self.starved) {
            self.recovering = curve.len();
        }
        if self.recovering > 0 {
            let gains = &curve[curve.len() - self.recovering..];
            for stem in out.chunks_exact_mut(frames * 2) {
                for (frame, gain) in stem.chunks_exact_mut(2).zip(gains) {
                    frame[0] *= gain;
                    frame[1] *= gain;
                }
            }
            self.recovering = self.recovering.saturating_sub(frames);
        }
        0
    }
}
