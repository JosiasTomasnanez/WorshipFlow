package app.worshipflow;

import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebMessage;
import android.webkit.WebView;
import java.io.IOException;

/**
 * Une la página con el servidor de la banda. Ella le pide las cosas por acá, y lo que pasa con cada equipo le
 * llega como un mensaje. Del otro lado está `apps/web/src/band/leader.ts`.
 */
final class BandBridge implements Band.Ear {
  private final WebView web;
  private final Uri page;
  private final Band.Files files;
  private final Wifi wifi;
  private Band band;

  BandBridge(WebView web, Uri page, Band.Files files) {
    this.web = web;
    wifi = new Wifi(web.getContext());
    this.page = page;
    this.files = files;
  }

  /** Empieza a atender a los equipos del wifi. Contesta en qué puerto, o 0 si no se pudo. */
  @JavascriptInterface
  public synchronized int open() {
    close();
    try {
      band = new Band(files, this);
      return band.port();
    } catch (IOException impossible) {
      return 0;
    }
  }

  @JavascriptInterface
  public synchronized void close() {
    if (band != null) band.close();
    band = null;
  }

  /** Con qué direcciones llegan los demás hasta este equipo, separadas por un espacio. */
  @JavascriptInterface
  public String addresses() {
    return String.join(" ", Band.addresses());
  }

  /** Quién dirige en este wifi. Lleva hasta tres segundos: la respuesta le llega a la página como un mensaje. */
  @JavascriptInterface
  public void find() {
    new Thread(() -> tell("found " + String.join(" ", Band.find())), "banda: quién dirige").start();
  }

  /** Mientras se siga a otro equipo, o se le pidan canciones. */
  @JavascriptInterface
  public void near(boolean on) {
    wifi.hold(on);
  }

  @JavascriptInterface
  public synchronized void send(int who, String message) {
    if (band != null) band.send(who, message);
  }

  @JavascriptInterface
  public synchronized void drop(int who, int code) {
    if (band != null) band.drop(who, code);
  }

  /** La hora que se les da a los demás. */
  @JavascriptInterface
  public double clock() {
    return Band.clock();
  }

  @Override
  public void joined(int who, String code) {
    tell("joined " + who + " " + code);
  }

  @Override
  public void said(int who, String message) {
    tell("said " + who + " " + message);
  }

  @Override
  public void left(int who) {
    tell("left " + who + " ");
  }

  /** El navegador de adentro solo se puede tocar desde el hilo de la pantalla. */
  private void tell(String news) {
    web.post(() -> web.postWebMessage(new WebMessage(news), page));
  }
}
