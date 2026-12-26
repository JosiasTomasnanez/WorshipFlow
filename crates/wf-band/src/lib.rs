//! Toca una canción a partir de sus acordes, para quien no tiene las pistas.
//!
//! De la canción se sabe el tempo, el compás, los acordes de cada parte y con cuánta fuerza va cada una.
//! De ahí sale lo que toca cada músico ([`players`]), que se hace sonar con notas grabadas ([`sounds`]).

mod band;
pub mod chord;
pub mod effects;
pub mod loudness;
pub mod players;
pub mod sampler;
pub mod score;
pub mod sounds;

pub use band::{play, Track};

pub const SAMPLE_RATE: u32 = 44_100;
