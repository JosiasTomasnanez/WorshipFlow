package app.worshipflow;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Para entrar a la banda sin escribir ninguna dirección: uno pregunta en todo el wifi quién dirige, y el que dirige
 * contesta en qué puerto atiende. El código no viaja por acá. En la compu lo hace `nearby.rs`, con las mismas palabras.
 *
 * Tampoco usa nada de Android.
 */
final class Nearby implements AutoCloseable {
  private static final byte[] ASK = bytes("worshipflow?");
  private static final String ANSWER = "worshipflow ";
  /** Cuándo se pregunta, en milisegundos. Un celular con el wifi dormido puede perderse la primera. */
  private static final int[] TURNS = {0, 250, 700};
  /** Cuánto se espera si no contesta nadie, y cuánto a los demás desde que contestó uno. */
  private static final int PATIENCE = 1600;
  private static final int REST = 300;
  /** Hasta cuántos equipos se les pregunta de a uno. En una red más grande que eso, solo a los de cerca. */
  private static final int MOST = 1024;

  private final DatagramSocket socket;

  /** Contesta que en este equipo atiende la puerta `door`. Falla si otra app está usando ese puerto. */
  Nearby(int port, int door) throws IOException {
    socket = new DatagramSocket(port);
    byte[] answer = bytes(ANSWER + door);
    Thread thread = new Thread(() -> attend(answer), "banda: acá estoy");
    thread.setDaemon(true);
    thread.start();
  }

  private void attend(byte[] answer) {
    // Uno más de lo que mide la pregunta: así una más larga no se confunde con ella.
    DatagramPacket asked = new DatagramPacket(new byte[ASK.length + 1], ASK.length + 1);
    while (!socket.isClosed()) {
      try {
        asked.setLength(ASK.length + 1);
        socket.receive(asked);
        ByteBuffer said = ByteBuffer.wrap(asked.getData(), 0, asked.getLength());
        if (!said.equals(ByteBuffer.wrap(ASK))) continue;
        socket.send(new DatagramPacket(answer, answer.length, asked.getSocketAddress()));
      } catch (IOException | RuntimeException missed) {
        // Se fue antes de la respuesta, o se dejó de compartir.
      }
    }
  }

  @Override
  public void close() {
    socket.close();
  }

  /** Los que dirigen en este wifi, con su puerto, como «192.168.0.12:7070». Tarda menos de dos segundos. */
  static List<String> find(int port) {
    return find(port, around());
  }

  static List<String> find(int port, Collection<InetAddress> around) {
    Set<String> found = new LinkedHashSet<>();
    if (around.isEmpty()) return new ArrayList<>();
    try (DatagramSocket socket = new DatagramSocket()) {
      socket.setBroadcast(true);
      long start = System.nanoTime();
      long until = PATIENCE;
      DatagramPacket said = new DatagramPacket(new byte[64], 64);
      for (int turn = 0; ; ) {
        long now = (System.nanoTime() - start) / 1_000_000;
        if (now >= until) break;
        if (turn < TURNS.length && now >= TURNS[turn]) {
          ask(socket, around, port);
          turn++;
          continue;
        }
        long wait = turn < TURNS.length ? Math.min(until, TURNS[turn]) - now : until - now;
        socket.setSoTimeout((int) Math.max(1, wait));
        try {
          said.setLength(64);
          socket.receive(said);
        } catch (SocketTimeoutException nobody) {
          continue;
        }
        String door = doorIn(said);
        if (door == null) continue;
        if (found.isEmpty()) until = Math.min(until, (System.nanoTime() - start) / 1_000_000 + REST);
        found.add(said.getAddress().getHostAddress() + ":" + door);
      }
    } catch (IOException none) {
      // Sin red no hay a quién preguntarle.
    }
    return new ArrayList<>(found);
  }

  private static String doorIn(DatagramPacket said) {
    String text = new String(said.getData(), 0, said.getLength(), StandardCharsets.US_ASCII);
    if (!text.startsWith(ANSWER)) return null;
    String door = text.substring(ANSWER.length());
    return door.matches("\\d{1,5}") ? door : null;
  }

  private static void ask(DatagramSocket socket, Collection<InetAddress> around, int port) {
    for (InetAddress one : around) {
      try {
        socket.send(new DatagramPacket(ASK, ASK.length, one, port));
      } catch (IOException | RuntimeException unreachable) {
        // A esa no se llega. Las demás, puede que sí.
      }
    }
  }

  /**
   * A quiénes preguntarles: a todos juntos y a cada uno. Hay routers que no dejan pasar lo que es para todos, y celulares
   * que no lo escuchan.
   */
  private static Collection<InetAddress> around() {
    Set<InetAddress> all = new LinkedHashSet<>();
    Set<InetAddress> own = new LinkedHashSet<>();
    try {
      for (NetworkInterface one : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!Band.isNear(one)) continue;
        for (InterfaceAddress address : one.getInterfaceAddresses()) {
          if (!(address.getAddress() instanceof Inet4Address)) continue;
          own.add(address.getAddress());
          if (address.getBroadcast() != null) all.add(address.getBroadcast());
          all.addAll(neighbors((Inet4Address) address.getAddress(), address.getNetworkPrefixLength()));
        }
      }
    } catch (SocketException unknown) {
      // Sin red no hay ninguno.
    }
    // Este mismo equipo también puede estar compartiendo, y no es a quien buscan.
    all.removeAll(own);
    return all;
  }

  static List<InetAddress> neighbors(Inet4Address own, int prefix) {
    int size = prefix >= 1 && prefix <= 32 ? 32 - prefix : 8;
    if (1L << size > MOST) size = 8;
    int count = 1 << size;
    int here = ByteBuffer.wrap(own.getAddress()).getInt();
    int first = here & -count;
    List<InetAddress> all = new ArrayList<>();
    // La primera y la última no son de nadie.
    for (int next = first + 1; next < first + count - 1; next++) {
      try {
        byte[] address = ByteBuffer.allocate(4).putInt(next).array();
        if (next != here) all.add(InetAddress.getByAddress(address));
      } catch (IOException never) {
        throw new IllegalStateException(never);
      }
    }
    return all;
  }

  private static byte[] bytes(String text) {
    return text.getBytes(StandardCharsets.US_ASCII);
  }
}
