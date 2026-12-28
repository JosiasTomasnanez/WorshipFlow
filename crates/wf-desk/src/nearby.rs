//! Para entrar a la banda sin escribir ninguna dirección: uno pregunta en todo el wifi quién dirige, y el que dirige contesta
//! en qué puerto atiende. El código no viaja por acá. Es lo mismo que hace `Nearby.java` en la app de Android, y con las
//! mismas palabras.

use std::io;
use std::net::{Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::addresses;

const ASK: &[u8] = b"worshipflow?";
const ANSWER: &str = "worshipflow ";
/// Cuándo se pregunta. Un celular con el wifi dormido puede perderse la primera.
const TURNS: [Duration; 3] =
    [Duration::ZERO, Duration::from_millis(250), Duration::from_millis(700)];
/// Cuánto se espera si no contesta nadie, y cuánto a los demás desde que contestó uno.
const PATIENCE: Duration = Duration::from_millis(1600);
const REST: Duration = Duration::from_millis(300);
/// Hasta cuántos equipos se les pregunta de a uno. En una red más grande que eso, solo a los de cerca.
const MOST: u32 = 1024;

/// Contesta que en esta compu hay alguien que dirige, mientras no se lo suelte.
pub struct Beacon {
    socket: UdpSocket,
    port: u16,
    closed: Arc<AtomicBool>,
    waiting: Option<JoinHandle<()>>,
}

impl Beacon {
    /// Atiende en la puerta `door`. Falla si otro programa está usando ese puerto.
    pub fn new(port: u16, door: u16) -> io::Result<Self> {
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, port))?;
        let port = socket.local_addr()?.port();
        let closed = Arc::new(AtomicBool::new(false));
        let (inside, done) = (socket.try_clone()?, Arc::clone(&closed));
        let answer = format!("{ANSWER}{door}");
        let waiting = thread::Builder::new().spawn(move || {
            // Uno más de lo que mide la pregunta: así una más larga no se confunde con ella.
            let mut said = [0; ASK.len() + 1];
            while !done.load(Ordering::SeqCst) {
                // Windows avisa acá si el que preguntó ya se fue: no es motivo para dejar de contestar.
                let Ok((size, who)) = inside.recv_from(&mut said) else { continue };
                if said.get(..size) == Some(ASK) {
                    let _ = inside.send_to(answer.as_bytes(), who);
                }
            }
        })?;
        Ok(Self { socket, port, closed, waiting: Some(waiting) })
    }
}

/// No vuelve hasta que el puerto quedó libre.
impl Drop for Beacon {
    fn drop(&mut self) {
        self.closed.store(true, Ordering::SeqCst);
        // Está esperando una pregunta: esto lo despierta.
        let woken = self.socket.send_to(b"", (Ipv4Addr::LOCALHOST, self.port)).is_ok();
        if let Some(waiting) = self.waiting.take().filter(|_| woken) {
            let _ = waiting.join();
        }
    }
}

/// Los que dirigen en este wifi, con su puerto, como «192.168.0.12:7070». Tarda menos de dos segundos.
pub fn find(port: u16) -> Vec<String> {
    let mut own = Vec::new();
    let mut around = Vec::new();
    for net in addresses::nets() {
        own.push(net.ip);
        around.extend(net.broadcast);
        around.extend(neighbors(net.ip, net.netmask));
    }
    // Esta misma compu también puede estar compartiendo, y no es a quien buscan.
    around.retain(|one| !own.contains(one));
    around.dedup();
    if around.is_empty() {
        return Vec::new();
    }
    // Sin red no hay a quién preguntarle.
    ask(port, &around).unwrap_or_default()
}

