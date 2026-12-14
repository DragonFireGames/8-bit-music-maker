# Native JavaScript port

The application runs the recovered Scratch project scripts in a small JavaScript runtime. The canvas displays the original stage and sprites, while the runtime executes the project's actual blocks and broadcasts instead of replacing their behavior with custom controls.

## Rendering and assets

- The canvas uses the original 960 × 720 stage artwork.
- Sprite positions, costume centers, layer order, costume artwork, and sound assets come from `assets/scratch-project/project.json` and `media/`.
- Media is grouped by its final hyphen-delimited name: `s0-1.wav` becomes `s0/1.wav`, `help3-1.png` becomes `help3/1.png`, and numbered triangle samples such as `tri1.wav` become `tri/1.wav`.
- Pen stamps are kept as drawing snapshots and rendered behind sprites.
- The TurboWarp logo/flag sprite and its startup animation are not run. The runtime sets the original `past intro` flag and broadcasts `cturbo` directly, so the cover is dismissed and editor controls initialize without a TurboWarp flag interaction.

## Script runtime

The runtime supports every opcode present in the recovered project, including control flow, broadcast events, key and sprite-click hats, variables, lists, custom blocks, sensing, motion, sounds, music timing, and pen commands.

The original scripts drive waveform selection and preview sounds, hover states and tooltips, note placement and erasing, page navigation, sample songs, help overlays, and playback.

Scratch costume numbers wrap around the costume list. This is important for the original hover-state scripts, which use costume number zero to select the final neutral costume. Dynamic sound-menu indices are rounded like Scratch's numeric menu resolution.

All 144 unique original WAV files are fetched and decoded before the green-flag scripts begin. Once the first user gesture unlocks Web Audio, note-preview playback can start from the decoded buffers without waiting for per-note network requests or decoding.

Broadcast receiver threads are queued before any listener executes. This preserves concurrent Scratch broadcast behavior and prevents a synchronous prompt from blocking later listeners. The preset and tempo prompt scripts broadcast `nomessage` after the prompt; the cover listener therefore always gets its show event before the cleanup event. Prompt cancellation and prompt API errors also leave the answer empty so the Scratch cleanup block still runs.

The original Get Code and Import Code scripts are intentionally excluded, as are saving and importing features.

## Running locally

Serve the repository root over HTTP(S), because the application loads the project definition, costumes, and sound files with `fetch()`.

```sh
python -m http.server 8000
```

Open http://localhost:8000.

## Reference preservation

The recovered `assets/original-project.sb3` archive remains unchanged. The unpacked `assets/scratch-project/project.json` is the runtime's script and asset reference, with readable, organized media paths.
