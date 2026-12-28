package app.worshipflow;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;

/**
 * Que lo que se le pide a otro equipo vaya por el wifi. Si ese wifi no tiene internet, Android puede mandar todo por los
 * datos del celular, y por ahí no se llega a nadie de la banda.
 */
final class Wifi extends ConnectivityManager.NetworkCallback {
  private final ConnectivityManager system;
  private boolean held;
  private Network used;

  Wifi(Context context) {
    system = context.getSystemService(ConnectivityManager.class);
  }

  /** Mientras se siga a otro equipo. Después vuelve a ser como siempre: Drive necesita internet. */
  synchronized void hold(boolean on) {
    if (on == held) return;
    held = on;
    if (on) {
      // El aviso de abajo llega después, y se lo va a usar enseguida.
      for (Network one : system.getAllNetworks()) if (isWifi(one)) use(one);
      // Que tenga internet da lo mismo.
      system.registerNetworkCallback(
          new NetworkRequest.Builder()
              .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
              .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
              .build(),
          this);
    } else {
      system.unregisterNetworkCallback(this);
      use(null);
    }
  }

  private boolean isWifi(Network one) {
    NetworkCapabilities known = system.getNetworkCapabilities(one);
    return known != null && known.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
  }

  private void use(Network one) {
    used = one;
    system.bindProcessToNetwork(one);
  }

  @Override
  public synchronized void onAvailable(Network one) {
    if (held) use(one);
  }

  /** Atada a una que ya no está no andaría nada, tampoco cuando se conecte a otra. */
  @Override
  public synchronized void onLost(Network one) {
    if (held && one.equals(used)) use(null);
  }
}
