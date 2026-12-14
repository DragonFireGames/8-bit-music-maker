# Native JavaScript implementation

The editor recreates the behavior of the original 8-Bit Music Maker directly. The recovered Scratch project is used as a behavioral and asset reference only; its scripts are not interpreted or executed.

## Runtime architecture

- `app.js` loads the extracted artwork and starts the application.
- `editor.js` owns the page arrays, BPM, loop setting, waveform selection, pointer and keyboard input, canvas rendering, and playback progression.
- `audio.js` decodes the original WAV files once and plays their buffers directly through Web Audio.
- `song-format.js` validates the JSON file structure used by imports, exports, and bundled samples.
- `assets.js` contains static sprite layout and media references extracted from the original project. It contains no Scratch blocks or runtime state.

The canvas retains the original 960 × 720 drawing surface and the original sprite artwork. Note cells are drawn directly from the current page data instead of being stamped by a Scratch pen extension.

## Editor data

A song has an ordered list of pages. Each page contains 768 integer values laid out in row-major order across 32 columns and 24 rows. The value at each cell identifies the active oscillator components; the corresponding five-component mapping is documented in [song-format.md](song-format.md).

The current page, all saved pages, BPM, loop mode, and playback position live in ordinary JavaScript state. Page navigation and editing update that state directly.

## Audio

The original audio files remain in `media/`. The application preloads the unique WAV files and decodes them into Web Audio buffers. Playback advances through 32 columns at one quarter beat per column. Notes in a column are triggered together using their stored waveform flags.

## JSON files

The original Get and Import controls now export and import the native JSON format. The Sample control loads `samples/sample-01.json` through `samples/sample-04.json`; the extra `samples/sans.json` file preserves the special original sample option.

## Reference preservation

The recovered Scratch archive and unpacked project definition are retained unchanged for comparison. They are not fetched by the application and do not participate in initialization, rendering, editing, or playback.
