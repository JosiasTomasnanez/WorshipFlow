package app.worshipflow;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * El servidor de la banda, suelto, para probarlo en una computadora. Muestra los archivos de una carpeta y se
 * le habla por la consola: un pedido por renglón. Lo levanta `desk.ts`.
 */
final class Desk {
  private static final PrintStream OUT = new PrintStream(System.out, true, StandardCharsets.UTF_8);

  public static void main(String[] args) throws IOException {
    Path folder = Path.of(args[0]);
    int port = Integer.parseInt(args[1]);
    Band band = open(folder, port);
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    for (String line = in.readLine(); line != null; line = in.readLine()) {
      String[] order = line.split(" ", 3);
      int number = Integer.parseInt(order[1]);
      if (order[0].equals("send")) band.send(number, order[2]);
      if (order[0].equals("drop")) band.drop(number, Integer.parseInt(order[2]));
      if (order[0].equals("close") || order[0].equals("open")) band.close();
      if (order[0].equals("open")) band = open(folder, port);
      if (order[0].equals("find")) {
        List<InetAddress> here = List.of(InetAddress.getByName(order[2]));
        say("found " + String.join(" ", Nearby.find(number, here)));
      }
      if (order[0].equals("threads")) say("threads " + Thread.activeCount() + " ");
    }
    band.close();
  }

  private static Band open(Path folder, int port) throws IOException {
    Band band = new Band(name -> Files.newInputStream(folder.resolve(name)), new Band.Ear() {
      @Override
      public void joined(int who, String code) {
        say("joined " + who + " " + code);
      }

      @Override
      public void said(int who, String message) {
        say("said " + who + " " + message);
      }

      @Override
      public void left(int who) {
        say("left " + who + " ");
      }
    }, port);
    say("open " + band.port() + " " + ahead());
    return band;
  }

  private static synchronized void say(String line) {
    OUT.println(line);
  }

  /** Cuánto le lleva el reloj de la banda a la hora de la computadora, en milisegundos. */
  private static double ahead() {
    long before = System.currentTimeMillis();
    // Justo cuando cambia: si no, podría estar errado por un milisegundo.
    long now = before;
    while (now == before) now = System.currentTimeMillis();
    return Band.clock() - now;
  }
}
