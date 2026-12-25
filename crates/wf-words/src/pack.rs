//! Lee el archivo que arma `scripts/build-words.mjs`: la lista de frases y lo que el modelo aprendió, achicado.

use serde::Deserialize;

use crate::matrix::Weights;

#[derive(Debug, thiserror::Error)]
#[error("el archivo de palabras está dañado: {0}")]
pub struct Damaged(&'static str);

/// Una parte, y todas las maneras de escribir lo que se oye. Sin nombre, es algo que no anuncia ninguna.
#[derive(Debug, Clone, Deserialize)]
pub struct Phrase {
    pub part: Option<String>,
    pub ways: Vec<Vec<usize>>,
    /// Cuánto se parece a no oír nada. Las palabras comunes le suenan a todo.
    #[serde(default)]
    pub plain: f32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Language {
    /// Las palabras sueltas le suenan más a inglés: cuánto hay que compensar, en logaritmos.
    pub lean: f32,
    /// Con qué se le pide que escuche en este idioma.
    pub start: Vec<usize>,
    pub phrases: Vec<Phrase>,
}

#[derive(Debug, Deserialize)]
pub struct List {
    pub bits: usize,
    pub layers: usize,
    /// Cuántos pedacitos de palabra conoce, cuántos cuadros de a dos mira y qué tan larga puede ser una frase.
    pub pieces: usize,
    pub frames: usize,
    pub longest: usize,
    /// El pedacito que dice que terminó.
    pub end: usize,
    pub languages: Vec<Language>,
}

/// Va sacando las tablas en el orden en que están.
pub struct Pack<'a> {
    pub list: List,
    rest: &'a [u8],
}

const MARK: &[u8] = b"WFW1";
/// Cada tantos números hay uno que dice qué tan grandes son.
const BLOCK: usize = 32;

impl<'a> Pack<'a> {
    pub fn open(file: &'a [u8]) -> Result<Self, Damaged> {
        let rest = file.strip_prefix(MARK).ok_or(Damaged("no es el archivo"))?;
        let (size, rest) = rest.split_first_chunk::<4>().ok_or(Damaged("está cortado"))?;
        let size = u32::from_le_bytes(*size) as usize;
        let (list, rest) = rest.split_at_checked(size).ok_or(Damaged("está cortado"))?;
        let list: List = serde_json::from_slice(list).map_err(|_| Damaged("no se lee la lista"))?;
        if !(2..=8).contains(&list.bits) {
            return Err(Damaged("no se sabe cómo está achicado"));
        }
        Ok(Self { list, rest })
    }

    fn take(&mut self, bytes: usize) -> Result<&'a [u8], Damaged> {
        let (some, rest) = self.rest.split_at_checked(bytes).ok_or(Damaged("está cortado"))?;
        self.rest = rest;
        Ok(some)
    }

    /// Números sueltos, enteros.
    pub fn numbers(&mut self, count: usize) -> Result<Vec<f32>, Damaged> {
        let bytes = self.take(count * 4)?;
        Ok(bytes
            .chunks_exact(4)
            .map(|four| f32::from_le_bytes([four[0], four[1], four[2], four[3]]))
            .collect())
    }

    /// Una tabla achicada.
    pub fn table(&mut self, rows: usize, columns: usize) -> Result<Vec<f32>, Damaged> {
        let bits = self.list.bits;
        let blocks = (rows * columns).div_ceil(BLOCK);
        let bytes = self.take(blocks * (2 + BLOCK * bits / 8))?;
        let mut all = Vec::with_capacity(blocks * BLOCK);
        let half = 1_i32 << (bits - 1);
        for block in bytes.chunks_exact(2 + BLOCK * bits / 8) {
            let size = f32::from(u16::from_le_bytes([block[0], block[1]]));
            let size = if size == 0.0 { 0.0 } else { (size / 2048.0 - 24.0).exp2() };
            let (mut held, mut count) = (0_u32, 0);
            for byte in &block[2..] {
                held |= u32::from(*byte) << count;
                count += 8;
                while count >= bits {
                    let cell = (held & ((1 << bits) - 1)) as i32 - half;
                    all.push(cell as f32 * size);
                    held >>= bits;
                    count -= bits;
                }
            }
        }
        all.truncate(rows * columns);
        Ok(all)
    }

    pub fn weights(&mut self, rows: usize, columns: usize) -> Result<Weights, Damaged> {
        let table = self.table(rows, columns)?;
        Ok(Weights::new(rows, columns, |row, column| table[row * columns + column]))
    }

    pub fn finish(self) -> Result<List, Damaged> {
        let List { pieces, longest, end, languages, .. } = &self.list;
        let known = |all: &[usize]| all.iter().all(|piece| piece < pieces);
        let fits = |one: &Language| {
            let start = one.start.len();
            !one.start.is_empty()
                && known(&one.start)
                && one
                    .phrases
                    .iter()
                    .flat_map(|phrase| &phrase.ways)
                    .all(|way| !way.is_empty() && known(way) && start + way.len() <= *longest)
        };
        if !self.rest.is_empty() || end >= pieces || !languages.iter().all(fits) {
            return Err(Damaged("no coincide con la lista"));
        }
        Ok(self.list)
    }
}
