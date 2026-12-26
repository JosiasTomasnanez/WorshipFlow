# Créditos y licencias

Copyright © 2026 de quienes participan en WorshipFlow.

WorshipFlow es software libre: se puede copiar, cambiar y compartir bajo los términos de la licencia **AGPL, versión 3 o posterior**. Se entrega sin ninguna garantía. El texto completo está en [LICENSE](./LICENSE).

## Componentes de otros

La app lleva adentro la lista completa, con la versión y la licencia de cada pieza: está en **Acerca de**, y en `licencias.txt` una vez compilada. Se arma sola con lo que de verdad se usó (`scripts/licenses.mjs` y `apps/web/vite.config.ts`). Las principales:

| Componente | Uso | Licencia |
|---|---|---|
| [Symphonia](https://github.com/pdeljanov/Symphonia) | Leer FLAC, MP3, M4A y WAV | MPL-2.0 |
| [flacenc](https://github.com/yotarok/flacenc-rs) | Guardar en FLAC | Apache-2.0 |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) | Cambiar el tono y el tempo | MIT |
| [React](https://react.dev) | Interfaz | MIT |
| [Tailwind CSS](https://tailwindcss.com) | Estilos | MIT |
| [Lucide](https://lucide.dev) | Íconos | ISC |
| [Geist y Geist Mono](https://github.com/vercel/geist-font) | Tipografías | OFL-1.1 |
| [MuseScore General HQ](https://packages.ubuntu.com/musescore-general-soundfont) | Los instrumentos con los que se arma una canción a partir de sus acordes | MIT; partes, CC0 y dominio público |
| [Kokoro](https://github.com/hexgrad/kokoro) | La voz que anuncia las partes | Apache-2.0 |
| [Whisper](https://github.com/openai/whisper) | Entender qué parte nombra la voz guía de cada canción | MIT |
| [SCNet](https://github.com/starrytong/SCNet) | Separar una canción que vino entera | MIT |

Los instrumentos son grabaciones de S. Christian Collins, Frank Wen, Michael Cowgill, Sam Gossner y otras personas, que las dejaron libres para cualquier uso. En el repositorio no están: `scripts/build-instruments.mjs` baja la biblioteca al compilar y se queda con las notas que hacen falta. La lista completa de autores va con la app, en `licencias.txt`.

La voz que anuncia las partes no es de una persona: la genera Kokoro, un modelo de uso libre. `scripts/build-voice.mjs` lo baja al compilar y le hace decir cada palabra; en la app van solo las palabras.

Lo que entiende a la voz guía de las canciones es Whisper, en su tamaño más chico. `scripts/build-words.mjs` lo baja al compilar, preparado por [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), y guarda lo que hace falta para elegir entre las frases de una guía. Todo pasa en el equipo: lo que se escucha no sale de ahí.

Lo que separa una canción entera es [SCNet](https://arxiv.org/abs/2401.13276), de Weinan Tong y otros. Uno de sus autores [confirmó](https://github.com/starrytong/SCNet/issues/35) que lo que aprendió también se puede redistribuir con licencia MIT, achicado o en otro formato. Lo aprendió con MUSDB18-HQ, una colección de canciones hecha para investigar, que no está en la app. `scripts/build-split.mjs` lo baja al compilar, [publicado por otro proyecto](https://github.com/ZFTurbo/Music-Source-Separation-Training), y lo achica; el programa que lo usa es propio (`crates/wf-split`). Separar una grabación no da permiso para tocarla en público ni para compartirla: sigue siendo de quien la hizo.

## Las primeras versiones

Hasta diciembre de 2026, el análisis de tempo y tono, el reconocimiento de instrumentos y la lectura de letras con acordes eran de [LibreTracks](https://github.com/otonielpv/LibreTracks), de Otoniel Pérez Velarde, con licencia AGPL. Esas piezas se reemplazaron por otras propias. La última versión que las usa está en la rama `con-libretracks`, con su licencia y su atribución.

## Himno de ejemplo

La canción de demostración es [*En la cruz*](https://hymnary.org/text/me_hirio_el_pecado_fui_a_jesus), de dominio público: letra original de Isaac Watts (1674–1748), estribillo y música de Ralph E. Hudson (1843–1901), traducción de Pedro Grado Valdés (1862–1923). El arreglo lo genera el propio programa; no se usa ninguna grabación.
