# Native JavaScript port

The application is a direct canvas-based port of the original Scratch project, not a redesigned music editor.

## Rendering

- The stage uses the original 960 × 720 backdrop and costume assets from `assets/scratch-project/media/`.
- Sprite positions, costume centers, layer order, and bitmap resolution are read from the recovered `assets/scratch-project/project.json`.
- The canvas scales the original 480 × 360 Scratch stage without replacing its artwork with HTML controls.
- Note cells use the original note costumes and the original 32-column by 24-row stage grid.

## Ported interactions

- Select the original pulse-width, triangle, and noise waveforms.
- Add and combine waveform layers in a note cell; erase notes with the original eraser control.
- Navigate, add, and remove pages.
- Play the current page or all pages, with loop and tempo controls.
- Load the eight original sample-song groups from the recovered Scratch project data.
- Export the current project as JSON with Ctrl/Cmd+S, copy its JSON project code with the original Get Code button, and import JSON project code with the original Import Code button.
- Import a JSON file with Ctrl/Cmd+O.

## Running locally

Serve the repository root over HTTP(S), since the application loads the recovered project definition and original image/audio assets with `fetch()`.

```sh
python -m http.server 8000
```

Open http://localhost:8000.

## Reference preservation

The original `assets/original-project.sb3`, unpacked Scratch project, media, and separate MP3 sample bank are retained. The Scratch project definition remains the source of truth for artwork, sprite metadata, and original sample-song data. This document describes the native port's implemented subset; it does not claim every Scratch block and edge case has been reproduced.
