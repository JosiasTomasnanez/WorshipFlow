package app.worshipflow;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/**
 * Mientras está prendido, el sistema deja sonar a la app aunque se bloquee la pantalla o se abra otra.
 * Desde Android 17, sin esto la callaría sin avisar.
 */
public final class Sounding extends Service {
  private static final String CHANNEL = "sonando";

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    NotificationChannel channel =
        new NotificationChannel(CHANNEL, "Lista para tocar", NotificationManager.IMPORTANCE_LOW);
    getSystemService(NotificationManager.class).createNotificationChannel(channel);
    PendingIntent back = PendingIntent.getActivity(
        this, 0, new Intent(this, Main.class), PendingIntent.FLAG_IMMUTABLE);
    Notification notice = new Notification.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.notice)
        .setContentTitle("Hay una canción abierta")
        .setContentText("Tocá para volver a la pantalla")
        .setContentIntent(back)
        .setOngoing(true)
        .build();
    startForeground(1, notice);
    return START_NOT_STICKY;
  }

  /** Se cerró la app deslizándola: no queda nada que cuidar. */
  @Override
  public void onTaskRemoved(Intent task) {
    stopSelf();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
