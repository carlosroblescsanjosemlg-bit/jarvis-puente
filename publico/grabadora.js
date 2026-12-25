// Pasa a la web lo que oye el micrófono, en bloques de unos 20 ms. La salida se queda en silencio.
registerProcessor("grabadora", class extends AudioWorkletProcessor {
  bloque = new Float32Array(1024);
  n = 0;
  process([entrada]) {
    const canal = entrada[0];
    if (canal) for (const x of canal) {
      this.bloque[this.n++] = x;
      if (this.n === this.bloque.length) { this.port.postMessage(this.bloque.slice()); this.n = 0; }
    }
    return true;
  }
});
