//! Leer y guardar pistas desde un hilo aparte del navegador.
//!
//! Los archivos y la memoria compartida son del lado de JavaScript: acá llegan como números. Del
//! otro lado está `apps/web/src/audio/media-host.ts`, y los dos se cambian juntos.

mod intake;

use std::cell::RefCell;
use std::io;
use std::sync::Arc;

use wf_decode::{DecodeError, Source};
use wf_demo::{Demo, SAMPLE_RATE};
use wf_encode::{FlacWriter, Sink};
use wf_feeder::{Cut, Feeder, Order, Rings};

// Los tamaños y lugares van como `f64`, que llega exacto hasta archivos de miles de terabytes.
#[link(wasm_import_module = "files")]
extern "C" {
    fn size(file: u32) -> f64;
    fn read(file: u32, at: f64, to: *mut u8, bytes: u32) -> i32;
    fn write(file: u32, at: f64, from: *const u8, bytes: u32) -> i32;
}

#[link(wasm_import_module = "rings")]
extern "C" {
    fn capacity() -> u32;
    fn wanted(deck: u32) -> u32;
    fn origin(deck: u32) -> i32;
    fn consumed(deck: u32) -> u32;
    fn store(deck: u32, stem: u32, at: u32, from: *const f32, samples: u32);
    fn publish(deck: u32, generation: u32, filled: u32);
}

struct File(u32);

impl Source for File {
    fn len(&self) -> u64 {
        unsafe { size(self.0) as u64 }
    }

    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize> {
        let got = unsafe { read(self.0, offset as f64, buf.as_mut_ptr(), buf.len() as u32) };
        usize::try_from(got).map_err(|_| io::Error::other("no se pudo leer"))
    }
}

impl Sink for File {
    fn write_at(&mut self, offset: u64, bytes: &[u8]) -> io::Result<()> {
        let put = unsafe { write(self.0, offset as f64, bytes.as_ptr(), bytes.len() as u32) };
        if put == bytes.len() as i32 {
            Ok(())
        } else {
            Err(io::Error::other("no se pudo guardar"))
        }
    }
}

struct Shared;

impl Rings for Shared {
    fn capacity(&self) -> u64 {
        u64::from(unsafe { capacity() })
    }

    fn wanted(&self, deck: usize) -> (u32, i64) {
        // El número de pedido se escribe último, así que primero se lee ese.
        let generation = unsafe { wanted(deck as u32) };
        (generation, i64::from(unsafe { origin(deck as u32) }))
    }

    fn consumed(&self, deck: usize) -> u64 {
        u64::from(unsafe { consumed(deck as u32) })
    }

    fn write(&mut self, deck: usize, stem: usize, at: u64, samples: &[f32]) {
        let (from, count) = (samples.as_ptr(), samples.len() as u32);
        unsafe { store(deck as u32, stem as u32, at as u32, from, count) }
    }

    fn publish(&mut self, deck: usize, generation: u32, filled: u64) {
        unsafe { publish(deck as u32, generation, filled as u32) }
    }
}

thread_local! {
    static ORDER: RefCell<Vec<i32>> = const { RefCell::new(Vec::new()) };
    static FEEDER: RefCell<Option<Feeder>> = const { RefCell::new(None) };
    static DEMO: RefCell<Option<Demo>> = const { RefCell::new(None) };
}

/// Reserva lugar para escribir en qué orden se toca, antes de llamar a [`open`]. Van de a pares: entre qué
/// cuadros se termina de apagar, cuántos apagones más hay (y un cero), dónde es cada uno, y los cortes.
#[no_mangle]
pub extern "C" fn order(count: u32) -> *mut i32 {
    ORDER.with_borrow_mut(|order| {
        *order = vec![0; count as usize];
        order.as_mut_ptr()
    })
}

fn chosen_order() -> Order {
    let numbers: Vec<i64> = ORDER.take().into_iter().map(i64::from).collect();
    let mut pairs = numbers.chunks_exact(2).map(|pair| (pair[0], pair[1]));
    let (Some((start, end)), Some((count, _))) = (pairs.next(), pairs.next()) else {
        return Order::default();
    };
    let fades = pairs.by_ref().take(count.max(0) as usize).map(|(start, end)| start..end).collect();
    let cuts = pairs.map(|(at, from)| Cut { at, from }).collect();
    Order::new(cuts, fades, start..end)
}

/// Abre las pistas `0..count`. Devuelve 0 si salió bien; si no, el número de la primera que falló
/// (contando desde 1) por diez, más el motivo. Una que quedó a medio guardar cuenta como dañada: es
/// mejor conseguirla de nuevo que enterarse a mitad de la canción. Con `anyway` no falla: las que no
/// sirvan van en silencio, porque no hay de dónde conseguirlas de nuevo.
#[no_mangle]
pub extern "C" fn open(count: u32, anyway: u32) -> u32 {
    const DAMAGED: u32 = 2;
    let failure = |stem: usize, reason: u32| (stem as u32 + 1) * 10 + reason;
    let sources = (0..count).map(|file| Arc::new(File(file)) as Arc<dyn Source>).collect();
    if anyway > 0 {
        FEEDER.set(Some(Feeder::open_what_works(sources, chosen_order())));
        return 0;
    }
    match Feeder::open(sources, chosen_order()) {
        Ok(feeder) => match feeder.first_broken() {
            Some(stem) => failure(stem, DAMAGED),
            None => {
                FEEDER.set(Some(feeder));
                0
            }
        },
        Err((stem, DecodeError::Unsupported)) => failure(stem, 1),
        Err((stem, DecodeError::Damaged(_))) => failure(stem, DAMAGED),
        Err((stem, DecodeError::Io(_))) => failure(stem, 3),
    }
}

/// Prepara un poco más de audio. Devuelve 0 cuando ya no hace falta más.
#[no_mangle]
pub extern "C" fn step() -> u32 {
    FEEDER.with_borrow_mut(|feeder| {
        feeder.as_mut().is_some_and(|feeder| feeder.step(&mut Shared)).into()
    })
}

/// Si una pista dejó de poder leerse en algún momento.
#[no_mangle]
pub extern "C" fn stem_failed(stem: u32) -> u32 {
    FEEDER.with_borrow(|feeder| {
        feeder.as_ref().is_some_and(|feeder| feeder.stem_failed(stem as usize)).into()
    })
}

/// Genera una pista de la canción de ejemplo y la guarda en el archivo 0. Devuelve su duración en
/// cuadros, o 0 si no se pudo guardar.
#[no_mangle]
pub extern "C" fn render_demo(stem: u32, short: u32) -> u32 {
    DEMO.with_borrow_mut(|demo| {
        let demo = demo.get_or_insert_with(|| Demo::new(short != 0));
        let samples = demo.render(stem as usize);
        let saved = FlacWriter::new(File(0), SAMPLE_RATE, 2, 16, demo.length() as u64)
            .and_then(|mut writer| writer.write(&samples).and_then(|()| writer.finish()));
        saved.map_or(0, |_| demo.length() as u32)
    })
}
