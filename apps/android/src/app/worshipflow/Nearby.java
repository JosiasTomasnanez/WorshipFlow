package app.worshipflow;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketAddress;
import java.net.SocketException;
import java.net.StandardProtocolFamily;
import java.net.StandardSocketOptions;
import java.nio.ByteBuffer;
import java.nio.channels.DatagramChannel;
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
  private static final int[] TURNS = {0, 250, 700, 1500};
  /** Cuánto se espera si no contesta nadie, y cuánto a los demás desde que contestó uno. */
  private static final int PATIENCE = 2600;
  private static final int REST = 300;
  /** Cada cuánto se mira si llegó algo. */
  private static final int BREATH = 10;
  /** Hasta cuántos equipos se les pregunta de a uno. En una red más grande que eso, solo a los de cerca. */
  private static final int MOST = 512;
  /** A cuántos se les pregunta por el mismo canal. */
  private static final int CROWD = 128;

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

  /** Los que dirigen en este wifi, con su puerto, como «192.168.0.12:7070». Tarda menos de tres segundos. */
  static List<String> find(int port) {
    return find(port, around());
  }

  static List<String> find(int port, Collection<InetAddress> around) {
    Set<String> found = new LinkedHashSet<>();
    if (around.isEmpty()) return new ArrayList<>();
    List<DatagramChannel> asked = new ArrayList<>();
    try {
      long start = System.nanoTime();
      long until = PATIENCE;
      for (int turn = 0; ; ) {
        long now = (System.nanoTime() - start) / 1_000_000;
        if (now >= until) break;
        if (turn < TURNS.length && now >= TURNS[turn]) {
          ask(asked, around, port);
          turn++;
        }
        boolean none = found.isEmpty();
        for (DatagramChannel one : asked) hear(one, found);
        if (none && !found.isEmpty()) until = Math.min(until, now + REST);
        Thread.sleep(BREATH);
      }
    } catch (IOException | InterruptedException none) {
      // Sin red no hay a quién preguntarle.
    } finally {
      for (DatagramChannel one : asked) hangUp(one);
    }
    return new ArrayList<>(found);
  }

  /** Lee lo que haya llegado, sin esperar. */
  private static void hear(DatagramChannel channel, Set<String> found) {
    ByteBuffer said = ByteBuffer.allocate(64);
    try {
      for (SocketAddress who = channel.receive(said); who != null; who = channel.receive(said)) {
        said.flip();
        String door = doorIn(StandardCharsets.US_ASCII.decode(said).toString());
        if (door != null) found.add(hostOf(who) + ":" + door);
        said.clear();
      }
    } catch (IOException missed) {
      // Los demás, puede que sí hayan contestado.
    }
  }

  private static String hostOf(SocketAddress who) {
    return ((InetSocketAddress) who).getAddress().getHostAddress();
  }

  private static String doorIn(String text) {
    if (!text.startsWith(ANSWER)) return null;
    String door = text.substring(ANSWER.length());
    return door.matches("\\d{1,5}") ? door : null;
  }

  /**
   * Les pregunta a todos, sin esperar a ninguno. Lo que va a una dirección donde no hay nadie queda guardado unos segundos, y
   * eso llena lo que le toca a cada canal: de ahí que vaya uno cada tantas, y uno nuevo cada vez.
   */
  private static void ask(List<DatagramChannel> asked, Collection<InetAddress> around, int port)
      throws IOException {
    int count = 0;
    DatagramChannel channel = null;
    for (InetAddress one : around) {
      if (count++ % CROWD == 0) {
        channel = DatagramChannel.open(StandardProtocolFamily.INET);
        asked.add(channel);
        channel.configureBlocking(false);
        channel.setOption(StandardSocketOptions.SO_BROADCAST, true);
        channel.bind(null);
      }
      try {
        channel.send(ByteBuffer.wrap(ASK), new InetSocketAddress(one, port));
      } catch (IOException | RuntimeException unreachable) {
        // A esa no se llega. Las demás, puede que sí.
      }
    }
  }

  private static void hangUp(DatagramChannel channel) {
    try {
      channel.close();
    } catch (IOException closed) {
      // Ya estaba.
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