fn ask(port: u16, around: &[Ipv4Addr]) -> io::Result<Vec<String>> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
    socket.set_broadcast(true)?;
    let start = Instant::now();
    let mut until = PATIENCE;
    let mut turns = TURNS.iter().peekable();
    let mut found = Vec::new();
    let mut said = [0; 64];
    loop {
        let now = start.elapsed();
        if now >= until {
            return Ok(found);
        }
        if turns.next_if(|turn| now >= **turn).is_some() {
            for one in around {
                // A alguna puede no llegarse. A las demás, sí.
                let _ = socket.send_to(ASK, (*one, port));
            }
            continue;
        }
        let next = turns.peek().map_or(until, |turn| until.min(**turn));
        socket.set_read_timeout(Some((next - now).max(Duration::from_millis(1))))?;
        // Se acabó la espera, o en Windows, que allá no hay nadie escuchando.
        let Ok((size, who)) = socket.recv_from(&mut said) else { continue };
        let Some(door) = door_in(said.get(..size).unwrap_or_default()) else { continue };
        let there = SocketAddr::new(who.ip(), door).to_string();
        if found.is_empty() {
            until = until.min(start.elapsed() + REST);
        }
        if !found.contains(&there) {
            found.push(there);
        }
    }
}

fn door_in(said: &[u8]) -> Option<u16> {
    std::str::from_utf8(said).ok()?.strip_prefix(ANSWER)?.parse().ok()
}

/// Los demás equipos que puede haber en esa red. La primera dirección y la última no son de nadie.
fn neighbors(own: Ipv4Addr, mask: Ipv4Addr) -> impl Iterator<Item = Ipv4Addr> {
    let whole = (!u32::from(mask)).saturating_add(1);
    let count = if whole.is_power_of_two() && whole <= MOST { whole } else { 256 };
    let here = u32::from(own);
    let first = here & !(count - 1);
    (1..count.saturating_sub(1))
        .map(move |next| first + next)
        .filter(move |next| *next != here)
        .map(Ipv4Addr::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HERE: [Ipv4Addr; 1] = [Ipv4Addr::LOCALHOST];

    #[test]
    fn finds_who_leads_and_where() {
        let one = Beacon::new(0, 7071).unwrap();
        assert_eq!(ask(one.port, &HERE).unwrap(), ["127.0.0.1:7071"]);
        let port = one.port;
        drop(one);
        assert_eq!(ask(port, &HERE).unwrap(), [""; 0]);
        // Quedó libre.
        Beacon::new(port, 7070).unwrap();
    }

    #[test]
    fn only_answers_to_that_question() {
        let one = Beacon::new(0, 7070).unwrap();
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        socket.set_read_timeout(Some(Duration::from_millis(2000))).unwrap();
        let there = (Ipv4Addr::LOCALHOST, one.port);
        for odd in [&b""[..], b"hola", b"worshipflow?!", &[b'x'; 900]] {
            socket.send_to(odd, there).unwrap();
        }
        socket.send_to(ASK, there).unwrap();
        let mut said = [0; 64];
        let (size, _) = socket.recv_from(&mut said).unwrap();
        assert_eq!(said.get(..size), Some(&b"worshipflow 7070"[..]));
        socket.set_read_timeout(Some(Duration::from_millis(50))).unwrap();
        assert!(socket.recv_from(&mut said).is_err());
    }

    #[test]
    fn reads_the_door_and_nothing_else() {
        assert_eq!(door_in(b"worshipflow 7070"), Some(7070));
        for odd in [&b""[..], b"worshipflow", b"worshipflow 99999", b"worshipflow 70 1", b"\xff"] {
            assert_eq!(door_in(odd), None);
        }
    }

    #[test]
    fn asks_everyone_in_the_network() {
        let all = |own: [u8; 4], mask: [u8; 4]| {
            neighbors(own.into(), mask.into()).map(|one| one.to_string()).collect::<Vec<_>>()
        };
        let home = all([192, 168, 0, 12], [255, 255, 255, 0]);
        assert_eq!(home.len(), 253);
        assert_eq!((home[0].as_str(), home[252].as_str()), ("192.168.0.1", "192.168.0.254"));
        assert!(!home.contains(&"192.168.0.12".to_owned()));
        // La que arma un iPhone tiene muy pocos lugares.
        assert_eq!(all([172, 20, 10, 2], [255, 255, 255, 240]).len(), 13);
        assert_eq!(all([10, 0, 5, 9], [255, 255, 252, 0]).len(), 1021);
        // En una más grande, solo a los de cerca.
        assert_eq!(all([10, 0, 5, 9], [255, 0, 0, 0]).len(), 253);
        assert_eq!(all([10, 0, 5, 9], [255, 255, 255, 255]).len(), 0);
    }
}
