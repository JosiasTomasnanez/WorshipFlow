//! Abre la app en una ventana, sin la barra ni las pestañas del navegador.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::{env, fs};

/// La abre en Chrome o en Edge. Si no hay ninguno, en el navegador de siempre: ahí también anda.
pub fn open(address: &str) -> Option<Child> {
    let own = home().join("navegador");
    // Si no se puede, el navegador lo va a decir mejor.
    let _ = fs::create_dir_all(&own);
    let found = browsers().into_iter().find(|path| path.is_file());
    if let Some(window) = found.and_then(|browser| start(&browser, &own, address)) {
        return Some(window);
    }
    // Lo que abre es otro programa, que sigue por su cuenta.
    let _ = quiet(usual(address)).spawn();
    None
}

/// Un archivo, en el navegador de siempre.
pub fn show(page: &Path) {
    let _ = quiet(usual(&page.display().to_string())).spawn();
}

fn start(browser: &Path, own: &Path, address: &str) -> Option<Child> {
    let mut command = Command::new(browser);
    command
        .arg(format!("--app={address}"))
        // Con sus propios datos, las canciones no se pierden al limpiar el navegador de todos los días.
        .arg(format!("--user-data-dir={}", own.display()))
        .args(["--no-first-run", "--no-default-browser-check"])
        // Con otro programa adelante, por ejemplo el de la letra, la banda sigue viendo por dónde van.
        .args(["--disable-background-timer-throttling", "--disable-renderer-backgrounding"])
        .arg("--disable-backgrounding-occluded-windows");
    quiet(command).spawn().ok()
}

fn quiet(mut command: Command) -> Command {
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    command
}

fn folder(name: &str) -> PathBuf {
    env::var_os(name).map(PathBuf::from).unwrap_or_default()
}

/// Dónde guarda las cosas este programa.
pub fn home() -> PathBuf {
    if cfg!(windows) {
        folder("LOCALAPPDATA").join("WorshipFlow")
    } else if cfg!(target_os = "macos") {
        folder("HOME").join("Library/Application Support/WorshipFlow")
    } else {
        folder("HOME").join(".local/share/worshipflow")
    }
}

/// Los que sirven, del mejor al peor. Siempre se elige el mismo: las canciones quedan en el suyo.
fn browsers() -> Vec<PathBuf> {
    if cfg!(windows) {
        let places = ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].map(folder);
        let names =
            [r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe"];
        let all = names.iter().flat_map(|name| places.iter().map(move |place| place.join(name)));
        return all.collect();
    }
    if cfg!(target_os = "macos") {
        let names = [
            "Google Chrome.app/Contents/MacOS/Google Chrome",
            "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ];
        return names.iter().map(|name| Path::new("/Applications").join(name)).collect();
    }
    let paths = env::var_os("PATH").unwrap_or_default();
    let names = ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"];
    let all =
        names.iter().flat_map(|name| env::split_paths(&paths).map(move |place| place.join(name)));
    all.collect()
}

fn usual(address: &str) -> Command {
    if cfg!(windows) {
        let mut command = Command::new("rundll32");
        command.args(["url.dll,FileProtocolHandler", address]);
        return command;
    }
    let mut command = Command::new(if cfg!(target_os = "macos") { "open" } else { "xdg-open" });
    command.arg(address);
    command
}
