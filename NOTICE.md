# Créditos y licencias

WorshipFlow es software libre con licencia **AGPL-3.0-or-later**. El texto completo está en [LICENSE](./LICENSE).

## LibreTracks

> Basado en LibreTracks, de Otoniel Pérez Velarde
> *Based on LibreTracks by Otoniel Pérez Velarde*
> https://github.com/otonielpv/LibreTracks

De ahí salen el análisis de tempo, compás y tono, el reconocimiento de instrumentos por el nombre del archivo, las reglas de salto y la lectura de letras con acordes. La copia está sin cambios en [`vendor/libretracks`](./vendor/libretracks), con su propia licencia y sus [términos adicionales](./vendor/libretracks/LICENSE-EXCEPTIONS.md).

WorshipFlow es un proyecto independiente. El autor de LibreTracks no lo respalda ni participa en él.

Esta atribución es obligatoria según la sección 7(b) de su licencia: tiene que quedar en el README y en la pantalla "Acerca de" de cualquier versión derivada.

## Otros componentes

| Componente | Uso | Licencia |
|---|---|---|
| [Symphonia](https://github.com/pdeljanov/Symphonia) | Leer FLAC, MP3, M4A y WAV | MPL-2.0 |
| [flacenc](https://github.com/yotarok/flacenc-rs) | Guardar en FLAC | Apache-2.0 |
| [React](https://react.dev) | Interfaz | MIT |
| [Tailwind CSS](https://tailwindcss.com) | Estilos | MIT |
| [Lucide](https://lucide.dev) | Íconos | ISC |
| [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/) | Tipografía | OFL-1.1 |

El resto de las dependencias, con su versión exacta, está en `Cargo.lock` y `package-lock.json`.

## Himno de ejemplo

La canción de demostración es [*En la cruz*](https://hymnary.org/text/me_hirio_el_pecado_fui_a_jesus), de dominio público: letra original de Isaac Watts (1674–1748), estribillo y música de Ralph E. Hudson (1843–1901), traducción de Pedro Grado Valdés (1862–1923). El arreglo lo genera el propio programa; no se usa ninguna grabación.
