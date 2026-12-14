# Native JavaScript port

The application runs the recovered Scratch project scripts in a small JavaScript runtime. The canvas displays the original stage and sprites, while the runtime executes the project's actual blocks and broadcasts instead of replacing their behavior with custom controls.

## Rendering and assets

- The canvas uses the original 960 × 720 stage artwork.
- Sprite positions, costume centers, layer order, costume artwork, and sound assets come from `assets/scratch-project/project.json` and `media/`.
- Media is grouped by its final hyphen-delimited name: `s0-1.wav` becomes `s0/1.wav`, `help3-1.png` becomes `help3/1.png`, and numbered triangle samples such as `tri1.wav` become `tri/1.wav`.
- Pen stamps are kept as drawing snapshots and rendered behind sprites, matching the Scratch stage's pen layer.
- Sprite visibility, costumes, ghost effects, and speech bubbles are updated by the Scratch scripts.

## Script runtime

The runtime supports every opcode present in the recovered project, including control flow, broadcast events, key and sprite-click hats, variables, lists, custom blocks, sensing, motion, sounds, music timing, and pen commands.

The original scripts drive the startup logo and cover sequence, waveform selection and preview sounds, hover states and tooltips, note placement and erasing, page navigation, sample songs, help overlays, and playback.

The original Get Code and Import Code scripts are intentionally excluded, as are saving and importing features.

## Running locally

Serve the repository root over HTTP(S), because the application loads the project definition, costumes, and sound files with `fetch()`.

```sh
python -m http.server 8000
```

Open http://localhost:8000.

## Reference preservation

The recovered `assets/original-project.sb3` archive remains unchanged. The unpacked `assets/scratch-project/project.json` is the runtime's script and asset reference, with readable, organized media paths.
