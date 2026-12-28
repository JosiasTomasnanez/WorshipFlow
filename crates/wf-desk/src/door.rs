//! Espera a los que llegan, y atiende a cada uno en su propio hilo.

use std::io::{self, BufReader};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Lo que se espera a que uno diga algo. Los que miran preguntan la hora seguido.
const PATIENCE: Duration = Duration::from_secs(20);

pub struct Door {
    port: u16,
    closed: Arc<AtomicBool>,
    waiting: Option<JoinHandle<()>>,
}

impl Door {
    /// Abre en esa dirección, y a cada uno que llega se lo pasa a `attend`. No atiende a más de `most` a la vez.
    pub fn open(
        address: SocketAddr,
        most: usize,
        attend: impl Fn(TcpStream, BufReader<TcpStream>) + Send + Sync + 'static,
    ) -> io::Result<Self> {
        let listener = TcpListener::bind(address)?;
        let port = listener.local_addr()?.port();
        let closed = Arc::new(AtomicBool::new(false));
        let done = Arc::clone(&closed);
        let attend = Arc::new(attend);
        let inside = Arc::new(AtomicUsize::new(0));
        let waiting = thread::Builder::new().spawn(move || {
            for socket in listener.incoming() {
                if done.load(Ordering::SeqCst) {
                    break;
                }
                // Se fue antes de que lo atendieran.
                let Ok(socket) = socket else { continue };
                let place = Place::take(&inside);
                if inside.load(Ordering::SeqCst) > most {
                    continue;
                }
                let attend = Arc::clone(&attend);
                // Sin lugar para otro hilo se lo corta, y siguen los que están.
                let _ = thread::Builder::new().spawn(move || {
                    let _place = place;
                    if let Ok(from) = prepare(&socket) {
                        attend(socket, from);
                    }
                });
            }
        })?;
        Ok(Self { port, closed, waiting: Some(waiting) })
    }

    pub fn port(&self) -> u16 {
        self.port
    }
}

fn prepare(socket: &TcpStream) -> io::Result<BufReader<TcpStream>> {
    socket.set_nodelay(true)?;
    socket.set_read_timeout(Some(PATIENCE))?;
    Ok(BufReader::new(socket.try_clone()?))
}

/// Deja de recibir, y no vuelve hasta que el puerto quedó libre.
impl Drop for Door {
    fn drop(&mut self) {
        self.closed.store(true, Ordering::SeqCst);
        // Está esperando a alguien: esto lo despierta.
        let woken = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port)).is_ok();
        if let Some(waiting) = self.waiting.take().filter(|_| woken) {
            let _ = waiting.join();
        }
    }
}

/// El lugar que ocupa cada uno. Lo devuelve al irse, pase lo que pase.
struct Place(Arc<AtomicUsize>);

impl Place {
    fn take(inside: &Arc<AtomicUsize>) -> Self {
        inside.fetch_add(1, Ordering::SeqCst);
        Self(Arc::clone(inside))
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}
