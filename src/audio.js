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

  getSongSampleFiles(song) {
    const waveformFolders=["s0","s1","s2","tri"];
    const files=new Set();
    for (const page of song.pages) {
      for (let index=0;index<page.length;index+=1) {
        const noteValue=page[index];
        const flags=NOTE_INFO[noteValue];
        if (!flags || noteValue===0) continue;
        const row=Math.floor(index/32);
        const sampleNumber=24-row;
        for (let waveform=0;waveform<5;waveform+=1) {
          if (flags[waveform]!=="1") continue;
          if (waveform<4) files.add(`${waveformFolders[waveform]}/${sampleNumber}.wav`);
          else if (row>=8) files.add(`playhead/noise${sampleNumber}.wav`);
        }
      }
    }
    return [...files];
  }

  async renderSong(song) {
    const OfflineContext=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    if (!OfflineContext) {
      throw new Error("This browser does not support offline audio rendering, so the WAV file cannot be created.");
    }

    const sampleFiles=this.getSongSampleFiles(song);
    if (!sampleFiles.length) throw new Error("The song does not contain any playable notes.");

    const loadedBuffers=await Promise.all(sampleFiles.map(async file=>{
      const buffer=await this.loadSoundBuffer(file);
      if (!buffer) throw new Error(`Could not load the audio sample "${file}".`);
      return [file,buffer];
    }));
    const buffers=new Map(loadedBuffers);
    const sampleRate=this.audioContext?.sampleRate||44100;
    const columnDuration=(60000/song.bpm)*0.25/1000;
    const songDuration=song.pages.length*32*columnDuration;
    const tailDuration=Math.max(...loadedBuffers.map(([,buffer])=>buffer.duration));
    const frameCount=Math.ceil((songDuration+tailDuration)*sampleRate);
    const offlineContext=new OfflineContext(1,frameCount,sampleRate);

    for (let pageIndex=0;pageIndex<song.pages.length;pageIndex+=1) {
      const page=song.pages[pageIndex];
      for (let column=0;column<32;column+=1) {
        const startTime=(pageIndex*32+column)*columnDuration;
        for (let row=0;row<24;row+=1) {
          const noteValue=page[row*32+column];
          const flags=NOTE_INFO[noteValue];
          if (!flags || noteValue===0) continue;
          const sampleNumber=24-row;
          for (let waveform=0;waveform<5;waveform+=1) {
            if (flags[waveform]!=="1") continue;
            let file;
            if (waveform<4) file=[ "s0","s1","s2","tri" ][waveform]+`/${sampleNumber}.wav`;
            else if (row>=8) file=`playhead/noise${sampleNumber}.wav`;
            if (!file) continue;

            const source=offlineContext.createBufferSource();
            const gain=offlineContext.createGain();
            source.buffer=buffers.get(file);
            gain.gain.value=0.5;
            source.connect(gain);
            gain.connect(offlineContext.destination);
            source.start(startTime);
          }
        }
      }
    }

    const renderedBuffer=await offlineContext.startRendering();
    return this.encodeWav(renderedBuffer);
  }

  encodeWav(audioBuffer) {
    const channelCount=audioBuffer.numberOfChannels;
    const sampleRate=audioBuffer.sampleRate;
    const frameCount=audioBuffer.length;
    const bytesPerSample=2;
    const blockAlign=channelCount*bytesPerSample;
    const dataSize=frameCount*blockAlign;
    const output=new ArrayBuffer(44+dataSize);
    const view=new DataView(output);

    const writeText=(offset,value)=>{
      for (let index=0;index<value.length;index+=1) {
        view.setUint8(offset+index,value.charCodeAt(index));
      }
    };
    writeText(0,"RIFF");
    view.setUint32(4,36+dataSize,true);
    writeText(8,"WAVE");
    writeText(12,"fmt ");
    view.setUint32(16,16,true);
    view.setUint16(20,1,true);
    view.setUint16(22,channelCount,true);
    view.setUint32(24,sampleRate,true);
    view.setUint32(28,sampleRate*blockAlign,true);
    view.setUint16(32,blockAlign,true);
    view.setUint16(34,16,true);
    writeText(36,"data");
    view.setUint32(40,dataSize,true);

    const channels=Array.from({length:channelCount},(_,channelIndex)=>audioBuffer.getChannelData(channelIndex));
    let offset=44;
    for (let frame=0;frame<frameCount;frame+=1) {
      for (let channel=0;channel<channelCount;channel+=1) {
        const sample=Math.max(-1,Math.min(1,channels[channel][frame]));
        view.setInt16(offset,sample<0?sample*0x8000:sample*0x7fff,true);
        offset+=bytesPerSample;
      }
    }
    return new Blob([output],{type:"audio/wav"});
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
