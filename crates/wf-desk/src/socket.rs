//! Una conexión que queda abierta, en la que los dos lados hablan cuando quieren (WebSocket).

use std::io::{self, BufReader, Read, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;

use crate::clock;
use crate::http::Request;
use crate::sha1::sha1;

const TEXT: u8 = 1;
const CLOSE: u8 = 8;
const PING: u8 = 9;
const PONG: u8 = 10;

/// Cuánto se le aguanta a cada uno.
#[derive(Clone, Copy)]
pub struct Limits {
    /// Los mensajes que puede tener sin leer.
    pub waiting: usize,
    /// El más largo que puede mandar, en bytes.
    pub longest: u64,
}

/// El que está del otro lado.
pub struct Peer {
    socket: TcpStream,
    out: Arc<Mutex<TcpStream>>,
    waiting: SyncSender<Vec<u8>>,
    longest: u64,
}

impl Peer {
    /// Le contesta que sí a un navegador que quiere quedarse conectado. Si no llega a leer lo que se le
    /// manda, se lo corta: vuelve a entrar, y recibe solo lo último.
    pub fn welcome(request: &Request, socket: &TcpStream, limits: Limits) -> io::Result<Self> {
        let mut out = socket.try_clone()?;
        let key =
            format!("{}258EAFA5-E914-47DA-95CA-C5AB0DC85B11", request.header("sec-websocket-key"));
        out.write_all(
            format!(
                "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
                 Sec-WebSocket-Accept: {}\r\n\r\n",
                base64(&sha1(key.as_bytes()))
            )
            .as_bytes(),
        )?;
        let out = Arc::new(Mutex::new(out));
        let (waiting, frames) = sync_channel(limits.waiting);
        let (line, own) = (Arc::clone(&out), socket.try_clone()?);
        thread::Builder::new().spawn(move || deliver(&frames, &line, &own))?;
        Ok(Self { socket: socket.try_clone()?, out, waiting, longest: limits.longest })
    }

    /// Nunca espera: uno con mala señal no puede frenar a los demás.
    fn queue(&self, frame: Vec<u8>) {
        if self.waiting.try_send(frame).is_err() {
            self.hang_up();
        }
    }

    pub fn send(&self, message: &str) {
        self.queue(frame(TEXT, message.as_bytes()));
    }

    /// Lo desconecta, y le dice por qué con un número.
    pub fn drop_with(&self, code: u16) {
        self.queue(frame(CLOSE, &code.to_be_bytes()));
    }

    pub fn hang_up(&self) {
        let _ = self.socket.shutdown(Shutdown::Both);
        release(&self.socket);
    }

    /// Repite la pregunta con la hora al lado, tomada justo antes de mandarla.
    fn tell(&self, question: &str) -> io::Result<()> {
        let mut out = self.out.lock().unwrap_or_else(PoisonError::into_inner);
        let text = format!("{question} {}", clock::now());
        out.write_all(&frame(TEXT, text.as_bytes()))
    }

    /// Le pasa a `heard` cada mensaje, hasta que se vaya. La hora se contesta acá mismo: esperar la volvería
    /// inservible.
    pub fn listen(&self, from: &mut BufReader<TcpStream>, mut heard: impl FnMut(&str)) {
        while let Ok(Some(message)) = self.hear(from) {
            if message.starts_with("t ") {
                if self.tell(&message).is_err() {
                    break;
                }
            } else {
                heard(&message);
            }
        }
        self.hang_up();
    }

    /// El próximo mensaje entero, o `None` si se despidió o no se entiende.
    fn hear(&self, from: &mut impl Read) -> io::Result<Option<String>> {
        let mut whole = Vec::new();
        loop {
            let [first, second] = take(from)?;
            let length = match second & 0x7f {
                126 => u16::from_be_bytes(take(from)?).into(),
                127 => u64::from_be_bytes(take(from)?),
                short => short.into(),
            };
            // Un navegador siempre los manda tapados.
            let masked = second & 0x80 != 0;
            if !masked || length > self.longest - whole.len() as u64 {
                return Ok(None);
            }
            let mask: [u8; 4] = take(from)?;
            let mut part = vec![0; length as usize];
            from.read_exact(&mut part)?;
            for (byte, mask) in part.iter_mut().zip(mask.iter().cycle()) {
                *byte ^= mask;
            }
            match first & 0x0f {
                CLOSE => return Ok(None),
                PING => self.queue(frame(PONG, &part)),
                PONG => {}
                _ => {
                    whole.extend(part);
                    // Puede venir en varias partes.
                    if first & 0x80 != 0 {
                        return Ok(Some(String::from_utf8_lossy(&whole).into_owned()));
                    }
                }
            }
        }
    }
}

/// En Windows, cortar no despierta al que ya estaba esperando para leer o para escribir. Esto sí.
#[cfg(windows)]
fn release(socket: &TcpStream) {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawSocket;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CancelIoEx(file: *mut c_void, only: *mut c_void) -> i32;
    }
    let file = socket.as_raw_socket() as *mut c_void;
    // SAFETY: la conexión sigue abierta mientras exista `socket`, y sin decir cuál se frena todo lo que espera en ella.
    unsafe { CancelIoEx(file, std::ptr::null_mut()) };
}

