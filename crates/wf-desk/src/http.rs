//! Lo justo para darle una página a un navegador.

use std::collections::HashMap;
use std::io::{self, BufRead, Read};

const LONGEST_HEAD: u64 = 16_384;
/// Desde dónde se abre la app en Android y en una compu. Ninguna otra página puede decir que es estas.
const APPS: [&str; 2] = ["https://appassets.androidplatform.net", "http://localhost:7077"];

/// Lo que pide un navegador, sin lo que venga después.
pub struct Request {
    pub method: String,
    pub path: String,
    pub query: String,
    headers: HashMap<String, String>,
}

impl Request {
    /// `None` si se fue sin pedir nada, que los navegadores hacen seguido, o si no se entiende.
    pub fn read(from: &mut impl BufRead) -> io::Result<Option<Self>> {
        let mut head = Vec::new();
        let mut limited = from.take(LONGEST_HEAD);
        // Termina con un renglón vacío.
        while !head.ends_with(b"\r\n\r\n") {
            if limited.read_until(b'\n', &mut head)? == 0 {
                return Ok(None);
            }
        }
        Ok(Self::parse(&String::from_utf8_lossy(&head)))
    }

    fn parse(head: &str) -> Option<Self> {
        let mut lines = head.split("\r\n");
        let mut first = lines.next()?.split_ascii_whitespace();
        let method = first.next()?.to_owned();
        let address = first.next()?;
        let (path, query) = address.split_once('?').unwrap_or((address, ""));
        let headers = lines
            .filter_map(|line| line.split_once(':'))
            .map(|(name, value)| (name.to_ascii_lowercase(), value.trim().to_owned()))
            .collect();
        Some(Self { method, path: path.to_owned(), query: query.to_owned(), headers })
    }

    pub fn header(&self, name: &str) -> &str {
        self.headers.get(name).map_or("", String::as_str)
    }

    pub fn wants_socket(&self) -> bool {
        self.header("upgrade").eq_ignore_ascii_case("websocket")
    }

    /// Lo pide la misma página que se dio, y no otra abierta en ese equipo.
    pub fn is_own(&self) -> bool {
        self.header("origin")
            .strip_prefix("http://")
            .is_some_and(|origin| origin == self.header("host"))
    }

    /// Lo pide otro equipo con la app, que quiere quedar de respaldo: desde Android, o desde una compu.
    pub fn is_app(&self) -> bool {
        APPS.contains(&self.header("origin"))
    }

    /// El archivo que pide, si es uno de los que se pueden pedir.
    pub fn file<'a>(&'a self, home: &'a str) -> Option<&'a str> {
        let name = self.path.strip_prefix('/')?;
        let name = if name.is_empty() { home } else { name };
        is_plain(name).then_some(name)
    }
}

/// Un nombre común, suelto o en `assets`: nada de otras carpetas.
fn is_plain(name: &str) -> bool {
    let name = name.strip_prefix("assets/").unwrap_or(name);
    let known = |letter: char| letter.is_ascii_alphanumeric() || letter == '_' || letter == '-';
    name.contains('.') && name.split('.').all(|piece| !piece.is_empty() && piece.chars().all(known))
}

/// Lo que se contesta, entero.
pub fn answer<'a>(
    status: u16,
    kind: &str,
    content: &[u8],
    headers: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> Vec<u8> {
    let text = if kind.starts_with("text/") { "; charset=utf-8" } else { "" };
    let word = if status == 200 { "OK" } else { "No" };
    let mut head = format!(
        "HTTP/1.1 {status} {word}\r\nContent-Type: {kind}{text}\r\nContent-Length: {}\r\n\
         X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\n\
         Referrer-Policy: no-referrer\r\nConnection: close\r\n",
        content.len()
    );
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    [head.as_bytes(), content].concat()
}

pub fn refuse(status: u16) -> Vec<u8> {
    answer(status, "text/plain", b"", [("Cache-Control", "no-store")])
}

/// El tipo de un archivo, que el navegador necesita para saber qué hacer con él.
pub fn kind_of(name: &str) -> &'static str {
    match name.rsplit('.').next().unwrap_or("") {
        "html" => "text/html",
        "css" => "text/css",
        "js" => "text/javascript",
        "txt" => "text/plain",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "wasm" => "application/wasm",
        "woff2" => "font/woff2",
        "webmanifest" => "application/manifest+json",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_names_can_be_asked_for() {
        for name in ["index.html", "assets/uno-Ab_1.js", "licencias.txt"] {
            assert!(is_plain(name), "{name}");
        }
        for name in [
            "_headers",
            "assets/",
            "../secreto.txt",
            "assets/../secreto.txt",
            "assets/otra/uno.js",
            "/etc/passwd",
            "C:\\uno.txt",
            "..",
            ".oculto",
            "%2e%2e/uno.txt",
        ] {
            assert!(!is_plain(name), "{name}");
        }
    }

    #[test]
    fn reads_what_a_browser_asks() {
        let mut text: &[u8] = b"GET /banda?4821 HTTP/1.1\r\nHost: uno:7070\r\nOrigin: http://uno:7070\r\nUPGRADE: WebSocket\r\n\r\nresto";
        let request = Request::read(&mut text).unwrap().unwrap();
        assert_eq!((request.path.as_str(), request.query.as_str()), ("/banda", "4821"));
        assert!(request.wants_socket() && request.is_own());
        assert_eq!(text, b"resto");
    }

    #[test]
    fn what_is_not_a_request_is_nothing() {
        let long = format!("GET / HTTP/1.1\r\n{}", "x".repeat(20_000));
        for odd in ["", "\r\n\r\n", "GET\r\n\r\n", "GET / HTTP/1.1", &long] {
            assert!(Request::read(&mut odd.as_bytes()).unwrap().is_none());
        }
    }
}
