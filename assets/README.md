# Recovered Scratch project assets

These files were extracted from the original TurboWarp package in the repository root.

## Contents

- `original-project.sb3`: the reconstructed Scratch project archive, preserved byte-for-byte after decoding TurboWarp's embedded Base85 chunks.
- `scratch-project/project.json`: the original Scratch project definition, with each `md5ext` reference updated to a readable, organized media path.
- `../media/`: all 269 original media files, named using the Scratch editor labels and organized into folders by their final hyphen-delimited name. For example, `s0-1.wav` becomes `s0/1.wav`, and the triangle samples `tri1.wav` through `tri24.wav` become `tri/1.wav` through `tri/24.wav`.
- `asset-manifest.json`: source project metadata, paths, byte lengths, and SHA-256 hashes.

The separate bundled MP3 sample bank has been removed. The original per-sprite Scratch WAV audio is retained in `../media/`.

## Provenance

Source repository: https://github.com/DragonFireGames/8-bit-music-maker  
Original Scratch project: https://scratch.mit.edu/projects/87829696/  
Packager: https://packager.turbowarp.org/

The original packaged HTML and recovered `.sb3` archive are preserved. This extraction does not change upstream attribution or licensing information.
