package app.worshipflow;

import java.util.List;

/** Para `scripts/test-nearby.sh`: dirige en este equipo, o busca quién dirige en el resto de la red. */
final class Around {
  public static void main(String[] order) throws Exception {
    if (order[0].equals("lead")) {
      new Nearby(7070, 7070);
      Thread.sleep(60_000);
      return;
    }
    long start = System.nanoTime();
    List<String> found = Nearby.find(7070);
    System.out.println(found + " en " + (System.nanoTime() - start) / 1_000_000 + " ms");
    if (!found.equals(List.of(order[1]))) System.exit(1);
  }
}
