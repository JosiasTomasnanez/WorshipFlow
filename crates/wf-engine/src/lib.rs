//! El motor que suena en vivo.
//!
//! Corre en el hilo de audio, que en un navegador pide 128 cuadros cada 3 milisegundos. Si tarda
//! de más, se escucha un corte. Por eso [`Engine::process`] no reserva memoria, no espera a nadie
//! y no lee archivos: consume lo que otro hilo le deja preparado a través de [`Feed`].
//!
//! Para que un salto no se note hay dos platos, como los de un DJ. Mientras uno suena, el otro se
//! prepara en el punto de destino, y en el compás pedido se pasa de uno al otro.

mod click;
mod engine;
mod limiter;
mod mixer;
mod song;
mod timecode;
mod voice;

pub use click::{Marking, Sound};
pub use engine::{Engine, Feed, Pending, Phase, Rest, Status, DECKS, READY_FRAMES};
pub use limiter::Limiter;
pub use mixer::{Role, Route};
pub use song::{Beat, Section, Song, When};
pub use timecode::Pace;
pub use voice::{Speech, Telling};
