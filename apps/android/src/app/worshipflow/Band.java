package app.worshipflow;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;

/**
 * Les muestra una página a los demás equipos del wifi, y lleva los mensajes entre ellos y el que dirige. No
 * entiende lo que se dicen: quién entra y qué puede hacer lo decide `apps/web/src/band/host.ts`.
 *
 * No usa nada de Android, así se lo puede probar también en una computadora.
 */
final class Band implements AutoCloseable {
  /** Los archivos de la app. */
  interface Files {
    InputStream open(String name) throws IOException;
  }

  /** Se entera de lo que pasa con cada equipo, que es un número. Lo llaman desde varios hilos. */
  interface Ear {
    /** Entró, y mandó esto en la dirección. */
    void joined(int who, String code);

    void said(int who, String message);

    void left(int who);
  }

  /** Fácil de escribir a mano. Si otra app lo está usando, se prueba con los que siguen. */
  private static final int PORT = 7070;
  /** Muchos más de los que entran en una banda, y pocos para un celular. */
  private static final int MOST = 60;
  /** Lo que se espera a que un equipo diga algo, en milisegundos. Los que miran preguntan la hora seguido. */
  private static final int PATIENCE = 20_000;
  /** Un equipo que no llega a leer lo que se le manda vuelve a entrar, y recibe solo lo último. */
  private static final int WAITING = 64;
  private static final int LONGEST_HEAD = 16_384;
  private static final int LONGEST_MESSAGE = 16_384;

  /** Una dirección con números. Con un nombre, podría ser una página de internet que se hace pasar. */
  private static final Pattern HOST =
      Pattern.compile("(localhost|\\d{1,3}(\\.\\d{1,3}){3})(:\\d{1,5})?");
  /** Lo que se puede pedir: nada de otras carpetas. */
  private static final Pattern NAME = Pattern.compile("(assets/)?[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)+");
  private static final String PAGE = "banda.html";
  /** Desde dónde se abre la app en Android y en una compu. Ninguna otra página puede decir que es estas. */
  private static final List<String> APPS =
      Arrays.asList("https://appassets.androidplatform.net", "http://localhost:7077");

  private static final int TEXT = 1;
  private static final int CLOSE = 8;
  private static final int PING = 9;
  private static final int PONG = 10;

  /** Nunca se repite un número, aunque se deje de compartir y se empiece de nuevo. */
  private static final AtomicInteger LAST = new AtomicInteger();

  private final Files files;
  private final Ear ear;
  private final ServerSocket server;
  /** `null` si no se pudo: los demás escriben la dirección. */
  private final Nearby nearby;
  private final Map<String, byte[]> read = new ConcurrentHashMap<>();
  private final Map<Integer, Peer> peers = new ConcurrentHashMap<>();
  private final AtomicInteger open = new AtomicInteger();

  Band(Files files, Ear ear) throws IOException {
    this(files, ear, PORT);
  }

  Band(Files files, Ear ear, int favorite) throws IOException {
    this.files = files;
    this.ear = ear;
    server = listen(favorite);
    nearby = answer(favorite, port());
    run("banda", this::accept);
  }

  private static Nearby answer(int favorite, int door) {
    try {
      return new Nearby(favorite, door);
    } catch (IOException taken) {
      return null;
    }
  }

  /** Los que dirigen en este wifi, sin contar a este equipo. */
  static List<String> find() {
    return Nearby.find(PORT);
  }