#[cfg(not(windows))]
fn release(_: &TcpStream) {}

fn take<const SIZE: usize>(from: &mut impl Read) -> io::Result<[u8; SIZE]> {
    let mut bytes = [0; SIZE];
    from.read_exact(&mut bytes)?;
    Ok(bytes)
}

/// Le va mandando lo que espera. Termina cuando se va: ya nadie tiene cómo dejarle más.
fn deliver(frames: &Receiver<Vec<u8>>, out: &Mutex<TcpStream>, socket: &TcpStream) {
    for frame in frames {
        let mut out = out.lock().unwrap_or_else(PoisonError::into_inner);
        if out.write_all(&frame).is_err() {
            break;
        }
        if frame[0] & 0x0f == CLOSE {
            // Falta que él también se despida. Si se corta acá, puede no llegar a leer por qué.
            let _ = socket.shutdown(Shutdown::Write);
            return;
        }
    }
    let _ = socket.shutdown(Shutdown::Both);
}

fn frame(kind: u8, body: &[u8]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(body.len() + 10);
    frame.push(0x80 | kind);
    match body.len() {
        short @ 0..126 => frame.push(short as u8),
        size @ 126..65_536 => {
            frame.push(126);
            frame.extend((size as u16).to_be_bytes());
        }
        size => {
            frame.push(127);
            frame.extend((size as u64).to_be_bytes());
        }
    }
    frame.extend(body);
    frame
}

fn base64(bytes: &[u8]) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut text = String::new();
    for three in bytes.chunks(3) {
        let whole =
            (0..3).fold(0, |sum, at| sum << 8 | u32::from(three.get(at).copied().unwrap_or(0)));
        for at in 0..4 {
            let letter = LETTERS[(whole >> (18 - 6 * at)) as usize & 63];
            text.push(if at > three.len() { '=' } else { letter.into() });
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_base_64() {
        for (plain, coded) in
            [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foobar", "Zm9vYmFy")]
        {
            assert_eq!(base64(plain.as_bytes()), coded);
        }
    }

    #[test]
    fn answers_the_example_of_the_standard() {
        let key = "dGhlIHNhbXBsZSBub25jZQ==258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
        assert_eq!(base64(&sha1(key.as_bytes())), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }

    #[test]
    fn says_how_long_each_message_is() {
        assert_eq!(frame(TEXT, &[7; 125])[..2], [0x81, 125]);
        assert_eq!(frame(TEXT, &[7; 126])[..4], [0x81, 126, 0, 126]);
        assert_eq!(frame(TEXT, &[7; 65_536])[..10], [0x81, 127, 0, 0, 0, 0, 0, 1, 0, 0]);
    }
}
