/** Varias pistas sumadas en una sola lista, para escucharlas juntas sin tenerlas todas en la memoria. */
export class Sum {
  total = new Float32Array(0);

  add(samples: Float32Array) {
    const before = this.total;
    if (samples.length > before.length) {
      this.total = new Float32Array(samples.length);
      this.total.set(before);
    }
    const { total } = this;
    for (let n = 0; n < samples.length; n++) (total[n] as number) += samples[n] as number;
  }
}
