# Créditos y licencias

Copyright © 2026 de quienes participan en WorshipFlow.

WorshipFlow es software libre: se puede copiar, cambiar y compartir bajo los términos de la licencia **AGPL, versión 3 o posterior**. Se entrega sin ninguna garantía. El texto completo está en [LICENSE](./LICENSE).

## LibreTracks

> Basado en LibreTracks, de Otoniel Pérez Velarde
> *Based on LibreTracks by Otoniel Pérez Velarde*
> https://github.com/otonielpv/LibreTracks

De ahí salen el análisis de tempo, compás y tono, el reconocimiento de instrumentos por el nombre del archivo, las reglas de salto y la lectura de letras con acordes. La copia está sin cambios en [`vendor/libretracks`](./vendor/libretracks), con su propia licencia y sus [términos adicionales](./vendor/libretracks/LICENSE-EXCEPTIONS.md).

WorshipFlow es un proyecto independiente. El autor de LibreTracks no lo respalda ni participa en él.

Esta atribución es obligatoria según la sección 7(b) de su licencia: tiene que quedar en el README y en la pantalla "Acerca de" de cualquier versión derivada.

## Otros componentes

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

Los instrumentos son grabaciones de S. Christian Collins, Frank Wen, Michael Cowgill, Sam Gossner y otras personas, que las dejaron libres para cualquier uso. En el repositorio no están: `scripts/build-instruments.mjs` baja la biblioteca al compilar y se queda con las notas que hacen falta. La lista completa de autores va con la app, en `licencias.txt`.

La voz que anuncia las partes no es de una persona: la genera Kokoro, un modelo de uso libre. `scripts/build-voice.mjs` lo baja al compilar y le hace decir cada palabra; en la app van solo las palabras.

## Himno de ejemplo

La canción de demostración es [*En la cruz*](https://hymnary.org/text/me_hirio_el_pecado_fui_a_jesus), de dominio público: letra original de Isaac Watts (1674–1748), estribillo y música de Ralph E. Hudson (1843–1901), traducción de Pedro Grado Valdés (1862–1923). El arreglo lo genera el propio programa; no se usa ninguna grabación.
