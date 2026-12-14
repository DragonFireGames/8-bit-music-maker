# 8-Bit Music Maker

A native JavaScript port of the original Scratch 8-Bit Music Maker.

The application renders the original 480 × 360 Scratch stage and its recovered costume artwork on a canvas. The interface is based on the original project rather than a redesigned editor.

## Original project assets

- `assets/original-project.sb3` is the recovered Scratch archive.
- `assets/scratch-project/project.json` is the recovered Scratch project definition, with media references renamed to readable editor-based filenames.
- `media/` contains the original costumes and sounds, named from their Scratch sprite and costume/sound names.
- `assets/asset-manifest.json` records the recovered files and SHA-256 checksums.

## JavaScript port

The canvas renderer reads the original project definition and loads its artwork from `media/`. The original Scratch archive is retained as an unchanged reference. The native JavaScript port includes note editing, waveform selection, page navigation, tempo adjustment, looping, playback using the original per-note WAV recordings, and JSON import/export.
