//! La app de esta compu. Se la muestra solo a ella misma, y hace lo que le pide: lo que un navegador no puede.

use std::io::{self, BufReader, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;

use crate::addresses;
use crate::band::{Band, Ear};
use crate::door::Door;
use crate::http::{answer, kind_of, refuse, Request};
use crate::nearby;
use crate::pages::{Pages, Rule};
use crate::socket::{Limits, Peer};

/// Por acá le habla la página, y con esto otra copia del programa sabe que ya está abierto.
pub const LINE: &str = "/desk";
pub const NAME: &str = "WorshipFlow";
/// Y con esto, que además se ve.
const SEEN: &str = "WorshipFlow, a la vista";
const PAGE: &str = "index.html";
/// Con este número se despide a la página de antes, si se abrió en otra ventana.
const REPLACED: u16 = 4000;
/// Un navegador pide varias cosas a la vez, y son todas de esta compu.
const MOST: usize = 200;
/// Cada toque de cada músico es un mensaje para la página. Ella manda canciones enteras, con su letra y sus ondas.
const LIMITS: Limits = Limits { waiting: 1024, longest: 64 * 1024 * 1024 };

pub struct App {
    door: Door,
    desk: Arc<Desk>,
}

/// Lo que hay entre la página y la banda.
struct Desk {
    pages: Arc<Pages>,
    headers: Vec<Rule>,
    page: Mutex<Option<(u32, Arc<Peer>)>>,
    count: AtomicU32,
    band: Mutex<Option<Band>>,
    favorite: u16,
}

fn lock<T>(one: &Mutex<T>) -> MutexGuard<'_, T> {
    one.lock().unwrap_or_else(PoisonError::into_inner)
}

impl App {
    /// `band` es el puerto preferido para los demás equipos.
    pub fn new(pages: Pages, port: u16, band: u16) -> io::Result<Self> {
        let desk = Arc::new(Desk {
            headers: pages.headers(),
            pages: Arc::new(pages),
            page: Mutex::default(),
            count: AtomicU32::new(0),
            band: Mutex::default(),
            favorite: band,
        });
        let own = Arc::clone(&desk);
        let attend = move |socket: TcpStream, mut from: BufReader<TcpStream>| {
            // Si algo falla es porque se fue.
            let _ = Desk::attend(&own, &socket, &mut from);
        };
        let door = Door::open((Ipv4Addr::LOCALHOST, port).into(), MOST, attend)?;
        Ok(Self { door, desk })
    }

    pub fn port(&self) -> u16 {
        self.door.port()
    }

    /// La página está abierta.
    pub fn is_seen(&self) -> bool {
        self.desk.is_seen()
    }
}

impl Desk {
    fn is_seen(&self) -> bool {
        lock(&self.page).is_some()
    }

    fn attend(
        self: &Arc<Self>,
        socket: &TcpStream,
        from: &mut BufReader<TcpStream>,
    ) -> io::Result<()> {
        let Some(request) = Request::read(from)? else {
            return Ok(());
        };
        let mut out = socket;
        // Con otro nombre, podría ser una página de internet que apunta para acá.
        let name = request.header("host").split(':').next();
        let here = matches!(name, Some("localhost" | "127.0.0.1"));
        if request.method != "GET" || !here {
            return out.write_all(&refuse(403));
        }
        if request.path == LINE {
            return match (request.wants_socket(), request.is_own()) {
                (true, true) => self.talk(&request, socket, from),
                (true, false) => out.write_all(&refuse(403)),
                _ => {
                    let state = if self.is_seen() { SEEN } else { NAME };
                    out.write_all(&answer(200, "text/plain", state.as_bytes(), []))
                }
            };
        }
        let file = request.file(PAGE);
        let Some((name, content)) = file.and_then(|name| Some((name, self.pages.read(name)?)))
        else {
            return out.write_all(&refuse(404));
        };
        // Al cambiar de versión el programa, la página tiene que ser la suya: no se guarda.
        let fresh = !name.starts_with("assets/");
        let known = self.headers.iter().filter(|rule| {
            let policy = rule.name == "Content-Security-Policy";
            rule.covers(&request.path) && !policy && !(fresh && rule.name == "Cache-Control")
        });
        let headers = known
            .map(|rule| (rule.name.as_str(), rule.value.as_str()))
            .chain(fresh.then_some(("Cache-Control", "no-store")));
        out.write_all(&answer(200, kind_of(name), &content, headers))
    }

    /// Desde acá la página pide cosas, un renglón por cada una, y se entera de lo que pasa con cada equipo.
    fn talk(
        self: &Arc<Self>,
        request: &Request,
        socket: &TcpStream,
        from: &mut BufReader<TcpStream>,
    ) -> io::Result<()> {
        // Si se cierra, el sistema avisa: no hay red en el medio. Y a una ventana tapada, el navegador puede dejarla hablar
        // una vez por minuto.
        socket.set_read_timeout(None)?;
        let peer = Arc::new(Peer::welcome(request, socket, LIMITS)?);
        let own = self.count.fetch_add(1, Ordering::SeqCst);
        if let Some((_, before)) = lock(&self.page).replace((own, Arc::clone(&peer))) {
            before.drop_with(REPLACED);
        }
        peer.listen(from, |order| self.obey(order, &peer));
        lock(&self.page).take_if(|(now, _)| *now == own);
        Ok(())
    }

    fn obey(self: &Arc<Self>, order: &str, page: &Arc<Peer>) {
        let mut words = order.splitn(3, ' ');
        let what = words.next().unwrap_or("");
        let who = words.next().and_then(|word| word.parse().ok());
        let rest = words.next().unwrap_or("");
        match (what, who) {
            ("open", _) => {
                let port = self.share();
                page.send(&format!("opened {port} {}", addresses::all().join(" ")));
            }
            ("close", _) => *lock(&self.band) = None,
            ("addresses", _) => page.send(&format!("addresses {}", addresses::all().join(" "))),
            ("find", _) => {
                // Lleva un rato, y mientras tanto la página puede pedir otras cosas.
                let (page, favorite) = (Arc::clone(page), self.favorite);
                thread::spawn(move || {
                    page.send(&format!("found {}", nearby::find(favorite).join(" ")));
                });
            }
            ("send", Some(who)) => {
                if let Some(band) = &*lock(&self.band) {
                    band.send(who, rest);
                }
            }
            ("drop", Some(who)) => {
                if let (Some(band), Ok(code)) = (&*lock(&self.band), rest.parse()) {
                    band.drop_with(who, code);
                }
            }
            _ => {}
        }
    }

    /// Empieza a atender a los equipos del wifi. Dice en qué puerto, o 0 si no se pudo.
    fn share(self: &Arc<Self>) -> u16 {
        let mut band = lock(&self.band);
        // Primero se suelta el de antes: si no, el puerto estaría ocupado.
        *band = None;
        let desk = Arc::downgrade(self);
        let ear: Arc<Ear> = Arc::new(move |news: &str| {
            let Some(desk) = desk.upgrade() else { return };
            let page = lock(&desk.page).as_ref().map(|(_, page)| Arc::clone(page));
            if let Some(page) = page {
                page.send(news);
            }
        });
        *band = Band::new(&self.pages, &ear, self.favorite).ok();
        band.as_ref().map_or(0, Band::port)
    }
}
