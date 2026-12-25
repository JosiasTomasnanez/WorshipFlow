//! Lo usa `scripts/build-words.mjs`: recibe el archivo y contesta cuánto se parece cada frase a no oír nada.
use std::io::{stdin, Read};

fn main() {
    let mut file = Vec::new();
    stdin().read_to_end(&mut file).expect("no llegó el archivo");
    let words = wf_words::Words::open(&file).expect("no se pudo leer");
    println!("{}", serde_json::to_string(&words.plain()).expect("son números"));
}
