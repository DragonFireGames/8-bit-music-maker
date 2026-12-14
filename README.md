# 8-Bit Music Maker

A native JavaScript port of the original Scratch 8-Bit Music Maker.

The application renders the original 480 × 360 Scratch stage and original costume artwork on a canvas. The interface is not redesigned: its backdrop, waveform selectors, playback controls, page controls, and note cells are drawn from the recovered project assets.

## Original project assets

- `assets/original-project.sb3` is the recovered Scratch archive.
- `assets/scratch-project/project.json` is the original Scratch project definition.
- `assets/scratch-project/media/` contains the original costumes and sounds.
- `assets/samples/` contains the separately recovered MP3 sample bank.
- `assets/asset-manifest.json` records the recovered files and checksums.

## JavaScript port

The canvas renderer loads the original project definition and costume media instead of recreating the interface with HTML controls. The initial JavaScript port includes note editing, waveform selection, page navigation, tempo adjustment, looping, playback using the original per-note WAV recordings, and JSON import/export.

The original Scratch project remains preserved in the assets directory as the behavioral reference. The port is being expanded against its scripts and assets; features not yet reproduced should not be assumed to be complete.
