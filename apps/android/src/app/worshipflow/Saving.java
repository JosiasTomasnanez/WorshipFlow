package app.worshipflow;

import android.content.ContentResolver;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import java.io.IOException;
import java.io.OutputStream;

/** Un archivo que la página guarda afuera de la app: en las descargas, en una tarjeta o en Drive. */
final class Saving {
  private final ContentResolver resolver;
  private final Uri file;
  private final OutputStream content;

  private Saving(ContentResolver resolver, Uri file, OutputStream content) {
    this.resolver = resolver;
    this.file = file;
    this.content = content;
  }

  /** `null` si ahí no se puede escribir. */
  static Saving open(ContentResolver resolver, Uri file) {
    // Otra app podría contestar con la dirección de un archivo de esta.
    if (!ContentResolver.SCHEME_CONTENT.equals(file.getScheme())) return null;
    // Con «t» se vacía primero: si eligieron uno que ya estaba, no puede quedarle el final del otro. No todos los
    // lugares donde se guarda la conocen.
    for (String how : new String[] {"wt", "w"}) {
      try {
        OutputStream content = resolver.openOutputStream(file, how);
        if (content != null) return new Saving(resolver, file, content);
      } catch (IOException | RuntimeException refused) {
        // Se prueba de la otra manera.
      }
    }
    return null;
  }

  boolean write(String piece) {
    try {
      content.write(Base64.decode(piece, Base64.DEFAULT));
      return true;
    } catch (IOException | IllegalArgumentException failed) {
      return false;
    }
  }

  /** Dice si quedó entero. Si no, lo borra: uno cortado parecería bueno. */
  boolean close(boolean whole) {
    boolean done = whole;
    try {
      content.close();
    } catch (IOException failed) {
      done = false;
    }
    if (!done) remove();
    return done;
  }

  private void remove() {
    try {
      DocumentsContract.deleteDocument(resolver, file);
    } catch (IOException | RuntimeException refused) {
      // Donde lo guardaron no deja borrar. No hay más para hacer.
    }
  }
}
