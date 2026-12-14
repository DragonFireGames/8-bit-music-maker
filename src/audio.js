export class AudioEngine {
  constructor() {
    this.context = null;
    this.sampleCache = new Map();
    this.activeSources = new Set();
    this.sampleFiles = [];
    this.isReady = false;
  }

  async initialize(activateAudio = false) {
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("Web Audio is not supported by this browser.");
      this.context = new AudioContextClass();
    }
    if (activateAudio && this.context.state === "suspended") await this.context.resume();
    if (!this.sampleFiles.length) {
      const response = await fetch("./assets/asset-manifest.json");
      if (!response.ok) throw new Error(`Could not load sample manifest (${response.status}).`);
      const manifest = await response.json();
      this.sampleFiles = manifest.sampleBank.files;
    }
    this.isReady = true;
    return this.sampleFiles;
  }

  getInstrumentNames() {
    return [...new Set(this.sampleFiles
      .filter(file => file.path.includes("/instruments/"))
      .map(file => file.path.split("/")[3]))]
      .sort((a, b) => Number(a.split("-")[0]) - Number(b.split("-")[0]));
  }

  getSamplePath(instrument, midiNote) {
    const prefix = `assets/samples/instruments/${instrument}/`;
    const candidates = this.sampleFiles
      .filter(file => file.path.startsWith(prefix))
      .map(file => ({ path: file.path, midi: Number(file.path.split("/").pop().replace(".mp3", "")) }))
      .filter(file => Number.isFinite(file.midi));
    if (!candidates.length) return null;
    candidates.sort((a, b) => Math.abs(a.midi - midiNote) - Math.abs(b.midi - midiNote));
    return candidates[0];
  }

  async loadBuffer(path) {
    if (!this.sampleCache.has(path)) {
      const promise = fetch(`./${path}`)
        .then(response => {
          if (!response.ok) throw new Error(`Could not load audio sample: ${path} (${response.status}).`);
          return response.arrayBuffer();
        })
        .then(data => this.context.decodeAudioData(data));
      this.sampleCache.set(path, promise);
    }
    return this.sampleCache.get(path);
  }

  async playNote(instrument, midiNote, when = this.context.currentTime, duration = 0.28) {
    const sample = this.getSamplePath(instrument, midiNote);
    if (!sample) throw new Error(`No samples are available for ${instrument}.`);
    const buffer = await this.loadBuffer(sample.path);
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((midiNote - sample.midi) / 12);
    gain.gain.setValueAtTime(0.75, when);
    gain.gain.setTargetAtTime(0.001, when + Math.max(0.04, duration - 0.06), 0.025);
    source.connect(gain);
    gain.connect(this.context.destination);
    source.onended = () => {
      this.activeSources.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    this.activeSources.add(source);
    source.start(when);
    source.stop(when + duration);
  }

  stopAll() {
    for (const source of this.activeSources) {
      try { source.stop(); } catch (error) {
        if (!(error instanceof DOMException)) throw error;
      }
    }
    this.activeSources.clear();
  }
}
