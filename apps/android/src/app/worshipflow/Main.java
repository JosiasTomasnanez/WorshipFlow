package app.worshipflow;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.ViewTreeObserver;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.StringJoiner;

/**
 * La misma app web, adentro de un navegador propio. Todo sale de los archivos que trae el instalador:
 * no necesita internet ni la primera vez.
 */
public final class Main extends Activity {
  /** Android reserva este nombre para archivos de la app: ninguna página de internet lo puede usar. */
  private static final String HOST = "appassets.androidplatform.net";
  /** Con estos números vuelven los archivos elegidos, y el lugar donde guardar uno. */
  private static final int CHOOSING = 1;
  private static final int SAVING = 2;
  private static final int ASKING = 3;

  /** Lo más que se sostiene el logo quieto esperando a la página, en milisegundos. */
  private static final int PATIENCE = 2500;

  private WebView web;

  /** La página ya tiene algo para mostrar. */
  private boolean ready;

  /** Los demás equipos del wifi que están mirando. */
  private BandBridge band;

  /** Lo armado, la mezcla y cómo se ven los acordes. */
  private SharedPreferences memory;

  /** Está sonando: «atrás» no hace nada. La página lo avisa desde otro hilo. */
  private volatile boolean held;

  /** La página está esperando que elijan archivos. */
  private ValueCallback<Uri[]> waiting;

  /** La página está esperando que dejen usar el micrófono, o la cámara. */
  private PermissionRequest asking;

  /** Los que mandaron desde otra app, hasta que se los cargue. */
  private volatile Uri[] received = new Uri[0];

  /** La página está por pedirlos: no hay nada que preguntar. */
  private volatile boolean handing;

  /** El que se está guardando afuera de la app. Lo escribe la página, de a pedazos. */
  private Saving saving;

  @Override
  protected void onCreate(Bundle state) {
    // El logo de la entrada es el fondo de la ventana: con la app abierta ya no va.
    setTheme(R.style.App);
    super.onCreate(state);
    // Los botones de volumen mueven el de la música aunque todavía no suene nada.
    setVolumeControlStream(AudioManager.STREAM_MUSIC);
    // Así se puede probar en un emulador la misma app que se instala, y no una parecida.
    WebView.setWebContentsDebuggingEnabled(true);

    memory = getSharedPreferences("memoria", MODE_PRIVATE);
    web = new WebView(this);
    web.setBackgroundColor(getColor(R.color.background));
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setWebViewClient(new Pages());
    web.setWebChromeClient(new Files());
    web.addJavascriptInterface(new Shell(), "shell");
    band = new BandBridge(web, Uri.parse("https://" + HOST), getAssets()::open);
    web.addJavascriptInterface(band, "bandServer");
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setMediaPlaybackRequiresUserGesture(false);
    // A internet sale solo a pedirle a Google la carpeta de canciones, si conectaron una. Lo demás lo frena
    // `shouldInterceptRequest`.
    settings.setBlockNetworkLoads(false);
    // Un equipo de respaldo sigue al que dirige por el wifi, donde no hay `https`. Es lo único que la política de la
    // página deja abrir así.
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
    // La pantalla ya mide sus letras para que entren: agrandadas desde afuera quedarían cortadas.
    settings.setTextZoom(100);
    setContentView(web);
    holdOpening();
    // Si Android la rehace, lo que mandaron ya se ofreció.
    if (state == null) receive(getIntent());
    web.loadUrl("https://" + HOST + "/");
  }

  /**
   * El logo quieto se queda hasta que la página dibuje el suyo, que es igual y está en el mismo lugar. Si no, entre uno y
   * otro se vería la pantalla vacía.
   */
  private void holdOpening() {
    long until = SystemClock.uptimeMillis() + PATIENCE;
    ViewTreeObserver.OnPreDrawListener hold =
        new ViewTreeObserver.OnPreDrawListener() {
          @Override
          public boolean onPreDraw() {
            if (!ready && SystemClock.uptimeMillis() < until) return false;
            web.getViewTreeObserver().removeOnPreDrawListener(this);
            return true;
          }
        };
    web.getViewTreeObserver().addOnPreDrawListener(hold);
  }

