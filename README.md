# 8-Bit Music Maker

A native JavaScript port of the original Scratch 8-Bit Music Maker.

The application renders the original 480 × 360 Scratch stage and its original costume artwork on a canvas. The JavaScript runtime executes the scripts stored in the recovered Scratch project.

## Original project assets

- `assets/original-project.sb3` is the recovered Scratch archive.
- `assets/scratch-project/project.json` contains the original sprites, costumes, variables, lists, blocks, and media references.
- `media/` contains the original costumes and sounds, organized into named folders from the Scratch editor labels.
- `assets/asset-manifest.json` records the recovered files and checksums.

## JavaScript port

- Original stage and sprite rendering, including layer order, costume changes, visibility, ghost effects, speech bubbles, and pen stamps.
- Scratch green-flag, broadcast, sprite-click, and key-press event hats.
- Control flow, variables, lists, custom blocks, sensing, motion, sound, music timing, and the pen extension.
- The original startup sequence, hover states, help overlays, waveform selection, note editing, page controls, sample songs, eraser, and playback are driven by the recovered Scratch scripts.
- The original WAV sound bank is decoded before the scripts start, and dynamic sound-menu numbers use Scratch-style rounding for responsive note previews.
- Costume numbers wrap around as in Scratch, restoring normal/hover/pressed states when the cursor enters or leaves controls.
- The TurboWarp speed-mode instruction banner is hidden; its startup script still runs so the original intro transition and editor initialization are preserved.

Saving and importing are intentionally outside the current port.
