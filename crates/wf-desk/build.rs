//! Mete la app adentro del programa, así es un solo archivo. En `WF_PAGE` va la carpeta con la página ya armada;
//! sin eso compila igual, y al abrirlo hay que decirle dónde está con `--folder`.

use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::{env, fs};

fn main() {
    #[cfg(windows)]
    dress().expect("Windows acepta el ícono");
    pack();
}

/// Lo que se ve en el escritorio y en el administrador de tareas.
#[cfg(windows)]
fn dress() -> std::io::Result<()> {
    println!("cargo:rerun-if-changed=icon.ico");
    let mut look = winresource::WindowsResource::new();
    look.set_icon("icon.ico");
    look.set("ProductName", "WorshipFlow");
    look.set("FileDescription", "WorshipFlow");
    look.compile()
}

fn pack() {
    println!("cargo:rerun-if-env-changed=WF_PAGE");
    let mut table = String::from("&[\n");
    if let Some(folder) = env::var_os("WF_PAGE") {
        let folder = std::path::absolute(&folder).expect("WF_PAGE no es una carpeta");
        println!("cargo:rerun-if-changed={}", folder.display());
        let mut files = Vec::new();
        collect(&folder, &mut files);
        files.sort();
        for file in files {
            let name = file.strip_prefix(&folder).expect("está adentro");
            let name = name.to_str().expect("sin letras raras").replace('\\', "/");
            writeln!(table, "({name:?}, include_bytes!({file:?})),").expect("entra en memoria");
        }
    }
    table.push(']');
    let place = PathBuf::from(env::var_os("OUT_DIR").expect("lo pone Cargo"));
    fs::write(place.join("page.rs"), table).expect("se puede escribir");
}

fn collect(folder: &Path, files: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).expect("se puede leer") {
        let path = entry.expect("se puede leer").path();
        if path.is_dir() {
            collect(&path, files);
        } else {
            files.push(path);
        }
    }
}
