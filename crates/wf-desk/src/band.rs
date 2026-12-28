//! Les muestra una página a los demás equipos del wifi, y lleva los mensajes entre ellos y el que dirige. No entiende
//! lo que se dicen: quién entra y qué puede hacer lo decide `apps/web/src/band/host.ts`. Es lo mismo que hace
//! `Band.java` en la app de Android.

use std::collections::HashMap;
use std::io::{self, BufReader, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use crate::door::Door;
use crate::http::{answer, kind_of, refuse, Request};
use crate::nearby::Beacon;
use crate::pages::Pages;
use crate::socket::{Limits, Peer};

/// Muchos más de los que entran en una banda.
const MOST: usize = 60;
const LIMITS: Limits = Limits { waiting: 64, longest: 16_384 };
const PAGE: &str = "banda.html";

/// Nunca se repite un número, aunque se deje de compartir y se empiece de nuevo.
static LAST: AtomicU32 = AtomicU32::new(0);

/// Se entera de lo que pasa con cada equipo, que es un número: `joined 3 4821`, `said 3 {…}` o `left 3 `. Lo llaman
/// desde varios hilos.
pub type Ear = dyn Fn(&str) + Send + Sync;

type Peers = Mutex<HashMap<u32, Arc<Peer>>>;

fn open(peers: &Peers) -> MutexGuard<'_, HashMap<u32, Arc<Peer>>> {
    peers.lock().unwrap_or_else(PoisonError::into_inner)
}

pub struct Band {
    /// `None` recién al dejar de compartir.
    door: Option<Door>,
    /// `None` si no se pudo: los demás escriben la dirección.
    _beacon: Option<Beacon>,
    peers: Arc<Peers>,
}

impl Band {
    /// En ese puerto, o si otra app lo está usando, en alguno de los que siguen.
    pub fn new(pages: &Arc<Pages>, ear: &Arc<Ear>, favorite: u16) -> io::Result<Self> {
        let peers = Arc::new(Peers::default());
        let mut busy = None;
        // El último es el que dé el sistema: alguno siempre hay.
        for port in [favorite, favorite + 1, favorite + 2, 0] {
            let (pages, ear, inside) = (Arc::clone(pages), Arc::clone(ear), Arc::clone(&peers));
            let attend = move |socket: TcpStream, mut from: BufReader<TcpStream>| {
                // Si algo falla es porque se fue.
                let _ = attend(&socket, &mut from, &pages, &ear, &inside);
            };
            match Door::open((Ipv4Addr::UNSPECIFIED, port).into(), MOST, attend) {
                Ok(door) => {
                    let _beacon = Beacon::new(favorite, door.port()).ok();
                    return Ok(Self { door: Some(door), _beacon, peers });
                }
                Err(taken) => busy = Some(taken),
            }
        }
        Err(busy.unwrap_or_else(|| io::ErrorKind::AddrInUse.into()))
    }

    pub fn port(&self) -> u16 {
        self.door.as_ref().map_or(0, Door::port)
    }

    /// Le manda algo. Si ya se fue, no pasa nada.
    pub fn send(&self, who: u32, message: &str) {
        if let Some(peer) = open(&self.peers).get(&who) {
            peer.send(message);
        }
    }

    pub fn drop_with(&self, who: u32, code: u16) {
        if let Some(peer) = open(&self.peers).get(&who) {
            peer.drop_with(code);
        }
    }
}

impl Drop for Band {
    fn drop(&mut self) {
        // Primero que no entre nadie más.
        self.door = None;
        for peer in open(&self.peers).values() {
            peer.hang_up();
        }
    }
}

fn attend(
    socket: &TcpStream,
    from: &mut BufReader<TcpStream>,
    pages: &Pages,
    ear: &Arc<Ear>,
    peers: &Peers,
) -> io::Result<()> {
    let Some(request) = Request::read(from)? else {
        return Ok(());
    };
    let mut out = socket;
    if request.method != "GET" || !has_numbers(request.header("host")) {
        return out.write_all(&refuse(403));
    }
    if request.wants_socket() {
        // Otra página, abierta en ese mismo equipo, no puede entrar por él.
        return if request.is_own() || request.is_app() {
            join(&request, socket, from, ear, peers)
        } else {
            out.write_all(&refuse(403))
        };
    }
    let file = request.file(PAGE).filter(|name| *name != "index.html");
    let Some((name, content)) = file.and_then(|name| Some((name, pages.read(name)?))) else {
        return out.write_all(&refuse(404));
    };
    // Los de `assets` llevan en el nombre qué versión son.
    let keep = if name.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-store"
    };
    out.write_all(&answer(200, kind_of(name), &content, [("Cache-Control", keep)]))
}

fn join(
    request: &Request,
    socket: &TcpStream,
    from: &mut BufReader<TcpStream>,
    ear: &Arc<Ear>,
    peers: &Peers,
) -> io::Result<()> {
    let peer = Arc::new(Peer::welcome(request, socket, LIMITS)?);
    let who = LAST.fetch_add(1, Ordering::SeqCst) + 1;
    open(peers).insert(who, Arc::clone(&peer));
    ear(&format!("joined {who} {}", request.query));
    peer.listen(from, |message| ear(&format!("said {who} {message}")));
    open(peers).remove(&who);
    ear(&format!("left {who} "));
    Ok(())
}

/// Una dirección con números. Con un nombre, podría ser una página de internet que se hace pasar.
fn has_numbers(host: &str) -> bool {
    let (name, port) = host.split_once(':').unwrap_or((host, "0"));
    (name == "localhost" || name.parse::<Ipv4Addr>().is_ok()) && port.parse::<u16>().is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_answers_to_an_address_with_numbers() {
        for host in ["192.168.0.12:7070", "localhost:7070", "10.0.0.2"] {
            assert!(has_numbers(host), "{host}");
        }
        for host in ["", "ejemplo.com", "192.168.0.12.ejemplo.com:7070", "localhost:x", "uno:7070"]
        {
            assert!(!has_numbers(host), "{host}");
        }
    }
}
