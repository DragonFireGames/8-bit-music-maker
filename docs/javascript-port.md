# JavaScript port foundation

This branch begins the native JavaScript rewrite. The original TurboWarp application and recovered assets remain unchanged.

## Structure

- `index.html`: semantic application layout and controls.
- `style.css`: responsive styling and the resizable workspace.
- `src/app.js`: interface state, piano-roll editing, page navigation, and transport.
- `src/audio.js`: Web Audio playback using the recovered MP3 instrument samples.
- `src/project.js`: editable song model, validation, and JSON serialization.
- `assets/`: recovered Scratch source project and original sample bank.

## Run locally

Serve the repository root with any static HTTP server. ES modules and sample fetches require HTTP(S); opening `index.html` directly with `file://` is not supported.

For example:

```sh
python -m http.server 8000
```

Then open http://localhost:8000.

## Current foundation

- Editable 16-row note grid with 16, 24, or 32 steps.
- Click-and-drag note placement and erase tool.
- Page creation, deletion, and navigation.
- Tempo and loop controls.
- Playback through the original instrument MP3 sample bank.
- JSON project export and validated JSON import.
- Prompt-based template import accepts a JSON project object. It does not execute pasted JavaScript.
- Instrument and details panels can be resized by dragging their splitters, collapsed by dragging to the edge, or toggled with their panel controls.

## Not implemented yet

This is the first application shell, not a complete Scratch behavior port. The original sprite-based interface still needs to be reconstructed against the recovered costumes and project logic. Drum tracks, full original note/waveform behavior, example songs, code-template execution/import, autosave, and MP3 rendering/export are follow-up work.

MP3 sample playback is implemented; exporting a finished song as an MP3 is a separate rendering task and is not represented as complete here.