  private static ServerSocket listen(int favorite) throws IOException {
    IOException busy = null;
    // El último es el que dé el sistema: alguno siempre hay.
    for (int port : new int[] {favorite, favorite + 1, favorite + 2, 0}) {
      ServerSocket socket = new ServerSocket();
      try {
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(port));
        return socket;
      } catch (IOException taken) {
        socket.close();
        busy = taken;
      }
    }
    throw busy;
  }

  int port() {
    return server.getLocalPort();
  }

  /** La hora que comparten todos, en milisegundos. No salta aunque el celular cambie la suya. */
  static double clock() {
    return System.nanoTime() / 1e6;
  }

  /** Lo que tienen que escribir los demás, de lo más probable a lo menos: el wifi, y el que arma el celular. */
  static List<String> addresses() {
    List<String> wifi = new ArrayList<>();
    List<String> others = new ArrayList<>();
    try {
      for (NetworkInterface one : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!isNear(one)) continue;
        String name = one.getName();
        for (InetAddress address : Collections.list(one.getInetAddresses())) {
          if (!(address instanceof Inet4Address) || !address.isSiteLocalAddress()) continue;
          (name.equals("wlan0") ? wifi : others).add(address.getHostAddress());
        }
      }
    } catch (SocketException unknown) {
      // Sin red no hay ninguna.
    }
    wifi.addAll(others);
    return wifi;
  }

  /** Por ahí puede llegar alguien de la banda: no son los datos del celular ni una red privada. */
  static boolean isNear(NetworkInterface one) throws SocketException {
    boolean inner = one.getName().matches("(rmnet|ccmni|tun|ppp|dummy).*");
    return one.isUp() && !one.isLoopback() && !inner;
  }

  /** Le manda algo. Si ya se fue, no pasa nada. */
  void send(int who, String message) {
    Peer peer = peers.get(who);
    if (peer != null) peer.send(frame(TEXT, message.getBytes(StandardCharsets.UTF_8)));
  }

  /** Lo desconecta, y le dice por qué con un número. */
  void drop(int who, int code) {
    Peer peer = peers.get(who);
    if (peer != null) peer.send(frame(CLOSE, new byte[] {(byte) (code >> 8), (byte) code}));
  }

  @Override
  public void close() {
    hangUp(server);
    if (nearby != null) nearby.close();
    for (Peer peer : peers.values()) hangUp(peer.socket);
  }

  private static void hangUp(AutoCloseable line) {
    try {
      line.close();
    } catch (Exception already) {
      // Ya estaba cortada.
    }
  }

  private static void run(String name, Runnable work) {
    Thread thread = new Thread(() -> {
      try {
        work.run();
      } catch (RuntimeException odd) {
        // Android cierra la app entera si se escapa un error, y puede estar sonando.
      }
    }, name);
    thread.setDaemon(true);
    thread.start();
  }

  private void accept() {
    while (!server.isClosed()) {
      try {
        Socket socket = server.accept();
        if (open.incrementAndGet() > MOST) {
          open.decrementAndGet();
          hangUp(socket);
        } else {
          run("banda: uno", () -> attend(socket));
        }
      } catch (IOException missed) {
        // Se fue antes de que lo atendieran, o se dejó de compartir.
      }
    }
  }

  private void attend(Socket socket) {
    try {
      socket.setTcpNoDelay(true);
      socket.setSoTimeout(PATIENCE);
      DataInputStream in = new DataInputStream(new BufferedInputStream(socket.getInputStream()));
      Request request = Request.read(in);
      if (request != null) answer(request, socket, in);
    } catch (IOException gone) {
      // Se fue.
    } finally {
      hangUp(socket);
      open.decrementAndGet();
    }
  }

  private void answer(Request request, Socket socket, DataInputStream in) throws IOException {
    OutputStream out = socket.getOutputStream();
    String host = request.header("host");
    if (!request.method.equals("GET") || !HOST.matcher(host).matches()) {
      out.write(page(403, "text/plain", new byte[0], false));
    } else if (request.header("upgrade").equalsIgnoreCase("websocket")) {
      // Otra página, abierta en ese mismo equipo, no puede entrar por él. Las otras dos son esta misma app, en
      // Android y en una compu: la abre quien quiere quedar de respaldo.
      String origin = request.header("origin");
      if (origin.equals("http://" + host) || APPS.contains(origin)) join(request, socket, in);
      else out.write(page(403, "text/plain", new byte[0], false));
    } else {
      String name = request.path.equals("/") ? PAGE : request.path.substring(1);
      byte[] content = content(name);
      if (content == null) out.write(page(404, "text/plain", new byte[0], false));
      // Los de `assets` llevan en el nombre qué versión son.
      else out.write(page(200, type(name), content, name.startsWith("assets/")));
    }
    out.flush();
  }

  private byte[] content(String name) {
    if (!NAME.matcher(name).matches() || name.equals("index.html")) return null;
    byte[] known = read.get(name);
    if (known != null) return known;
    try (InputStream file = files.open(name)) {
      ByteArrayOutputStream whole = new ByteArrayOutputStream();
      byte[] part = new byte[16_384];
      for (int size = file.read(part); size >= 0; size = file.read(part)) whole.write(part, 0, size);
      read.put(name, whole.toByteArray());
      return whole.toByteArray();
    } catch (IOException missing) {
      return null;
    }
  }

  /** El tipo de un archivo, que el navegador necesita para saber qué hacer con él. */
  static String type(String name) {
    switch (name.substring(name.lastIndexOf('.') + 1)) {
      case "html": return "text/html";
      case "css": return "text/css";
      case "js": return "text/javascript";
      case "txt": return "text/plain";
      case "svg": return "image/svg+xml";
      case "png": return "image/png";
      case "mp4": return "video/mp4";
      case "webm": return "video/webm";
      case "wasm": return "application/wasm";
      case "woff2": return "font/woff2";
      default: return "application/octet-stream";
    }
  }

  private static byte[] page(int status, String type, byte[] content, boolean lasting) {
    String text = type.startsWith("text/") ? "; charset=utf-8" : "";
    String head = "HTTP/1.1 " + status + (status == 200 ? " OK" : " No") + "\r\n"
        + "Content-Type: " + type + text + "\r\n"
        + "Content-Length: " + content.length + "\r\n"
        + "Cache-Control: " + (lasting ? "public, max-age=31536000, immutable" : "no-store") + "\r\n"
        + "X-Content-Type-Options: nosniff\r\n"
        + "X-Frame-Options: DENY\r\n"
        + "Referrer-Policy: no-referrer\r\n"
        + "Connection: close\r\n\r\n";
    byte[] start = head.getBytes(StandardCharsets.ISO_8859_1);
    return ByteBuffer.allocate(start.length + content.length).put(start).put(content).array();
  }

  /** Lo que pide un navegador, sin lo que venga después. */
  private static final class Request {
    final String method;
    final String path;
    final String query;
    private final Map<String, String> headers = new HashMap<>();

    private Request(String head) {
      String[] lines = head.split("\r\n");
      String[] first = head.split("\\s", 3);
      method = first[0];
      String address = first[1];
      int mark = address.indexOf('?');
      path = mark < 0 ? address : address.substring(0, mark);
      query = mark < 0 ? "" : address.substring(mark + 1);
      for (String line : lines) {
        int colon = line.indexOf(':');
        if (colon < 0) continue;
        String name = line.substring(0, colon).toLowerCase(Locale.ROOT);
        headers.put(name, line.substring(colon + 1).trim());
      }
    }

    String header(String name) {
      return headers.getOrDefault(name, "");
    }

    /** `null` si se fue sin pedir nada: los navegadores abren conexiones por si acaso. */
    static Request read(InputStream in) throws IOException {
      ByteArrayOutputStream head = new ByteArrayOutputStream();
      // Termina con un renglón vacío.
      for (int ends = 0; ends < 4; ) {
        int next = in.read();
        if (next < 0 || head.size() > LONGEST_HEAD) return null;
        head.write(next);
        ends = next == "\r\n\r\n".charAt(ends) ? ends + 1 : next == '\r' ? 1 : 0;
      }
      return new Request(new String(head.toByteArray(), StandardCharsets.ISO_8859_1));
    }
  }

  /** Desde acá la conexión queda abierta, y los dos lados hablan cuando quieren. */
  private void join(Request request, Socket socket, DataInputStream in) throws IOException {
    OutputStream out = socket.getOutputStream();
    String key = request.header("sec-websocket-key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    String head = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
        + "Sec-WebSocket-Accept: " + digest(key) + "\r\n\r\n";
    out.write(head.getBytes(StandardCharsets.ISO_8859_1));
    out.flush();

    int who = LAST.incrementAndGet();
    Peer peer = new Peer(socket, out);
    peers.put(who, peer);
    run("banda: para uno", peer::deliver);
    try {
      ear.joined(who, request.query);
      for (String said = peer.hear(in); said != null; said = peer.hear(in)) {
        // La hora se contesta acá mismo: esperar a la página la volvería inservible.
        if (said.startsWith("t ")) peer.tell(said);
        else ear.said(who, said);
      }
    } finally {
      peers.remove(who);
      peer.end();
      ear.left(who);
    }
  }

  private static String digest(String text) {
    try {
      byte[] sum = MessageDigest.getInstance("SHA-1").digest(text.getBytes(StandardCharsets.ISO_8859_1));
      return Base64.getEncoder().encodeToString(sum);
    } catch (NoSuchAlgorithmException never) {
      throw new IllegalStateException(never);
    }
  }

  private static byte[] frame(int kind, byte[] body) {
    int size = body.length;
    ByteBuffer frame = ByteBuffer.allocate(size + (size < 126 ? 2 : size < 65_536 ? 4 : 10));
    frame.put((byte) (0x80 | kind));
    if (size < 126) frame.put((byte) size);
    else if (size < 65_536) frame.put((byte) 126).putShort((short) size);
    else frame.put((byte) 127).putLong(size);
    return frame.put(body).array();
  }

  /** Uno de los que miran. */
  private static final class Peer {
    final Socket socket;
    private final OutputStream out;
    private final BlockingQueue<byte[]> waiting = new ArrayBlockingQueue<>(WAITING);

    Peer(Socket socket, OutputStream out) {
      this.socket = socket;
      this.out = out;
    }

    /** Nunca espera: uno con mala señal no puede frenar a los demás. */
    void send(byte[] frame) {
      if (!waiting.offer(frame)) hangUp(socket);
    }

    /** Ya no está. El hilo que le mandaba cosas puede estar esperando la próxima, y nunca se enteraría. */
    void end() {
      hangUp(socket);
      waiting.clear();
      waiting.offer(frame(CLOSE, new byte[0]));
    }

    void deliver() {
      try {
        while (true) {
          byte[] frame = waiting.take();
          write(frame);
          if ((frame[0] & 0x0f) == CLOSE) break;
        }
      } catch (IOException | InterruptedException gone) {
        // Se fue.
      } finally {
        hangUp(socket);
      }
    }

    private void write(byte[] frame) throws IOException {
      synchronized (out) {
        out.write(frame);
        out.flush();
      }
    }

    /** Repite la pregunta con la hora al lado, tomada justo antes de mandarla. */
    void tell(String question) throws IOException {
      synchronized (out) {
        write(frame(TEXT, (question + " " + clock()).getBytes(StandardCharsets.UTF_8)));
      }
    }

    /** El próximo mensaje entero, o `null` si se despidió. */
    String hear(DataInputStream in) throws IOException {
      ByteArrayOutputStream whole = new ByteArrayOutputStream();
      while (true) {
        int first = in.readUnsignedByte();
        int second = in.readUnsignedByte();
        long length = second & 0x7f;
        if (length == 126) length = in.readUnsignedShort();
        else if (length == 127) length = in.readLong();
        // Un navegador siempre los manda tapados.
        boolean masked = (second & 0x80) != 0;
        if (!masked || length < 0 || whole.size() + length > LONGEST_MESSAGE) return null;
        byte[] mask = new byte[4];
        in.readFully(mask);
        byte[] part = new byte[(int) length];
        in.readFully(part);
        for (int n = 0; n < part.length; n++) part[n] ^= mask[n % 4];
        int kind = first & 0x0f;
        if (kind == CLOSE) return null;
        if (kind == PING) send(frame(PONG, part));
        if (kind >= CLOSE) continue;
        whole.write(part, 0, part.length);
        // Puede venir en varias partes.
        if ((first & 0x80) != 0) return new String(whole.toByteArray(), StandardCharsets.UTF_8);
      }
    }
  }
}
