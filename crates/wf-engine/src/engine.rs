use crate::click::{Click, Marking, Stroke};
use crate::limiter::Limiter;
use crate::mixer::{decay, Ramp, Role, Route, Strip};
use crate::song::{Pulse, Section, Song, When};
use crate::timecode::{Pace, Timecode};
use crate::voice::{Count, Cue, Speech, Telling, Voice};

pub const DECKS: usize = 2;
/// Cuadros que tiene que tener listos un plato para empezar a sonar.
pub const READY_FRAMES: u64 = 4096;
const MAX_BLOCK: usize = 128;
/// Lo más alto que puede salir: un decibel menos que el máximo digital. Entre muestra y muestra la
/// onda sube un poco más, y sin ese margen los conversores baratos distorsionan.
const CEILING: f32 = 0.891;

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

/// Qué pasa cuando el volumen termina de bajar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rest {
    /// La canción queda parada donde estaba.
    Here,
    /// Queda parada en el principio.
    Start,
    /// Cuenta `count_in` golpes y entra por `target`. Con `keep`, igual que como estaba.
    Enter { target: i64, count_in: u32, keep: bool },
}

/// Lo que la pantalla necesita mostrar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Status {
    pub phase: Phase,
    /// Próximo cuadro que va a sonar. En la cuenta previa avanza hasta llegar al comienzo.
    pub position: i64,
    /// Por dónde se entró. Hasta llegar ahí solo suena la cuenta, o lo que se adelanta de esa parte.
    pub entry: i64,
    /// Ya se puede empezar, o saltar, sin esperar.
    pub ready: bool,
    pub pending: Option<Pending>,
    /// A dónde se va a saltar después de entrar, si estaba pedido desde antes de frenar.
    pub queued: Option<i64>,
    /// Lo que se repite, salvo que haya un salto pedido por una persona.
    pub looping: Option<usize>,
    /// Está bajando el volumen para detenerse.
    pub ending: bool,
    /// Las pistas de la banda están bajas, o bajando.
    pub lowered: bool,
    /// Veces que faltó audio a tiempo.
    pub dropouts: u32,
}

/// Un salto que todavía no se hizo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pending {
    pub target: i64,
    /// Cuadros que faltan para llegar. `None` si va a ser en cuanto esté listo.
    pub lead: Option<i64>,
    /// Lo puso la repetición, no una persona.
    pub looped: bool,
}

/// Cuándo le toca al plato que se está preparando.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Start {
    /// Espera la orden.
    Held,
    /// En cuanto esté listo.
    Ready,
    /// Tiene que estar en `target` dentro de esta cantidad de cuadros.
    In(i64),
}

#[derive(Clone, Copy)]
struct Next {
    target: i64,
    /// Cuántos cuadros antes de `target` ya suena solo.
    early: i64,
    /// Lo que se adelanta es el compás de antes, que sube de a poco debajo de la cuenta.
    swell: bool,
    start: Start,
    when: When,
    looped: bool,
}

impl Next {
    /// Cuadros que faltan para que el otro plato termine de irse, si ya se sabe.
    fn takeover(&self) -> Option<i64> {
        match self.start {
            Start::In(lead) => Some(lead - self.early),
            _ => None,
        }
    }
}

/// Un lugar de la canción donde las pistas pasan a oírse de otra manera.
#[derive(Clone, Copy)]
struct Change {
    at: i64,
    /// Cuántos cuadros antes ya se oye algo de lo que viene.
    early: i64,
    /// Cuánto tarda.
    over: i64,
    /// La fila que dice cuánto se oye cada una. Sin fila, todas como en la mezcla.
    row: Option<usize>,
}

