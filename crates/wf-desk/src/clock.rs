//! La hora que comparten todos. No salta aunque la compu cambie la suya.

use std::sync::OnceLock;
use std::time::Instant;

static START: OnceLock<Instant> = OnceLock::new();

/// En milisegundos, desde que se abrió el programa.
pub fn now() -> f64 {
    START.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.0
}
