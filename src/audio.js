import { AUDIO_FILES } from "./assets.js";
import { NOTE_INFO } from "./song-format.js";

const PREVIEW_WAVEFORMS = ["s0","s1","s2","tri"];
const SELECT_SOUNDS = {
  1:"s0sel.wav",
  2:"s1sel.wav",
  3:"s2sel.wav",
  4:"trisel.wav",
  5:"noisesel.wav"
};

export class AudioEngine {
  constructor() {
    this.audioContextClass = window.AudioContext || window.webkitAudioContext;
    this.audioContext = null;
    this.soundBuffers = new Map();
    this.soundSources = new Set();
    this.preloadFailures = [];
  }

  startFromGesture() {
    if (!this.audioContext && this.audioContextClass) {
      this.audioContext = new this.audioContextClass();
    }
    if (this.audioContext?.state === "suspended") {
      this.audioContext.resume().catch(error => this.reportError(error));
    }
    return this.audioContext;
  }

  async loadSoundBuffer(file) {
    if (!this.audioContext && this.audioContextClass) {
      this.audioContext = new this.audioContextClass();
    }
    if (!this.audioContext) return null;

    let cached = this.soundBuffers.get(file);
    if (!cached) {
      cached = (async () => {
        const response = await fetch("./media/" + file);
        if (!response.ok) {
          throw new Error(`Could not load sound "${file}" (HTTP ${response.status}).`);
        }
        const encodedAudio = await response.arrayBuffer();
        return this.audioContext.decodeAudioData(encodedAudio);
      })();
      this.soundBuffers.set(file,cached);
    }

    try {
      const buffer = await cached;
      this.soundBuffers.set(file,buffer);
      return buffer;
    } catch (error) {
      if (this.soundBuffers.get(file) === cached) this.soundBuffers.delete(file);
      throw error;
    }
  }

  async preloadSounds() {
    if (!this.audioContextClass) return {loaded:0,failed:0};
    if (!this.audioContext) this.audioContext = new this.audioContextClass();
    const queue = [...new Set(AUDIO_FILES)];
    const failures = [];
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < queue.length) {
        const file = queue[nextIndex++];
        try {
          await this.loadSoundBuffer(file);
        } catch (error) {
          failures.push({file,error});
        }
      }
    };

    await Promise.all(Array.from({length:Math.min(12,queue.length)},()=>worker()));
    this.preloadFailures = failures;
    for (const failure of failures) this.reportError(failure.error);
    return {loaded:queue.length-failures.length,failed:failures.length};
  }

  async playSound(file, volume = 0.5) {
    if (!file || !this.audioContextClass) return;
    try {
      this.startFromGesture();
      const buffer = await this.loadSoundBuffer(file);
      if (!buffer) return;

      const source = this.audioContext.createBufferSource();
      const gain = this.audioContext.createGain();
      source.buffer = buffer;
      gain.gain.value = Math.max(0,Math.min(1,volume));
      source.connect(gain);
      gain.connect(this.audioContext.destination);
      this.soundSources.add(source);
      source.onended = () => {
        this.soundSources.delete(source);
        source.disconnect();
        gain.disconnect();
      };
      source.start();
    } catch (error) {
      this.reportError(error);
    }
  }

  playSelection(waveform) {
    const file = SELECT_SOUNDS[waveform];
    if (file) this.playSound(file,0.5);
  }

  playPreview(waveform,row) {
    if (!Number.isInteger(row) || row < 0 || row >= 24) return;
    const sampleNumber = 24-row;
    let file;

    if (waveform >= 1 && waveform <= 4) {
      file = `${PREVIEW_WAVEFORMS[waveform-1]}/${sampleNumber}.wav`;
    } else if (waveform === 5) {
      file = row < 8 ? "silent.wav" : `note/noise${sampleNumber}.wav`;
    }

    if (file) this.playSound(file,0.2);
  }

  playCell(noteValue,row) {
    const flags = NOTE_INFO[noteValue];
    if (!flags || noteValue === 0) return;

    for (let waveform = 1; waveform <= 5; waveform += 1) {
      if (flags[waveform-1] !== "1") continue;
      let file;
      const sampleNumber = 24-row;

      if (waveform <= 4) {
        file = `${PREVIEW_WAVEFORMS[waveform-1]}/${sampleNumber}.wav`;
      } else if (row >= 8) {
        file = `playhead/noise${sampleNumber}.wav`;
      }

      if (file) this.playSound(file,0.5);
    }
  }

  playColumn(page,column) {
    for (let row = 0; row < 24; row += 1) {
      this.playCell(page[row*32+column],row);
    }
  }

  playEffect(file,volume = 0.5) {
    this.playSound(file,volume);
  }

  stopAll() {
    for (const source of this.soundSources) {
      try {
        source.stop();
      } catch (error) {
        if (error?.name !== "InvalidStateError") this.reportError(error);
      }
    }
    this.soundSources.clear();
  }

  reportError(error) {
    console.error("8-Bit Music Maker audio error",error);
  }
}
