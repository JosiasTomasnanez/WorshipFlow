package app.worshipflow;

import android.app.Notification;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.PowerManager;

/** Mientras se separa una canción. Lleva minutos, y nadie se queda mirando. */
public final class Working extends Alive {
  /** Si algo saliera mal, que no se quede despierto toda la noche. En milisegundos. */
  private static final long LONGEST = 60 * 60 * 1000;

  private PowerManager.WakeLock awake;

  @Override
  public void onCreate() {
    super.onCreate();
    // Con la pantalla apagada y nada sonando, el celu se dormiría a la mitad.
    awake = getSystemService(PowerManager.class)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "worshipflow:separando");
    awake.setReferenceCounted(false);
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    Notification notice = notice("separando", "Separando canciones", "Separando una canción");
    // Qué clase de trabajo es se dice de otra manera en cada Android.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      startForeground(2, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING);
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(2, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
    } else {
      startForeground(2, notice);
    }
    awake.acquire(LONGEST);
    return START_NOT_STICKY;
  }

  /** Android 15 deja unas horas por día. Pasadas esas, sigue mientras la app esté a la vista. */
  @Override
  public void onTimeout(int startId, int type) {
    stopSelf();
  }

  @Override
  public void onDestroy() {
    awake.release();
    super.onDestroy();
  }
}
