# Recovered Scratch project assets

These files were extracted from the original TurboWarp package in the repository root.

## Contents

- `original-project.sb3`: the reconstructed Scratch project archive, preserved byte-for-byte after decoding TurboWarp's embedded Base85 chunks.
- `scratch-project/project.json`: the original Scratch project definition, with each `md5ext` reference updated to a readable filename derived from the Scratch sprite and costume/sound names.
- `../media/`: all 269 original media files (125 PNG and 144 WAV), moved out of this directory and renamed using the names shown in the Scratch editor. Where names are duplicated between different assets, the sprite name is included to keep filenames unique.
- `asset-manifest.json`: source project metadata, paths, byte lengths, and SHA-256 hashes.

The separate bundled MP3 sample bank has been removed. The original per-sprite Scratch WAV audio is retained in `../media/`.

## Provenance

Source repository: https://github.com/DragonFireGames/8-bit-music-maker  
Original Scratch project: https://scratch.mit.edu/projects/87829696/  
Packager: https://packager.turbowarp.org/

The original packaged HTML and recovered `.sb3` archive are preserved. This extraction does not change upstream attribution or licensing information.
