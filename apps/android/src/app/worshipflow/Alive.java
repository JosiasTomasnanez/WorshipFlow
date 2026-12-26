package app.worshipflow;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/** Un aviso que queda puesto. Mientras está, el sistema no frena a la app aunque se bloquee la pantalla o se abra otra. */
abstract class Alive extends Service {
  /** `channel` es el nombre con el que se lo puede callar desde los ajustes del celu. */
  final Notification notice(String id, String channel, String title) {
    getSystemService(NotificationManager.class).createNotificationChannel(
        new NotificationChannel(id, channel, NotificationManager.IMPORTANCE_LOW));
    PendingIntent back = PendingIntent.getActivity(
        this, 0, new Intent(this, Main.class), PendingIntent.FLAG_IMMUTABLE);
    return new Notification.Builder(this, id)
        .setSmallIcon(R.drawable.notice)
        .setContentTitle(title)
        .setContentText("Tocá para volver a la pantalla")
        .setContentIntent(back)
        .setOngoing(true)
        .build();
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
