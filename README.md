# 8-Bit Music Maker

A native JavaScript recreation of the original 8-Bit Music Maker.

The application preserves the original canvas interface, artwork, note layout, waveform palette, keyboard shortcuts, and sound bank. Its behavior is implemented directly in JavaScript; it does not load or execute a Scratch project.

## Project structure

- `src/app.js` loads the artwork and starts the editor.
- `src/editor.js` owns the song state, canvas rendering, input handling, page controls, and playback sequence.
- `src/audio.js` preloads and plays the original WAV samples through Web Audio.
- `src/song-format.js` defines the JSON song format and validates imported data.
- `src/assets.js` contains the extracted sprite positions, costume references, and sound-file catalogue.
- `samples/` contains the four original sample songs, plus the additional `sans` song, as JSON files.
- `media/` contains the original images and audio samples.

## Song files

Songs use a versioned JSON-based `.8bmm` format. Each file stores its BPM, loop setting, and an ordered array of pages. Each page is a row-major array of 768 note values (32 columns by 24 rows); values from 0 through 15 represent empty cells and the supported waveform combinations. Exporting prompts for a shared file name and downloads both an `.8bmm` song file (JSON-formatted internally) and a 16-bit PCM WAV of one complete song pass.

See [docs/song-format.md](docs/song-format.md) for the complete schema.

## Running locally

Serve the repository root over HTTP(S), because the editor loads images, sound samples, and sample JSON files with `fetch()`.

```sh
python -m http.server 8000
```

Open http://localhost:8000.

## Original project reference

The recovered `assets/original-project.sb3`, `assets/scratch-project/project.json`, and `8-Bit Music Maker.html` are retained as reference material. They are not dependencies of the running application.