  /** Ya estaba abierta, y le mandan algo desde otra app. */
  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    if (!receive(intent)) return;
    if (held) Toast.makeText(this, R.string.later, Toast.LENGTH_LONG).show();
    tell(held ? "received later" : "received");
  }

  private boolean receive(Intent intent) {
    // Al volver a entrar desde las apps recientes llega otra vez lo mismo de aquel día.
    boolean old = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
    Uri[] files = files(intent);
    if (old || files.length == 0) return false;
    received = files;
    return true;
  }

  private void tell(String news) {
    web.postWebMessage(new WebMessage(news), Uri.parse("https://" + HOST));
  }

  private String nameOf(Uri file) {
    String[] name = {OpenableColumns.DISPLAY_NAME};
    try (Cursor found = getContentResolver().query(file, name, null, null, null)) {
      if (found != null && found.moveToFirst() && !found.isNull(0)) {
        return found.getString(0).replaceAll("\\s+", " ");
      }
    } catch (RuntimeException refused) {
      // La otra app contesta cualquier cosa, o ya no lo presta. Al cargarlo se va a ver.
    }
    return "Sin nombre";
  }

  @Override
  public void onBackPressed() {
    if (held) return;
    // Desde el inicio sale de la app, aunque antes se haya pasado por otras pantallas.
    String address = web.getUrl();
    String screen = address == null ? null : Uri.parse(address).getFragment();
    boolean home = screen == null || screen.isEmpty() || screen.equals("inicio");
    if (!home && web.canGoBack()) web.goBack();
    else moveTaskToBack(true);
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request == CHOOSING) chosen(data == null ? null : files(data));
    if (request == SAVING) place(data == null ? null : data.getData());
  }

  /** Ya eligieron dónde va, o se arrepintieron: hay que contestarle a la página en los dos casos. */
  private synchronized void place(Uri file) {
    dropSaving();
    if (file != null) saving = Saving.open(getContentResolver(), file);
    tell(saving == null ? "saving no" : "saving yes");
  }

  /** Lo que quedó por la mitad no sirve. */
  private synchronized void dropSaving() {
    if (saving != null) saving.close(false);
    saving = null;
  }

  /** Hay que contestar siempre, aunque no hayan elegido nada: si no, el botón no vuelve a andar. */
  private void chosen(Uri[] files) {
    if (waiting != null) waiting.onReceiveValue(files);
    waiting = null;
  }

  private static Uri[] files(Intent data) {
    List<Uri> all = new ArrayList<>();
    ClipData several = data.getClipData();
    if (several == null) all.add(data.getData());
    else for (int n = 0; n < several.getItemCount(); n++) all.add(several.getItemAt(n).getUri());
    // Otra app podría contestar con la dirección de un archivo de esta.
    all.removeIf(file -> file == null || !ContentResolver.SCHEME_CONTENT.equals(file.getScheme()));
    return all.toArray(new Uri[0]);
  }

  @Override
  protected void onDestroy() {
    keep(Sounding.class, false);
    keep(Working.class, false);
    dropSaving();
    band.near(false);
    band.close();
    web.destroy();
    super.onDestroy();
  }

  private void keep(Class<? extends Alive> which, boolean on) {
    Intent service = new Intent(this, which);
    try {
      if (on) startForegroundService(service);
      else stopService(service);
    } catch (IllegalStateException refused) {
      // Desde el fondo no se puede empezar. Anda igual mientras la app esté a la vista.
    }
  }

  private void open(Intent other) {
    try {
      startActivity(other);
    } catch (ActivityNotFoundException none) {
      // No hay con qué abrirlo, y no hay nada mejor para ofrecer.
    }
  }

  private static boolean ours(Uri address) {
    return HOST.equals(address.getHost());
  }

  private static WebResourceResponse file(String name, java.io.InputStream content) {
    String type = "application/octet-stream";
    String text = null;
    switch (name.substring(name.lastIndexOf('.') + 1)) {
      case "html": type = "text/html"; text = "utf-8"; break;
      case "css": type = "text/css"; text = "utf-8"; break;
      case "js": type = "text/javascript"; text = "utf-8"; break;
      case "txt": type = "text/plain"; text = "utf-8"; break;
      case "svg": type = "image/svg+xml"; break;
      case "png": type = "image/png"; break;
      case "wasm": type = "application/wasm"; break;
      case "woff2": type = "font/woff2"; break;
      default: break;
    }
    return new WebResourceResponse(type, text, content);
  }

  private static WebResourceResponse nothing(int status, String reason) {
    return new WebResourceResponse("text/plain", "utf-8", status, reason,
        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
  }

  /** De ahí se leen las carpetas de Google Drive. */
  private static boolean isFolder(Uri address) {
    return "https".equals(address.getScheme()) && "www.googleapis.com".equals(address.getHost());
  }

  private final class Pages extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      Uri address = request.getUrl();
      // Los dibujitos que van escritos en la misma página también pasan por acá, y no salen a ningún lado.
      if (isFolder(address) || !String.valueOf(address.getScheme()).startsWith("http")) return null;
      if (!ours(address)) return nothing(403, "Forbidden");
      String path = address.getPath();
      String name = path == null || path.equals("/") ? "index.html" : path.substring(1);
      try {
        return file(name, getAssets().open(name));
      } catch (IOException missing) {
        return nothing(404, "Not Found");
      }
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      if (ours(request.getUrl())) return false;
      open(new Intent(Intent.ACTION_VIEW, request.getUrl()));
      return true;
    }

    /** Página nueva: de lo que hubiera antes ya no suena ni trabaja nada. */
    @Override
    public void onPageStarted(WebView view, String address, Bitmap icon) {
      held = false;
      keep(Sounding.class, false);
      keep(Working.class, false);
      band.near(false);
    }

    @Override
    public void onPageCommitVisible(WebView view, String address) {
      ready = true;
    }

    /** Por si lo de arriba no llega: con la pantalla retenida, puede que no avise. */
    @Override
    public void onPageFinished(WebView view, String address) {
      ready = true;
    }

    /** El navegador se cerró, casi siempre por falta de memoria. Mejor empezar de nuevo que cerrarse. */
    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      recreate();
      return true;
    }
  }

  /** Lo que el navegador de adentro no resuelve solo: elegir archivos y dar permisos. */
  private final class Files extends WebChromeClient {
    /**
     * Se dan tres: el de los teclados MIDI enchufados, el del micrófono, para grabar la voz guía, y el de la cámara, para
     * entrar a la banda. La página es siempre la de la app.
     */
    @Override
    public void onPermissionRequest(PermissionRequest asked) {
      String[] keyboards = {PermissionRequest.RESOURCE_MIDI_SYSEX};
      if (Arrays.equals(asked.getResources(), keyboards)) {
        asked.grant(keyboards);
        return;
      }
      String permission = permissionFor(asked);
      if (permission == null) {
        asked.deny();
        return;
      }
      answer();
      asking = asked;
      if (has(permission)) answer();
      else requestPermissions(new String[] {permission}, ASKING);
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest asked) {
      if (asked == asking) asking = null;
    }

    @Override
    public boolean onShowFileChooser(
        WebView view, ValueCallback<Uri[]> page, FileChooserParams asked) {
      chosen(null);
      if (handing) {
        handing = false;
        page.onReceiveValue(received);
        received = new Uri[0];
        return true;
      }
      waiting = page;
      // Sin filtro: cada celular le dice de otra forma a un ZIP o a un FLAC, y no se dejarían elegir.
      Intent choose = new Intent(Intent.ACTION_GET_CONTENT)
          .addCategory(Intent.CATEGORY_OPENABLE)
          .setType("*/*")
          .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
      try {
        startActivityForResult(choose, CHOOSING);
      } catch (ActivityNotFoundException none) {
        chosen(null);
      }
      return true;
    }
  }

  /** El que hay que pedirle a la persona, o `null` si es algo que la app no usa. */
  private static String permissionFor(PermissionRequest asked) {
    String[] microphone = {PermissionRequest.RESOURCE_AUDIO_CAPTURE};
    String[] camera = {PermissionRequest.RESOURCE_VIDEO_CAPTURE};
    if (Arrays.equals(asked.getResources(), microphone)) return Manifest.permission.RECORD_AUDIO;
    return Arrays.equals(asked.getResources(), camera) ? Manifest.permission.CAMERA : null;
  }

  private boolean has(String permission) {
    return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
  }

  /** Le contesta a la página si puede usar lo que pidió. */
  private void answer() {
    if (asking == null) return;
    if (has(permissionFor(asking))) asking.grant(asking.getResources());
    else asking.deny();
    asking = null;
  }

  @Override
  public void onRequestPermissionsResult(int request, String[] names, int[] answers) {
    if (request == ASKING) answer();
  }

  /** Por dónde sale la música. Hasta Android 12 no lo dice: se mira qué hay conectado, y el cable va primero. */
  private static String output(AudioManager audio) {
    if (Build.VERSION.SDK_INT >= 33) {
      AudioAttributes music =
          new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build();
      List<AudioDeviceInfo> used = audio.getAudioDevicesForAttributes(music);
      return used.isEmpty() ? "other" : kind(used.get(0));
    }
    List<String> kinds = new ArrayList<>();
    for (AudioDeviceInfo device : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
      kinds.add(kind(device));
    }
    for (String kind : new String[] {"wired", "usb", "bluetooth", "speaker"}) {
      if (kinds.contains(kind)) return kind;
    }
    return "other";
  }

  private static String kind(AudioDeviceInfo device) {
    switch (device.getType()) {
      case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
      case AudioDeviceInfo.TYPE_WIRED_HEADSET:
      case AudioDeviceInfo.TYPE_LINE_ANALOG:
        return "wired";
      case AudioDeviceInfo.TYPE_USB_DEVICE:
      case AudioDeviceInfo.TYPE_USB_HEADSET:
      case AudioDeviceInfo.TYPE_USB_ACCESSORY:
        return "usb";
      case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
      case AudioDeviceInfo.TYPE_BLE_HEADSET:
      case AudioDeviceInfo.TYPE_BLE_SPEAKER:
        return "bluetooth";
      case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
        return "speaker";
      default:
        return "other";
    }
  }

  /** Lo que la página le puede pedir al celular. Del otro lado está `apps/web/src/ui/shell.ts`. */
  final class Shell {
    @JavascriptInterface
    public String device() {
      return Build.MANUFACTURER + " " + Build.MODEL;
    }

    /** Volumen, por dónde sale y si suenan los avisos de otras apps, como «90 wired quiet». */
    @JavascriptInterface
    public String sound() {
      AudioManager audio = getSystemService(AudioManager.class);
      int most = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
      int volume = audio.isVolumeFixed()
          ? 100
          : Math.round(100f * audio.getStreamVolume(AudioManager.STREAM_MUSIC) / most);
      boolean quiet = audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL
          || getSystemService(NotificationManager.class).getCurrentInterruptionFilter()
              > NotificationManager.INTERRUPTION_FILTER_ALL;
      return volume + " " + output(audio) + (quiet ? " quiet" : " loud");
    }

    @JavascriptInterface
    public void share(String text) {
      Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain");
      open(Intent.createChooser(send.putExtra(Intent.EXTRA_TEXT, text), null));
    }

    @JavascriptInterface
    public void sounding(boolean on) {
      keep(Sounding.class, on);
    }

    @JavascriptInterface
    public void working(boolean on) {
      keep(Working.class, on);
    }

    @JavascriptInterface
    public void hold(boolean on) {
      held = on;
    }

    /** Pregunta dónde. La respuesta le llega a la página como un mensaje. */
    @JavascriptInterface
    public void save(String name) {
      Intent choose = new Intent(Intent.ACTION_CREATE_DOCUMENT)
          .addCategory(Intent.CATEGORY_OPENABLE)
          .setType("application/zip")
          .putExtra(Intent.EXTRA_TITLE, name);
      runOnUiThread(() -> {
        try {
          startActivityForResult(choose, SAVING);
        } catch (ActivityNotFoundException none) {
          place(null);
        }
      });
    }

    @JavascriptInterface
    public boolean write(String piece) {
      synchronized (Main.this) {
        return saving != null && saving.write(piece);
      }
    }

    @JavascriptInterface
    public boolean saved(boolean whole) {
      synchronized (Main.this) {
        boolean done = saving != null && saving.close(whole);
        saving = null;
        return done;
      }
    }

    /** Cómo se llaman los que mandaron desde otra app, uno por renglón. */
    @JavascriptInterface
    public String received() {
      StringJoiner names = new StringJoiner("\n");
      for (Uri file : received) names.add(nameOf(file));
      return names.toString();
    }

    /** El próximo pedido de elegir archivos se contesta con esos. */
    @JavascriptInterface
    public void hand() {
      handing = received.length > 0;
    }

    @JavascriptInterface
    public String getItem(String key) {
      return memory.getString(key, null);
    }

    @JavascriptInterface
    public void setItem(String key, String value) {
      memory.edit().putString(key, value).apply();
    }

    @JavascriptInterface
    public void removeItem(String key) {
      memory.edit().remove(key).apply();
    }
  }
}
