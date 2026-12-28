package app.worshipflow;

import android.content.Intent;

/** Mientras hay una canción abierta. Desde Android 17, sin esto el sistema la callaría sin avisar. */
public final class Sounding extends Alive {
  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    startForeground(1, notice("sonando", "Lista para tocar", "Hay una canción abierta"));
    return START_NOT_STICKY;
  }
}
