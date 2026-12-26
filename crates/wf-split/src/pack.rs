//! Lee lo que arma `scripts/build-split.mjs`: lo que aprendió la red de un instrumento, achicado.

#[derive(Debug, thiserror::Error)]
#[error("el archivo para separar está dañado: {0}")]
pub struct Damaged(&'static str);

const MARK: &[u8] = b"WFS1";
/// Con qué se armó. Le sirve al que lo arma.
const MADE: usize = 32;
/// Cada tantos números hay uno que dice qué tan grandes son.
const BLOCK: usize = 16;

/// Va sacando las tablas en el orden en que están.
pub struct Pack<'a> {
    rest: &'a [u8],
}

impl<'a> Pack<'a> {
    pub fn open(file: &'a [u8]) -> Result<Self, Damaged> {
        let rest = file.strip_prefix(MARK).ok_or(Damaged("no es el archivo"))?;
        Ok(Self { rest: rest.get(MADE..).ok_or(CUT)? })
    }

    fn take(&mut self, bytes: usize) -> Result<&'a [u8], Damaged> {
        let (some, rest) = self.rest.split_at_checked(bytes).ok_or(CUT)?;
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

    /// Una tabla achicada. Primero dice con cuántos bits: a las chicas, que se notan más, les tocan más.
    pub fn table(&mut self, count: usize) -> Result<Vec<f32>, Damaged> {
        let bits = usize::from(self.take(1)?[0]);
        if !(2..=8).contains(&bits) {
            return Err(Damaged("no se sabe cómo está achicado"));
        }
        let blocks = count.div_ceil(BLOCK);
        let wide = 1 + BLOCK * bits / 8;
        let half = 1_i32 << (bits - 1);
        let mut all = Vec::with_capacity(blocks * BLOCK);
        for block in self.take(blocks * wide)?.chunks_exact(wide) {
            // De a un 7 %, que alcanza: lo que importa es que cada número esté cerca del suyo.
            let size = ((f32::from(block[0]) - 230.0) / 10.0).exp2();
            let (mut held, mut count) = (0_u32, 0);
            for byte in &block[1..] {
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
        all.truncate(count);
        Ok(all)
    }

    pub fn finish(self) -> Result<(), Damaged> {
        if self.rest.is_empty() {
            Ok(())
        } else {
            Err(Damaged("sobra algo al final"))
        }
    }
}

const CUT: Damaged = Damaged("está cortado");

#[cfg(test)]
mod tests {
    use super::*;

    fn file(tables: &[u8]) -> Vec<u8> {
        [MARK, &[0; MADE], tables].concat()
    }

    #[test]
    fn reads_each_table_with_its_own_bits() {
        // Dieciséis números de cuatro bits, del -8 al 7, con tamaño uno; después, dos enteros.
        let four: Vec<u8> = (0..8).map(|n| (n * 2) | ((n * 2 + 1) << 4)).collect();
        let whole = [1.5_f32, -2.0].map(f32::to_le_bytes).concat();
        let bytes = file(&[&[4, 230][..], &four, &whole].concat());
        let mut pack = Pack::open(&bytes).unwrap();
        let wanted: Vec<f32> = (-8..5).map(|n| n as f32).collect();
        assert_eq!(pack.table(13).unwrap(), wanted);
        assert_eq!(pack.numbers(2).unwrap(), [1.5, -2.0]);
        pack.finish().unwrap();
    }

    #[test]
    fn refuses_what_is_not_whole() {
        assert!(Pack::open(b"otra cosa").is_err());
        assert!(Pack::open(b"WFS1corto").is_err());
        assert!(Pack::open(&file(&[4, 230, 1])).unwrap().table(16).is_err());
        assert!(Pack::open(&file(&[9, 230])).unwrap().table(16).is_err());
        assert!(Pack::open(&file(&[1])).unwrap().finish().is_err());
    }
}
