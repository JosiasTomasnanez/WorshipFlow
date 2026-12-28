use wf_band::sounds::Sounds;

/// Los instrumentos que usa la app. Los arma `scripts/build-instruments.mjs`, porque en el repositorio no se
/// guarda audio.
pub fn recorded() -> Sounds {
    let path =
        concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/web/src/audio/wasm/instruments.bin");
    let package = std::fs::read(path).unwrap_or_else(|_| {
        panic!("faltan los instrumentos: `node scripts/build-instruments.mjs`")
    });
    Sounds::open(package).unwrap()
}
