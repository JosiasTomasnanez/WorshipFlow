//! WorshipFlow para una compu. Un navegador solo puede tocar; con este programa al lado, la compu también dirige a la
//! banda por el wifi. Muestra la app en `localhost`, que para el navegador es una dirección segura, y se cierra solo
//! cuando se cierra la ventana.
#![cfg_attr(windows, windows_subsystem = "windows")]

mod addresses;
mod app;
mod band;
mod clock;
mod door;
mod http;
mod nearby;
mod pages;
mod sha1;
mod socket;
mod window;

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::process::{Child, ExitCode};
use std::thread::sleep;
use std::time::Duration;
use std::{env, fs};

use app::{App, LINE, NAME};
use pages::Pages;

/// Siempre el mismo: el navegador guarda las canciones de cada dirección por separado.
const PORT: u16 = 7077;
/// Fácil de escribir a mano. El mismo que en la app de Android.
const BAND: u16 = 7070;
const SECOND: Duration = Duration::from_secs(1);
/// Lo que se espera a la página al abrir, en segundos. Una compu vieja recién prendida puede tardar.
const TO_OPEN: u32 = 180;
/// Y si se va. Cargarla de nuevo lleva mucho menos.
const TO_RETURN: u32 = 12;

struct Options {
    port: u16,
    band: u16,
    pages: Pages,
    /// Sin ventana, y hasta que lo frenen: para las pruebas.
    alone: bool,
}

fn options() -> Result<Options, String> {
    let mut chosen = Options { port: PORT, band: BAND, pages: Pages::Inside, alone: false };
    let mut words = env::args().skip(1);
    while let Some(word) = words.next() {
        let mut value = || words.next().ok_or(format!("A {word} le falta algo"));
        let number = |text: String| text.parse().map_err(|_| format!("{text} no es un puerto"));
        match word.as_str() {
            "--port" => chosen.port = number(value()?)?,
            "--band-port" => chosen.band = number(value()?)?,
            "--folder" => chosen.pages = Pages::Folder(value()?.into()),
            "--alone" => chosen.alone = true,
            // En una Mac, el sistema le puede pasar cosas suyas.
            _ => {}
        }
    }
    Ok(chosen)
}

fn main() -> ExitCode {
    let Options { port, band, pages, alone } = match options() {
        Ok(chosen) => chosen,
        Err(wrong) => {
            eprintln!("{wrong}");
            return ExitCode::FAILURE;
        }
    };
    let address = format!("http://localhost:{port}/");
    let app = match App::new(pages, port, band) {
        Ok(app) => app,
        // Ya está abierto: alcanza con mostrarlo.
        Err(_) if is_open(port) => {
            window::open(&address);
            return ExitCode::SUCCESS;
        }
        Err(_) => {
            explain();
            return ExitCode::FAILURE;
        }
    };
    if alone {
        println!("{NAME} {}", app.port());
        let _ = io::stdout().flush();
        // Hasta que cierren la entrada, o lo frenen.
        let _ = io::copy(&mut io::stdin(), &mut io::sink());
        return ExitCode::SUCCESS;
    }
    let window = window::open(&address);
    wait(&app);
    if let Some(window) = window {
        say_goodbye(window);
    }
    ExitCode::SUCCESS
}

/// Mientras la página esté abierta. Cuenta segundos y no mira la hora: si la compu se durmió, no pasó ninguno.
fn wait(app: &App) {
    let mut left = TO_OPEN;
    while left > 0 {
        sleep(SECOND);
        left = if app.is_seen() { TO_RETURN } else { left - 1 };
    }
}

/// En una Mac, un navegador sin ventanas sigue prendido. En las demás ya se cerró solo.
fn say_goodbye(mut window: Child) {
    if cfg!(target_os = "macos") {
        let id = window.id().to_string();
        let _ = std::process::Command::new("kill").arg(id).status();
        let _ = window.wait();
    }
}

fn is_open(port: u16) -> bool {
    let ask = || -> io::Result<bool> {
        let mut socket = TcpStream::connect((Ipv4Addr::LOCALHOST, port))?;
        socket.set_read_timeout(Some(SECOND * 3))?;
        write!(socket, "GET {LINE} HTTP/1.1\r\nHost: localhost:{port}\r\n\r\n")?;
        let last = BufReader::new(socket.take(4096)).lines().last();
        Ok(last.transpose()?.is_some_and(|text| text.starts_with(NAME)))
    };
    ask().unwrap_or(false)
}

/// Otro programa usa ese puerto. En otro no estarían las canciones: mejor decirlo.
fn explain() {
    let text = "<!doctype html><html lang=es-AR><meta charset=utf-8><title>WorshipFlow</title>\
        <body style=\"background:#101215;color:#eef0f3;font:20px/1.5 system-ui;padding:12vh 8vw\">\
        <h1>WorshipFlow no se pudo abrir</h1>\
        <p>Otro programa está ocupando su lugar. Reiniciá la compu y abrilo antes que los demás. \
        Tus canciones siguen guardadas.</p>";
    let page = env::temp_dir().join("worshipflow-no-se-pudo-abrir.html");
    if fs::write(&page, text).is_ok() {
        window::show(&page);
    }
}