/// Cómo se oyen las pistas, según por dónde se va. De los cambios dice el lugar, contado desde uno: antes del primero
/// se oye como en la mezcla.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Scene {
    /// Como en la mezcla, diga lo que diga la canción.
    #[default]
    Plain,
    After(usize),
    /// El que viene ya se adelanta: de cada pista se oye lo que más se oiga de los dos.
    Both(usize),
    /// Justo como en ese cuadro, que es por donde se va a entrar.
    Into(i64),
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
    /// Por dónde se entró. Antes de llegar ahí la canción ya está en esa parte, no en la de antes.
    entry: i64,
    /// Se entró contando.
    counted: bool,
    /// Al entrar contando, la banda sube de a poco desde un compás antes.
    swells: bool,
    /// Está subiendo así.
    swelling: bool,
    /// El próximo golpe del click, mientras suena la canción.
    stroke: Option<(i64, Stroke)>,
    /// Con todo parado, el tramo de click que se está oyendo de prueba: por dónde va y hasta dónde.
    trial: Option<(i64, i64)>,
    /// La parte en la que ya se está. Al entrar en otra puede empezar a repetirse, o volver la banda.
    inside: Option<usize>,
    decks: [Deck; DECKS],
    current: usize,
    /// Lo que se prepara en el otro plato.
    next: Option<Next>,
    /// Los dos platos están sonando, uno bajando y el otro subiendo.
    fading: bool,
    /// Un salto que espera a que se termine de entrar: se pidió durante el fundido de otro, o antes de
    /// frenar.
    queued: Option<(i64, When)>,
    looping: Option<usize>,
    pulse: Pulse,
    rest: Option<Rest>,
    ready: bool,
    dropouts: u32,
    rate: f32,

    /// Baja todo para terminar.
    ending: Ramp,
    /// La perilla general, para la banda y para lo que solo oyen los músicos.
    room: Ramp,
    ears: Ramp,
    /// Baja la banda sin detener la canción.
    band: Ramp,
    /// En qué parte está baja la banda, si tiene que volver sola al salir de ahí.
    away: Option<usize>,
    strips: Box<[Strip]>,
    roles: Box<[Role]>,
    /// Lo que cambian las partes: cuánto se oye cada pista, comparado con la mezcla. Una fila por cada
    /// manera distinta. Vacío si no cambia nunca.
    shades: Box<[f32]>,
    /// En qué lugares cambian, en orden.
    changes: Box<[Change]>,
    /// Se les hace caso. Quien toca puede preferir que suene todo.
    shaded: bool,
    /// Cómo se está oyendo ahora, y por dónde va cada pista hasta llegar ahí.
    scene: Scene,
    tones: Box<[Ramp]>,
    /// Calla a la voz que trae la canción mientras diría una parte que no es la que viene.
    cues: Ramp,
    click: Click,
    click_strip: Strip,
    voice: Voice,
    /// Cómo anuncia las partes que no dicen otra cosa.
    telling: Telling,
    voice_strip: Strip,
    /// El golpe de la cuenta por el que va la voz: el cuadro de la canción o, antes de entrar, cuántos faltan.
    told: Option<i64>,
    /// Por dónde se entra a lo último que se anunció.
    announced: Option<i64>,
    /// Lo mismo, para la indicación.
    hinted: Option<i64>,
    /// El código de tiempo para las luces.
    code: Option<Timecode>,
    limiters: Box<[Limiter]>,
    levels: Box<[f32]>,
    /// Volumen del plato que entra, cuadro por cuadro. El que sale lo recorre al revés.
    curve: Box<[f32]>,
    playing: Box<[f32]>,
    incoming: Box<[f32]>,
    /// El click y las guías, por canal de salida, antes de sumarse a la banda.
    apart: Box<[f32]>,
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
            entry: 0,
            counted: false,
            swells: false,
            swelling: false,
            stroke: None,
            trial: None,
            inside: None,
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
            rate: sample_rate as f32,
            ending: Ramp::at(1.0),
            room: Ramp::at(1.0),
            ears: Ramp::at(1.0),
            band: Ramp::at(1.0),
            away: None,
            strips: (0..song.stems).map(|_| Strip::new(outputs)).collect(),
            roles: vec![Role::Band; song.stems].into(),
            shades: Box::default(),
            changes: Box::default(),
            shaded: true,
            scene: Scene::default(),
            tones: Box::default(),
            cues: Ramp::at(1.0),
            click: Click::new(sample_rate),
            click_strip: Strip::new(outputs),
            voice: Voice::new(sample_rate),
            telling: Telling::default(),
            voice_strip: Strip::new(outputs),
            told: None,
            announced: None,
            hinted: None,
            code: None,
            limiters: (0..outputs).map(|_| Limiter::new(sample_rate, CEILING)).collect(),
            levels: vec![0.0; outputs].into(),
            curve,
            playing: vec![0.0; samples].into(),
            incoming: vec![0.0; samples].into(),
            apart: vec![0.0; outputs * MAX_BLOCK].into(),
            song,
        };
        engine.arm(0, Start::Held, When::Now, false);
        engine
    }

    // Órdenes

    /// Empieza desde donde está parada, con `count_in` golpes de cuenta previa. Sin cuenta entra en
    /// cuanto puede, con lo que se adelante de esa parte. Si se estaba terminando, sigue como si nada.
    pub fn play(&mut self, count_in: u32) {
        if self.keep_going() || self.phase != Phase::Stopped || self.fading {
            return;
        }
        let Some(next) = self.next else { return };
        let start = match self.song.pulse_at(next.target) {
            Some(pulse) if count_in > 0 => {
                self.pulse = pulse;
                self.phase = Phase::CountIn;
                Start::In(pulse.interval * i64::from(count_in))
            }
            _ => Start::Ready,
        };
        self.arm(next.target, start, next.when, next.looped);
    }

    /// Entra por `target` con `count_in` golpes de cuenta previa. Si algo todavía suena, primero se
    /// calla: si no, la banda volvería de golpe y sin que nadie la espere.
    ///
    /// Con `keep` vuelve todo como estaba al frenar: lo que se repetía, el salto pedido y la banda baja.
    pub fn enter(&mut self, target: i64, count_in: u32, keep: bool) {
        if self.phase == Phase::Playing || self.fading {
            if !keep {
                // Se olvida ya, y no al entrar: lo que se pida mientras tanto es para después.
                (self.looping, self.queued) = (None, None);
            }
            return self.stop(0, Rest::Enter { target, count_in, keep });
        }
        let (looping, queued) = (self.looping, self.queued);
        if !keep {
            (self.band, self.away) = (Ramp::at(1.0), None);
        }
        self.jump(target, When::Now);
        if keep {
            (self.looping, self.queued) = (looping, queued);
            // Si es una que se repite sola y ya la habían soltado, sigue suelta.
            self.inside = self.song.section_at(self.entry);
        }
        self.play(count_in);
    }

    /// Baja el volumen durante `fade` cuadros y se detiene. Mientras baja la canción va por donde iba a
    /// ir, así arrepentirse no pierde nada.
    pub fn stop(&mut self, fade: u32, rest: Rest) {
        self.rest = Some(rest);
        if self.phase == Phase::Playing || self.fading {
            // En la cuenta no se espera: se calla ahí mismo.
            let fade = if self.is_swelling() { 0 } else { fade };
            self.ending.go(0.0, (fade as usize).max(self.curve.len()));
        } else {
            self.halt();
        }
    }

    /// Cancela un final en curso. Devuelve si había uno: cuando ya terminó, no hace nada.
    pub fn keep_going(&mut self) -> bool {
        let ending = self.rest.take().is_some();
        if ending {
            self.ending.go(1.0, self.curve.len() * 5);
        }
        ending
    }

    /// Va a otro punto de la canción. Si está sonando, en el momento que indica `when`.
    pub fn jump(&mut self, target: i64, when: When) {
        let target = target.clamp(0, self.last());
        if self.phase != Phase::Playing || self.still_counting() {
            // Con algo sonando recién se olvida al llegar, por si el salto se cancela.
            (self.looping, self.queued, self.inside) = (None, None, None);
        }
        if let Some(Rest::Enter { target: entry, .. }) = &mut self.rest {
            // Está por contar: igual que durante la cuenta, solo cambia por dónde se entra.
            *entry = target;
            (self.looping, self.queued, self.inside) = (None, None, None);
            return;
        }
        self.keep_going();
        if self.fading {
            self.queued = Some((target, when));
        } else if self.phase == Phase::Playing {
            let earliest = self.position + self.fade();
            // Mientras se cuenta, cambiar de idea es cambiar por dónde se entra, y no cuándo.
            let start = if self.still_counting() && self.entry >= earliest {
                Start::In(self.entry - self.position)
            } else {
                self.start_from(earliest, when)
            };
            self.arm(target, start, when, false);
        } else {
            (self.position, self.entry) = (target, target);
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

    /// Repite una sección hasta que se pida otra cosa. Con `None` sigue de largo. Una que ya pasó no se
    /// puede repetir: el pedido llegó tarde.
    pub fn set_loop(&mut self, section: Option<usize>) {
        let place = self.destination();
        self.looping = section.filter(|section| {
            let range = self.song.section_range(*section);
            self.phase != Phase::Playing || range.is_some_and(|range| range.contains(&place))
        });
        if self.phase == Phase::Playing && !self.fading {
            self.next = self.next.filter(|next| !next.looped);
        }
    }

    /// Baja las pistas de la banda en `fade` cuadros, o las vuelve a subir. La canción no se detiene
    /// y el click sigue, así que los músicos pueden seguir tocando.
    pub fn lower_band(&mut self, lowered: bool, fade: u32) {
        let target = if lowered { 0.0 } else { 1.0 };
        self.band.go(target, (fade as usize).max(self.curve.len()));
        self.away = None;
    }

    /// Si la banda está baja, la hace volver justo cuando empieza otra parte, o esta de nuevo si se lo
    /// piden con un salto.
    pub fn return_band(&mut self) {
        let here = self.song.section_at(self.destination());
        self.away = here.filter(|_| self.band.target() == 0.0);
    }

    pub fn set_role(&mut self, stem: usize, role: Role) {
        if let Some(slot) = self.roles.get_mut(stem) {
            *slot = role;
        }
    }

    /// El volumen general: `room` es el de la banda y `ears` el del click y las guías, que pueden salir
    /// por otro lado y no tienen por qué bajar cuando baja la banda.
    pub fn set_master(&mut self, room: f32, ears: f32) {
        self.room.go(room, self.curve.len());
        self.ears.go(ears, self.curve.len());
    }

    /// Con qué suena el click, y qué golpes marca.
    pub fn set_marking(&mut self, marking: Marking) {
        self.click.marking = marking;
        self.stroke = self.stroke_from(self.position);
        self.trial = None;
    }

    /// Dónde escribir un golpe del click propio, el primero del compás o los demás. `None` si no entra. No pide
    /// memoria: se lo puede cambiar tocando.
    pub fn own_click(&mut self, first: bool, length: usize) -> Option<&mut [f32]> {
        self.click.own(first, length)
    }

    /// Con todo parado, hace sonar un compás de click, para oír cómo quedó. No mueve nada.
    pub fn try_click(&mut self) {
        let from = self.place();
        if let Some(pulse) = self.song.pulse_at(from).filter(|_| self.is_still()) {
            self.trial = Some((from, from + pulse.interval * pulse.per_bar - self.fade()));
            self.stroke = self.song.stroke_from(from - self.fade() / 2, self.click.marking);
        }
    }

    pub fn set_stem(&mut self, stem: usize, gain: f32, route: Route) {
        if let Some(strip) = self.strips.get_mut(stem) {
            strip.set(gain, route, self.curve.len());
        }
    }

    /// Cómo se oyen las pistas en las partes que cambian algo: una fila atrás de la otra, con un volumen por
    /// pista. Cada parte dice cuál es la suya. Pide memoria: va antes de tocar.
    pub fn set_shades(&mut self, rows: Vec<f32>) {
        self.tones = (0..self.song.stems).map(|_| Ramp::at(1.0)).collect();
        self.shades = rows.into();
        self.scene = Scene::default();
        let change = |section: &Section| {
            let Section { start, early, late, over, shade: row, .. } = *section;
            // Lo que se adelanta es del comienzo: si el cambio llega después o de a poco, no es suyo.
            let early = if late + over > 0 { 0 } else { early };
            Change { at: start + late, early, over, row }
        };
        self.changes = self.song.sections.iter().map(change).collect();
    }

    /// Hace caso a lo que cambian las partes, o deja todo como está en la mezcla.
    pub fn follow_shades(&mut self, on: bool) {
        self.shaded = on;
    }

    pub fn set_click(&mut self, gain: f32, route: Route) {
        self.click_strip.set(gain, route, self.curve.len());
    }

    /// Le enseña a la voz lo que puede decir. Pide memoria: va antes de tocar.
    pub fn set_speech(&mut self, speech: Speech) {
        self.voice.learn(speech);
    }

    /// Cómo anuncia la voz las partes que no dicen otra cosa.
    pub fn set_telling(&mut self, telling: Telling) {
        self.telling = telling;
    }

    /// Al entrar contando por el medio de la canción, la banda sube de a poco durante el último compás de la
    /// cuenta. Va antes de empezar: así, eso ya está leído.
    pub fn set_swell(&mut self, on: bool) {
        self.swells = on;
        if let Some(next) = self.next.filter(|next| next.start == Start::Held) {
            self.arm(next.target, next.start, next.when, next.looped);
        }
    }

    pub fn set_voice(&mut self, gain: f32, route: Route) {
        self.voice_strip.set(gain, route, self.curve.len());
    }

    /// Dice por `channel` por dónde va la canción, que empieza a la hora `hour`. No le hace caso a ningún volumen: una
    /// consola de luces no lo entendería. Sin canal, no dice nada.
    pub fn set_timecode(&mut self, channel: Option<usize>, pace: Pace, gain: f32, hour: i64) {
        let gain = if gain.is_finite() { gain } else { 0.0 };
        let channel = channel.filter(|channel| *channel < self.outputs);
        let before = self.code.take();
        self.code = channel.map(|channel| {
            Timecode::new(self.rate as u32, pace, channel, gain, hour).after(before)
        });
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
        let mut place = (self.position - counting, self.entry);
        // Se eligió otra parte cuando ya se oía la banda: la cuenta es para esa.
        if let Some((lead, target)) = self.redirected() {
            place = (target - lead, target);
        }
        Status {
            phase: if self.still_counting() { Phase::CountIn } else { self.phase },
            position: place.0,
            entry: place.1,
            ready: self.ready,
            pending: self.next.filter(|next| next.start != Start::Held).map(|next| Pending {
                target: next.target,
                lead,
                looped: next.looped,
            }),
            queued: self.queued.map(|(target, _)| target),
            looping: self.looping,
            ending: self.rest.is_some(),
            lowered: self.band.target() == 0.0,
            dropouts: self.dropouts,
        }
    }

    /// Lo que una pista está mandando a cada lado, cero o uno, sin contar la perilla general.
    pub fn stem_level(&self, stem: usize, side: usize) -> f32 {
        self.strips.get(stem).map_or(0.0, |strip| strip.level(side))
    }

    pub fn click_level(&self, side: usize) -> f32 {
        self.click_strip.level(side)
    }

    pub fn voice_level(&self, side: usize) -> f32 {
        self.voice_strip.level(side)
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
        if self.rest.is_some() && self.ending.left() == 0 {
            self.halt();
        }
        if self.fading && self.takeover().is_some_and(|left| left <= 0) {
            self.arrive();
        }
        self.go_on();
        if self.phase == Phase::Playing && !self.fading && self.position >= self.song.length {
            self.end();
        }
        self.look_around();
        self.arm_loop();
        for (index, deck) in self.decks.iter_mut().enumerate() {
            if !deck.requested && deck.generation > 0 {
                feed.request(index, deck.generation, deck.origin);
                deck.requested = true;
            }
        }
        self.open_fade(feed);
        self.change_scene();
        self.tick();
        self.tell();
        let volume = if self.is_misled() { 0.0 } else { 1.0 };
        if self.cues.target() != volume {
            self.cues.go(volume, self.curve.len());
        }
    }

    /// Cuadros que se pueden generar de corrido hasta que algo cambie.
    fn until_event(&self) -> usize {
        let mut frames = MAX_BLOCK as i64;
        if let Some(left) = self.takeover() {
            frames = frames.min(if self.fading { left } else { left - self.fade() });
        }
        if let (Phase::CountIn, Some(Next { start: Start::In(lead), .. })) = (self.phase, self.next)
        {
            let gone = self.pulse.gone(lead);
            let middle = self.click.marking.middles(self.pulse.interval).find(|at| *at > gone);
            frames = frames.min(middle.unwrap_or(self.pulse.interval) - gone);
        }
        if let Some(left) = self.next_word() {
            frames = frames.min(left);
        }
        if let Some((from, end)) = self.taped_cue().filter(|_| self.has_cues()) {
            let mark = if self.position < from { from } else { end };
            frames = frames.min((mark - self.position).max(1));
        }
        if self.phase == Phase::Playing {
            let stroke = self.stroke.map(|(frame, _)| frame - self.position);
            let left = stroke.filter(|left| *left > 0).unwrap_or(i64::MAX);
            frames = frames.min(left).min(self.song.length - self.position);
            if self.is_entering() {
                frames = frames.min(self.entry - self.position);
            }
            if self.away.is_some() {
                let left = self.leaving().map(|left| left - self.fade());
                frames = frames.min(left.filter(|left| *left > 0).unwrap_or(i64::MAX));
            }
            if let Some((_, left, early)) = self.rolling() {
                for left in [left, left - self.shift(), left - early - self.shift()] {
                    frames = frames.min(if left > 0 { left } else { i64::MAX });
                }
            }
        }
        if self.code.is_some() && self.phase == Phase::Playing {
            let range =
                self.song.section_at(self.place()).and_then(|at| self.song.section_range(at));
            frames = frames.min(range.map_or(i64::MAX, |range| range.end - self.position));
        }
        if let Some((at, end)) = self.trial {
            let stroke = self.stroke.map_or(end, |(frame, _)| frame);
            frames = frames.min(stroke.clamp(at + 1, end.max(at + 1)) - at);
        }
        if self.rest.is_some() {
            frames = frames.min(self.ending.left() as i64);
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
        let takeover = self.takeover().filter(|_| self.fading);
        // Saltar justo a lo que venía: de los dos lados suena lo mismo, y sumado sería más fuerte.
        let seamless = self.phase == Phase::Playing
            && self
                .next
                .zip(takeover)
                .is_some_and(|(next, left)| self.position + left == next.target - next.early);
        let playing = &mut self.playing[..samples];
        if self.phase == Phase::Playing {
            let deck = &mut self.decks[self.current];
            self.dropouts += deck.pull(self.current, feed, playing, frames, &self.curve);
        } else {
            playing.fill(0.0);
        }

        if let Some(left) = takeover {
            let incoming = &mut self.incoming[..samples];
            let idle = 1 - self.current;
            let deck = &mut self.decks[idle];
            self.dropouts += deck.pull(idle, feed, incoming, frames, &self.curve);
            let done = self.curve.len() - left as usize;
            let rising = &self.curve[done..done + frames];
            let falling = &self.curve[left as usize - frames..left as usize];
            let stems = playing.chunks_exact_mut(frames * 2).zip(incoming.chunks_exact(frames * 2));
            for (old, new) in stems {
                let gains = rising.iter().zip(falling.iter().rev());
                for ((old, new), (up, down)) in
                    old.chunks_exact_mut(2).zip(new.chunks_exact(2)).zip(gains)
                {
                    let (up, down) = if seamless { (up * up, down * down) } else { (*up, *down) };
                    old[0] = old[0] * down + new[0] * up;
                    old[1] = old[1] * down + new[1] * up;
                }
            }
        }

        let mut gains = [1.0; MAX_BLOCK];
        let gains = &mut gains[..frames];
        let lowering = self.band.fill(gains);
        let mut others = [1.0; MAX_BLOCK];
        let others = &mut others[..frames];
        let hushing = self.cues.fill(others);
        let apart = &mut self.apart[..self.outputs * frames];
        apart.fill(0.0);
        let mut shade = [1.0; MAX_BLOCK];
        let shade = &mut shade[..frames];
        let mut tones = self.tones.iter_mut();
        let stems = playing.chunks_exact_mut(frames * 2).zip(&self.roles);
        for (strip, (input, role)) in self.strips.iter_mut().zip(stems) {
            let falling = match role {
                Role::Band => lowering.then_some(&*gains),
                Role::Guide => None,
                Role::Cues => hushing.then_some(&*others),
            };
            for (frame, gain) in input.chunks_exact_mut(2).zip(falling.into_iter().flatten()) {
                // Al cuadrado se oye parejo: si no, casi todo el cambio pasa al final.
                frame[0] *= gain * gain;
                frame[1] *= gain * gain;
            }
            if tones.next().is_some_and(|tone| tone.fill(shade)) {
                for (frame, gain) in input.chunks_exact_mut(2).zip(&*shade) {
                    frame[0] *= gain * gain;
                    frame[1] *= gain * gain;
                }
            }
            if *role == Role::Band {
                strip.mix(input, out, stride, at);
            } else {
                strip.mix(input, apart, frames, 0);
            }
        }
        let click = &mut self.incoming[..frames * 2];
        self.click.read(click);
        self.click_strip.mix(click, apart, frames, 0);
        if self.voice.can_talk() {
            let words = &mut self.incoming[..frames * 2];
            self.voice.read(words);
            self.voice_strip.mix(words, apart, frames, 0);
        }

        let room = self.room.fill(gains).then_some(&*gains);
        turn(out, stride, at, frames, room);
        let ears = self.ears.fill(others).then_some(&*others);
        turn(apart, frames, 0, frames, ears);
        for (channel, extra) in out.chunks_exact_mut(stride).zip(apart.chunks_exact(frames)) {
            for (sample, extra) in channel[at..at + frames].iter_mut().zip(extra) {
                *sample += extra;
            }
        }
        let ending = self.ending.fill(others).then_some(&*others);
        turn(out, stride, at, frames, ending);
        let recorded = self.recorded();
        if let Some(code) = &mut self.code {
            let from = code.channel * stride + at;
            match recorded {
                Some(place) => code.write(place, &mut out[from..from + frames]),
                None => code.rest(),
            }
        }

        if self.phase == Phase::Playing {
            self.position += frames as i64;
        }
        if let Some((at, _)) = &mut self.trial {
            *at += frames as i64;
        }
        if let Some(Next { start: Start::In(lead), .. }) = &mut self.next {
            *lead -= frames as i64;
        }
    }

    // Transiciones

    /// Prepara el plato libre para entrar en `target`.
    fn arm(&mut self, target: i64, start: Start, when: When, looped: bool) {
        let swell = self.swell_into(target, start);
        let early = match start {
            _ if swell.is_some() => swell.unwrap_or(0),
            Start::Held => self.song.early(target),
            // Un salto no se atrasa por esto: si para lo que se adelanta ya no hay tiempo, entra en
            // el compás.
            Start::In(lead) => Some(self.song.early(target))
                .filter(|early| lead - early >= self.fade())
                .unwrap_or(0),
            // Con algo sonando, "ya" es ya. Si está todo parado no hay apuro.
            Start::Ready if self.phase == Phase::Playing => 0,
            Start::Ready => self.song.early(target),
        };
        let prepared = self.next.is_some_and(|next| next.target == target);
        self.next = Some(Next { target, early, swell: swell.is_some(), start, when, looped });
        let origin = target - early - self.fade();
        let deck = &mut self.decks[1 - self.current];
        // Lo que se estaba preparando puede empezar antes de lo que hace falta: eso se saltea.
        let ahead = origin - deck.origin - deck.read as i64;
        if prepared && ahead >= 0 {
            deck.read += ahead as u64;
            return;
        }
        // El cero queda para "nunca se pidió nada".
        let generation = deck.generation.wrapping_add(1).max(1);
        *deck = Deck { generation, origin, ..Deck::default() };
        self.ready = false;
    }

    /// Cuántos cuadros antes de `target` empieza a subir la banda, si se está por entrar contando.
    fn swell_into(&self, target: i64, start: Start) -> Option<i64> {
        let lead = match (self.phase, start) {
            (Phase::Stopped, Start::Held) => i64::MAX,
            (Phase::CountIn, Start::In(lead)) => lead,
            _ => return None,
        };
        // Si la dejaron baja, entra baja.
        let bar = self.song.run_up(target).filter(|_| self.swells && self.band.target() > 0.0)?;
        (bar <= lead && bar > self.song.early(target)).then_some(bar)
    }

    /// Se entera de que empezó otra parte.
    fn look_around(&mut self) {
        if self.phase != Phase::Playing || self.fading {
            return;
        }
        let here = self.song.section_at(self.place());
        if self.inside != here {
            self.inside = here;
            if here.is_some_and(|section| self.song.sections[section].hold) {
                self.looping = here;
            }
        }
        // Empieza a subir un poco antes: así el primer golpe ya suena entero. Si se va con un salto,
        // sube con su fundido.
        let ending = self.next.is_none() && self.leaving().is_some_and(|left| left <= self.fade());
        if self.away.is_some() && (self.away != here || ending) {
            self.raise_band();
        }
    }

    /// El último cambio por el que se pasó antes de llegar a ese cuadro.
    fn change_at(&self, place: i64) -> usize {
        self.changes.partition_point(|change| change.at <= place)
    }

    /// Si se va a llegar a otro cambio: cuál es, cuántos cuadros faltan, y cuántos antes ya se oye algo de lo que viene.
    fn rolling(&self) -> Option<(usize, i64, i64)> {
        let place = self.place();
        let coming = self.change_at(place);
        let Change { at, early, .. } = *self.changes.get(coming)?;
        let left = at - self.position;
        let stays = self.song.section_at(at) == self.song.section_at(place);
        let leaves = self
            .next
            .is_some_and(|next| !stays || next.takeover().is_some_and(|takeover| takeover <= left));
        (!leaves).then_some((coming + 1, left, early))
    }

    /// Cuánto se oye una pista después de ese cambio. Va en la raíz: así, si pasa de a poco, se oye parejo.
    fn heard_after(&self, change: usize, stem: usize) -> f32 {
        let row = change.checked_sub(1).and_then(|change| self.changes[change].row);
        let gain = row.and_then(|row| self.shades.get(row * self.tones.len() + stem)).copied();
        gain.filter(|gain| gain.is_finite()).map_or(1.0, |gain| gain.max(0.0)).sqrt()
    }

    /// Y en un cuadro cualquiera, que puede caer mientras va cambiando.
    fn heard_at(&self, place: i64, stem: usize) -> f32 {
        let last = self.change_at(place);
        let now = self.heard_after(last, stem);
        match last.checked_sub(1).map(|index| (index, self.changes[index])) {
            Some((before, Change { at, over, .. })) if place < at + over => {
                let from = self.heard_after(before, stem);
                from + (now - from) * (place - at) as f32 / over as f32
            }
            _ => now,
        }
    }

    /// Lo que cambia de una en un lugar ya tiene que estar cambiado en su primer golpe.
    fn change_scene(&mut self) {
        if self.shades.is_empty() {
            return;
        }
        let (playing, shift, place) = (self.phase == Phase::Playing, self.shift(), self.place());
        let last = self.change_at(place);
        let going = last.checked_sub(1).map_or(0, |index| {
            let Change { at, over, .. } = self.changes[index];
            at + over - place
        });
        let (scene, frames) = match (self.next, self.rolling()) {
            _ if !self.shaded => (Scene::Plain, shift),
            // Entra en otro lado: con el mismo fundido.
            (Some(next), _) if self.fading || !playing => (Scene::Into(next.target), self.fade()),
            _ if !playing => (Scene::Into(place), shift),
            (_, Some((coming, left, _))) if left <= shift && self.changes[coming - 1].over == 0 => {
                (Scene::After(coming), left)
            }
            // Lo que vuelve a oírse no puede perderse lo que adelanta. Lo que se calla espera al compás.
            (_, Some((_, left, early))) if early > 0 && left - early <= shift => {
                (Scene::Both(last), left - early)
            }
            _ => (Scene::After(last), if going > 0 { going } else { shift }),
        };
        if self.scene == scene {
            return;
        }
        self.scene = scene;
        let frames = frames.max(self.curve.len() as i64) as usize;
        for stem in 0..self.tones.len() {
            let target = match scene {
                Scene::Plain => 1.0,
                Scene::Into(target) => self.heard_at(target, stem),
                Scene::Both(now) => {
                    self.heard_after(now, stem).max(self.heard_after(now + 1, stem))
                }
                Scene::After(change) => self.heard_after(change, stem),
            };
            let tone = &mut self.tones[stem];
            if !playing {
                *tone = Ramp::at(target);
            } else if tone.target() != target {
                tone.go(target, frames);
            }
        }
    }

    fn arm_loop(&mut self) {
        if self.phase != Phase::Playing || self.next.is_some() {
            return;
        }
        let Some(section) = self.looping.filter(|section| self.is_inside(*section)) else { return };
        let start = match self.song.turn(section, self.position + self.fade()) {
            Some(frame) => Start::In(frame - self.position),
            None => Start::Ready,
        };
        self.arm(self.song.sections[section].again, start, When::SectionEnd, true);
    }

    /// Abre el fundido hacia el otro plato si es el momento y ya está listo.
    fn open_fade(&mut self, feed: &impl Feed) {
        let idle = 1 - self.current;
        let Some(next) = self.next else {
            self.ready = false;
            return;
        };
        let deck = &mut self.decks[idle];
        self.ready = feed.filled(idle, deck.generation) >= deck.read + READY_FRAMES;
        let due = match next.start {
            Start::Held => false,
            Start::Ready => true,
            Start::In(lead) => lead - next.early <= self.curve.len() as i64,
        };
        if self.fading || !due {
            return;
        }
        let start = match next.start {
            _ if self.ready => {
                self.fading = true;
                if next.swell {
                    self.band = Ramp::at(0.0);
                    self.band.go(1.0, (self.fade() + next.early) as usize);
                    // La cuenta es de la voz de la app: la grabada puede estar diciendo otra cosa.
                    self.cues = Ramp::at(0.0);
                }
                // Entrar no es salir de la parte: después de una pausa todavía hay que esperar.
                if self.away.is_some() && !next.looped && self.phase == Phase::Playing {
                    self.raise_band();
                }
                Start::In(self.fade() + next.early)
            }
            // Llegó el momento y el audio no está. Todavía puede entrar en el compás, sin subir de a poco.
            Start::In(_) if next.swell => {
                let early = self.song.early(next.target);
                deck.read += (next.early - early) as u64;
                self.next = Some(Next { early, swell: false, ..next });
                return;
            }
            // Lo mismo, sin lo que se adelanta.
            Start::In(_) if next.early > 0 => {
                deck.read += next.early as u64;
                self.next = Some(Next { early: 0, ..next });
                return;
            }
            // Nunca se corta la música para saltar: se sigue tocando hasta la próxima oportunidad.
            // En la cuenta, un compás entero más: un golpe suelto dejaría a todos corridos.
            Start::In(lead) if self.phase == Phase::CountIn => {
                Start::In(lead + self.pulse.interval * self.pulse.per_bar)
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
        if self.phase == Phase::Playing && !next.looped {
            // Se eligió otra cosa: lo que se repetía quedó atrás.
            (self.looping, self.inside) = (None, None);
        }
        self.fading = false;
        self.current = 1 - self.current;
        self.counted = self.phase == Phase::CountIn;
        self.swelling = next.swell;
        self.phase = Phase::Playing;
        self.entry = next.target;
        self.position = next.target - next.early;
        // Si el golpe quedó marcado apenas antes de la sección, igual tiene que sonar.
        self.stroke = self.stroke_from(self.position - self.fade() / 2);
        if !self.swelling {
            self.told = None;
        }
        if self.position >= self.entry {
            (self.announced, self.hinted) = (None, None);
        }
    }

    /// Hace el salto que esperaba a que se terminara de entrar.
    fn go_on(&mut self) {
        if self.phase == Phase::Playing && !self.fading && !self.still_counting() {
            if let Some((target, when)) = self.queued.take() {
                self.jump(target, when);
            }
        }
    }

    /// Se terminó la canción.
    fn end(&mut self) {
        match self.next {
            // Había un salto que no llegó a tiempo: se hace igual, apenas esté listo.
            Some(next) if self.rest.is_none() => {
                if !next.looped {
                    // Se eligió otra cosa: lo que se repetía quedó atrás.
                    (self.looping, self.inside) = (None, None);
                    if self.away.is_some() {
                        self.raise_band();
                    }
                }
                self.phase = Phase::Stopped;
                self.next = Some(Next { start: Start::Ready, ..next });
            }
            _ => {
                // Si justo se estaba frenando para otra cosa, se hace esa.
                self.rest.get_or_insert(Rest::Start);
                self.halt();
            }
        }
    }

    /// Queda parada, con el otro plato listo para volver a empezar.
    fn halt(&mut self) {
        let (position, count_in, keep) = match self.rest.take() {
            Some(Rest::Here) => (self.place(), None, true),
            Some(Rest::Enter { target, count_in, keep }) => (target, Some(count_in), keep),
            Some(Rest::Start) | None => {
                (self.looping, self.queued) = (None, None);
                (0, None, false)
            }
        };
        let position = position.clamp(0, self.last());
        if keep {
            self.queued = self.queued.or(self.asked());
            self.band = Ramp::at(self.band.target());
        } else {
            (self.band, self.away, self.inside) = (Ramp::at(1.0), None, None);
        }
        if self.ending.target() == 0.0 {
            // Al volver el volumen se oiría lo que quedaba del golpe. En la cuenta, en cambio, no se
            // bajó nada: ahí el último golpe suena entero.
            self.click.silence();
            self.voice.silence();
        }
        (self.told, self.announced, self.hinted) = (None, None, None);
        self.phase = Phase::Stopped;
        (self.position, self.entry) = (position, position);
        self.fading = false;
        self.ending = Ramp::at(1.0);
        self.next = None;
        self.arm(position, Start::Held, When::Now, false);
        if let Some(count_in) = count_in {
            self.play(count_in);
        }
    }

    /// Dispara el click si en este cuadro hay un golpe.
    fn tick(&mut self) {
        // Al empezar a tocar, lo que se estaba probando se termina.
        self.trial = self.trial.filter(|(at, end)| at < end && self.is_still());
        if let Some((at, _)) = self.trial {
            if let Some((frame, stroke)) = self.stroke.filter(|(frame, _)| *frame <= at) {
                self.click.trigger(stroke);
                self.stroke = self.song.stroke_from(frame + 1, self.click.marking);
            }
        }
        match (self.phase, self.next) {
            // En la cuenta van todos los golpes, aunque después suene uno de cada tantos: si no, no se
            // sabría a qué velocidad entrar.
            (Phase::CountIn, Some(Next { start: Start::In(lead), .. })) => {
                let Pulse { interval, per_bar } = self.pulse;
                let gone = self.pulse.gone(lead);
                if gone == 0 {
                    let first = lead / interval % per_bar == 0;
                    self.click.trigger(if first { Stroke::First } else { Stroke::Beat });
                } else if self.click.marking.middles(interval).any(|at| at == gone) {
                    self.click.trigger(Stroke::Between);
                }
            }
            // Durante el fundido manda el plato que entra, y su golpe suena al llegar.
            (Phase::Playing, _) if !self.fading => {
                while let Some((frame, stroke)) = self.stroke.filter(|(at, _)| *at <= self.position)
                {
                    if !self.is_hushed() {
                        self.click.trigger(stroke);
                    }
                    self.stroke = self.stroke_from(frame + 1);
                }
            }
            _ => {}
        }
    }

    /// El próximo golpe del click, desde `from`. En la cuenta van todos, aunque después suene uno de cada tantos.
    fn stroke_from(&self, from: i64) -> Option<(i64, Stroke)> {
        let marking = self.click.marking;
        let entry = self.entry - self.fade() / 2;
        if self.still_counting() && from < entry {
            let counted = self.song.stroke_from(from, Marking { every: 1, ..marking });
            return counted
                .filter(|(at, _)| *at < entry)
                .or_else(|| self.song.stroke_from(entry, marking));
        }
        self.song.stroke_from(from, marking)
    }

    /// En cada golpe del último compás, la voz dice qué parte viene o por cuánto va la cuenta.
    fn tell(&mut self) {
        let Some((beat, count, target)) = self.counting_down() else { return };
        if self.told.replace(beat) == Some(beat) {
            return;
        }
        let telling = self.told_apart(target).unwrap_or(self.telling);
        if telling == Telling::Nothing {
            return;
        }
        self.hint(count, target);
        let cue = match count.cue(self.rate) {
            // La cuenta puede durar más que lo que se avisa tocando: el nombre va al empezar.
            Cue::Nothing if self.is_counting_in() => Cue::Name,
            Cue::Nothing => return,
            cue => cue,
        };
        if self.announced != Some(target) {
            let name = self.song.section_at(target).and_then(|at| self.song.sections[at].name);
            // Si lo piden sobre la hora, se lo dice mientras entre casi todo.
            let room = count.left * count.interval;
            if let Some(name) = name.filter(|name| self.voice.length(*name) * 2 <= room * 3) {
                self.announced = Some(target);
                return self.voice.say(name);
            }
        }
        if let (Cue::Number(number), Telling::Count) = (cue, telling) {
            self.voice.count(number);
        }
    }

    /// La indicación de la parte que viene va antes que el nombre, si entra entera: después ya empieza la cuenta.
    fn hint(&mut self, count: Count, target: i64) {
        let Some(spare) = count.spare(self.rate).filter(|_| !self.is_counting_in()) else { return };
        let part = self.song.section_at(target).map(|at| self.song.sections[at]);
        let Some(word) = part.and_then(|part| part.hint) else { return };
        if self.hinted != Some(target) && self.voice.length(word) <= spare * count.interval {
            self.hinted = Some(target);
            self.voice.say(word);
        }
    }

    /// Cómo eligieron que se anuncie esa parte, si no va como las demás.
    fn told_apart(&self, target: i64) -> Option<Telling> {
        let part = self.song.section_at(target).filter(|_| self.shaded)?;
        self.song.sections[part].tell
    }

    /// Está contando para entrar, con la banda subiendo o sin nada.
    fn is_counting_in(&self) -> bool {
        self.phase == Phase::CountIn || self.is_swelling()
    }

    /// En la cuenta, y con la banda ya sonando, eligieron otra parte: cuánto falta para entrar en ella, y por dónde.
    fn redirected(&self) -> Option<(i64, i64)> {
        match self.next.filter(|next| !next.looped && self.still_counting())? {
            Next { target, start: Start::In(lead), .. } => Some((lead, target)),
            _ => None,
        }
    }

    /// La banda ya se oye, debajo de la cuenta.
    fn is_swelling(&self) -> bool {
        self.swelling && self.still_counting()
    }

    /// El golpe que la voz ya tiene que empezar a decir, cuánto falta desde él para entrar en otra parte, y en
    /// qué cuadro se entra.
    fn counting_down(&self) -> Option<(i64, Count, i64)> {
        let (left, target) = self.coming()?;
        let lead = self.voice.lead();
        if self.is_counting_in() {
            let Pulse { interval, per_bar } = self.pulse;
            let beats = (left - lead + interval - 1).div_euclid(interval);
            let count = Count { left: beats, interval, per_bar: per_bar.max(1) };
            return (beats > 0).then_some((-beats, count, target));
        }
        let beat = self.song.beat_before(self.position + lead)?;
        let Pulse { interval, per_bar } = self.song.pulse_at(beat)?;
        // Entrando por el medio de un golpe, ese ya pasó.
        let late = self.position - beat > self.fade();
        let beats = (self.position + left - beat + interval / 2).div_euclid(interval);
        let count = Count { left: beats, interval, per_bar: per_bar.max(1) };
        (!late).then_some((beat, count, target))
    }

    /// Cuadros hasta que la voz tenga que decir algo más.
    fn next_word(&self) -> Option<i64> {
        let (left, _) = self.coming()?;
        let lead = self.voice.lead();
        let wait = if self.is_counting_in() {
            (left - lead - 1).rem_euclid(self.pulse.interval) + 1
        } else {
            self.song.beat_after(self.position + lead)? - lead - self.position
        };
        Some(wait).filter(|wait| *wait > 0)
    }

    /// Cuántos cuadros faltan para entrar en otra parte, y por dónde se entra. Nada si no hace falta avisarlo.
    fn coming(&self) -> Option<(i64, i64)> {
        if !self.voice.can_talk() || self.phase == Phase::Stopped || self.rest.is_some() {
            return None;
        }
        // Lo que da vueltas solo, y lo que se repite sin la banda para orar o hablar, no se anuncia.
        if !self.is_entering() && self.is_resting() && self.next.is_some_and(|next| next.looped) {
            return None;
        }
        let (left, target) = self.ahead()?;
        let part = self.song.section_at(target).map(|at| self.song.sections[at]);
        let over = target >= self.song.length || part.is_some_and(|part| part.tail);
        let own = !self.is_swelling() && self.told_apart(target) != Some(Telling::Name);
        if over || (own && self.has_cues() && self.is_on_tape(left, target)) {
            return None;
        }
        Some((left, target))
    }

    /// Por dónde sigue la música, y cuántos cuadros faltan: un salto, otra vuelta o la parte de al lado.
    fn ahead(&self) -> Option<(i64, i64)> {
        match self.next {
            _ if self.redirected().is_some() => self.redirected(),
            _ if self.is_entering() => Some((self.entry - self.position, self.entry)),
            Some(Next { target, start: Start::In(lead), .. }) => Some((lead, target)),
            Some(_) => None,
            None => {
                let end = self.song.section_range(self.song.section_at(self.position)?)?.end;
                Some((end - self.position, end))
            }
        }
    }

    /// Ya suena lo que se adelanta de una parte, pero todavía no se entró.
    fn is_entering(&self) -> bool {
        self.phase == Phase::Playing && self.position < self.entry
    }

    /// Alguna pista es una voz que anuncia las partes.
    fn has_cues(&self) -> bool {
        self.roles.contains(&Role::Cues)
    }

    /// Lo próximo que hay que decir ya lo dice la voz grabada.
    fn is_on_tape(&self, left: i64, target: i64) -> bool {
        // Lo que se adelanta de una parte se grabó encima de su propia cuenta.
        let early = match self.next {
            _ if self.is_entering() => left,
            Some(next) if !next.swell => next.early,
            _ => 0,
        };
        left <= early + self.voice.lead() || self.goes_on(left, target)
    }

    /// Llegar a `target` dentro de `left` cuadros es seguir de largo, como en la grabación.
    fn goes_on(&self, left: i64, target: i64) -> bool {
        let flows = |at: usize| self.song.sections[at].flows;
        self.phase == Phase::Playing
            && self.position + left == target
            && self.song.section_at(target - 1).is_some_and(flows)
    }

    /// La voz grabada está por anunciar una parte que no es la que viene, o una que va de otra manera.
    fn is_misled(&self) -> bool {
        if self.is_swelling() || (self.fading && self.next.is_some_and(|next| next.swell)) {
            return true;
        }
        if self.phase != Phase::Playing || self.is_entering() || !self.has_cues() {
            return false;
        }
        let right = self.ahead().is_some_and(|(left, target)| {
            let own = matches!(self.told_apart(target), None | Some(Telling::Count));
            own && self.goes_on(left, target)
        });
        !right && self.taped_cue().is_some_and(|(from, _)| self.position >= from)
    }

    /// Entre qué cuadros la voz grabada puede estar anunciando la parte que venía después de esta.
    fn taped_cue(&self) -> Option<(i64, i64)> {
        let end = self.song.section_range(self.song.section_at(self.position)?)?.end;
        let Pulse { interval, per_bar } = self.song.pulse_at(end - 1)?;
        // A veces avisa con dos compases, y empieza un poco antes del uno.
        Some((end - 2 * per_bar * interval - interval / 2, end))
    }

    fn is_resting(&self) -> bool {
        let here = self.looping.and_then(|section| self.song.sections.get(section));
        here.is_some_and(|section| section.hold) || self.band.target() == 0.0
    }

    fn start_from(&self, earliest: i64, when: When) -> Start {
        match self.song.boundary(self.place(), earliest, when) {
            Some(frame) => Start::In(frame - self.position),
            None => Start::Ready,
        }
    }

    /// No suena nada, ni está por sonar.
    fn is_still(&self) -> bool {
        self.phase == Phase::Stopped && !self.fading
    }

    /// Una parte sin click se queda callada hasta el último compás antes de salir.
    fn is_hushed(&self) -> bool {
        let place = self.place();
        let quiet =
            self.song.section_at(place).is_some_and(|section| self.song.sections[section].quiet);
        quiet
            && self.leaving().zip(self.song.pulse_at(self.position)).is_none_or(|(left, pulse)| {
                // El margen es por los tempos que no caen en cuadros enteros.
                left > pulse.interval * pulse.per_bar + self.fade()
            })
    }

    /// Cuadros que faltan para dejar la parte en la que se está. Nada si se queda dando vueltas.
    fn leaving(&self) -> Option<i64> {
        match self.next {
            Some(next) if next.looped => None,
            Some(next) => next.takeover(),
            None => {
                let range = self.song.section_range(self.song.section_at(self.place())?)?;
                Some(range.end - self.position)
            }
        }
    }

    fn is_inside(&self, section: usize) -> bool {
        self.song.section_range(section).is_some_and(|range| range.contains(&self.place()))
    }

    fn raise_band(&mut self) {
        self.band.go(1.0, self.curve.len());
        self.away = None;
    }

    /// El salto que alguien pidió y todavía no se hizo.
    fn asked(&self) -> Option<(i64, When)> {
        let sounding = self.phase == Phase::Playing && !self.still_counting();
        let next = self.next.filter(|next| sounding && !next.looped)?;
        Some((next.target, next.when))
    }

    /// Por dónde va, o por dónde va a entrar si eso es lo que se pidió.
    fn destination(&self) -> i64 {
        match self.rest {
            Some(Rest::Enter { target, .. }) => target,
            _ => self.place(),
        }
    }

    /// Por dónde va en la canción como se grabó. En la cuenta, lo que falta para entrar. Nada si está parada, o en
    /// una parte que no está grabada.
    fn recorded(&self) -> Option<i64> {
        let left = match (self.phase, self.next) {
            (Phase::CountIn, Some(Next { start: Start::In(lead), .. })) => lead,
            (Phase::Playing, _) => 0,
            _ => return None,
        };
        let section = self.song.sections.get(self.song.section_at(self.place())?)?;
        Some(section.from? + self.position - left - section.start)
    }

    /// Cuadro que dice en qué parte de la canción estamos.
    fn place(&self) -> i64 {
        self.position.max(self.entry)
    }

    /// El último cuadro por el que se puede entrar.
    fn last(&self) -> i64 {
        (self.song.length - 1).max(0)
    }

    /// Ya suena lo que se adelanta de la primera parte, pero la cuenta no terminó.
    fn still_counting(&self) -> bool {
        self.phase == Phase::Playing && self.counted && self.position < self.entry
    }

    fn takeover(&self) -> Option<i64> {
        self.next.and_then(|next| next.takeover())
    }

    fn fade(&self) -> i64 {
        self.curve.len() as i64
    }

    /// Lo que tarda una pista en pasar de cómo se oía en una parte a cómo se oye en la otra. Más corto, a un
    /// platillo que venía sonando se le notaría el corte.
    fn shift(&self) -> i64 {
        self.fade() * 5
    }
}

/// Le aplica un volumen, cuadro por cuadro, a un tramo de cada canal.
fn turn(out: &mut [f32], stride: usize, at: usize, frames: usize, gains: Option<&[f32]>) {
    let Some(gains) = gains else { return };
    for channel in out.chunks_exact_mut(stride) {
        for (sample, gain) in channel[at..at + frames].iter_mut().zip(gains) {
            *sample *= gain;
        }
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
