/// Lee un código de tiempo como una consola de luces: solo mira cada cuánto cambia la señal, que tiene `every`
/// muestras por cuadro. Devuelve cada hora entera que se dijo, con la muestra en la que empezó.
pub fn listen(signal: &[f32], every: f64) -> Vec<(usize, String)> {
    let (mut bits, mut up, mut last, mut middle) = (Vec::new(), None, None, None);
    for (now, sample) in signal.iter().enumerate() {
        if *sample == 0.0 {
            // Entre dos muestras puede pasar justo por cero. Más que eso es que se calló.
            if signal.get(now + 1) == Some(&0.0) {
                (up, last, middle) = (None, None, None);
                bits.push((now, None));
            }
            continue;
        }
        if up.replace(*sample > 0.0) == Some(*sample > 0.0) {
            continue;
        }
        // Lo que dura medio bit es la mitad de un uno, y lo que dura uno entero, un cero.
        let Some(start) = last.replace(now) else { continue };
        let long = (now - start) as f64 > every / 160.0 * 1.5;
        match middle.take() {
            Some(start) if !long => bits.push((start, Some(true))),
            _ if long => bits.push((start, Some(false))),
            _ => middle = Some(start),
        }
    }
    let word = |bits: &[(usize, Option<bool>)]| {
        bits.iter()
            .enumerate()
            .try_fold(0_u128, |word, (at, (_, one))| one.map(|one| word | u128::from(one) << at))
    };
    bits.windows(80)
        .filter_map(|bits| Some((bits[0].0, word(bits)?)))
        .filter(|(_, word)| word >> 64 == 0b1011_1111_1111_1100)
        .map(|(start, word)| {
            let digit = |at: u32, size: u32| word >> at & ((1 << size) - 1);
            let two = |at: u32, size: u32| digit(at + 8, size) * 10 + digit(at, 4);
            let mark = if digit(10, 1) == 1 { ';' } else { ':' };
            let [hours, minutes, seconds] = [two(48, 2), two(32, 3), two(16, 3)];
            (start, format!("{hours:02}:{minutes:02}:{seconds:02}{mark}{:02}", two(0, 2)))
        })
        .collect()
}
