# 8-Bit Music Maker

A native JavaScript port of the original Scratch 8-Bit Music Maker.

The application renders the original 480 × 360 Scratch stage and its original costume artwork on a canvas. Rather than recreating controls by hand, the JavaScript runtime executes the scripts stored in the recovered Scratch project.

## Original project assets

- `assets/original-project.sb3` is the recovered Scratch archive.
- `assets/scratch-project/project.json` contains the original sprites, costumes, variables, lists, blocks, and media references.
- `media/` contains the original costumes and sounds. Hyphenated names are organized into folders (for example, `s0-1.wav` becomes `s0/1.wav`); numbered triangle samples are stored in `tri/`.
- `assets/asset-manifest.json` records the recovered files and checksums.

## JavaScript port

- Original stage and sprite rendering, including layer order, costume changes, visibility, ghost effects, speech bubbles, and pen stamps.
- Scratch green-flag, broadcast, sprite-click, and key-press event hats.
- Control flow, variables, lists, custom blocks, sensing, motion, sound, music timing, and the pen extension.
- The original startup animation, hover states, help overlays, waveform selection, note editing, page controls, sample songs, eraser, and playback are driven by the recovered Scratch scripts.

Saving and importing are intentionally outside the current port.
