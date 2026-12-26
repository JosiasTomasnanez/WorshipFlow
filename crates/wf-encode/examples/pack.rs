//! Comprime en FLAC lo que llega por la entrada: muestras de 32 bits con coma, de un solo canal. Va más despacio que
//! `FlacWriter` y ocupa menos. Lo usa `scripts/build-voice.mjs`.
use std::io::{self, Read, Write};

use flacenc::bitsink::ByteSink;
use flacenc::component::BitRepr;
use flacenc::config;
use flacenc::error::Verify;
use flacenc::source::MemSource;

fn main() {
    let rate: usize = std::env::args().nth(1).and_then(|rate| rate.parse().ok()).expect("cuadros");
    let mut raw = Vec::new();
    io::stdin().read_to_end(&mut raw).expect("la entrada");
    let samples: Vec<i32> = raw
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
        .map(|sample| (sample * 32768.0).round().clamp(-32768.0, 32767.0) as i32)
        .collect();
    let config = config::Encoder::default().into_verified().expect("la configuración de fábrica");
    let source = MemSource::from_samples(&samples, 1, 16, rate);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size)
        .expect("se comprime");
    let mut bytes = ByteSink::new();
    stream.write(&mut bytes).expect("se escribe");
    io::stdout().write_all(bytes.as_slice()).expect("la salida");
}
