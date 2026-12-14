# Native JavaScript port

The application is a direct canvas-based port of the original Scratch project, not a redesigned music editor.

## Rendering

- The stage uses the original 960 × 720 backdrop and original costume assets from the top-level `media/` directory.
- Sprite positions, costume centers, layer order, and bitmap resolution are read from `assets/scratch-project/project.json`.
- The canvas scales the original 480 × 360 Scratch stage without replacing its artwork with HTML controls.
- Note cells use the original note costumes and the original 32-column by 24-row stage grid.

## Original media organization

- All 269 Scratch project media files are in `media/`.
- Filenames use the Scratch editor's costume and sound names. The sprite name is added where different assets share a name.
- The `md5ext` fields in `assets/scratch-project/project.json` point to these readable filenames.
- `assets/original-project.sb3` remains preserved as the unmodified archive.

## Ported interactions

- Select the original pulse-width, triangle, and noise waveforms.
- Add and combine waveform layers in a note cell; erase notes with the original eraser control.
- Navigate, add, and remove pages.
- Play the current page or all pages, with loop and tempo controls.
- Load the four original sample-song groups from the recovered Scratch project data.
- Export the current project as JSON with Ctrl/Cmd+S, copy its JSON project code with the original Get Code button, and import JSON project code with the original Import Code button.
- Import a JSON file with Ctrl/Cmd+O.

## Running locally

Serve the repository root over HTTP(S), since the application loads the recovered project definition and original image/audio assets with `fetch()`.

```sh
python -m http.server 8000
```

Open http://localhost:8000.

## Extraction

Run `python scripts/unbundle-assets.py` to recreate the named Scratch media from the original packaged HTML. The extractor also updates the project references and asset manifest. It no longer extracts the unused MP3 sample bank.
