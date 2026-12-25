// Hands the microphone's sound to the page in pieces of about a tenth of a second.
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(1600);
    this.used = 0;
  }
  process(inputs) {
    for (const v of inputs[0][0] ?? []) {
      this.buffer[this.used++] = Math.max(-1, Math.min(1, v)) * 32767;
      if (this.used === this.buffer.length) {
        this.port.postMessage(this.buffer.slice());
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic', Mic);
