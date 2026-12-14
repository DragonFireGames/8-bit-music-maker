# Recovered source assets

These files were extracted from the original TurboWarp package in the repository root.

## Contents

- `original-project.sb3`: the reconstructed Scratch project archive, preserved byte-for-byte after decoding TurboWarp's embedded Base85 chunks.
- `scratch-project/project.json`: the original Scratch project definition.
- `scratch-project/media/`: all media files referenced by the Scratch project. The original md5-based filenames are retained so the project metadata continues to resolve them.
- `samples/drums/` and `samples/instruments/`: the MP3 sample bank embedded as Webpack modules in the packaged application.
- `asset-manifest.json`: source module IDs, paths, byte lengths, and SHA-256 hashes.

The extraction currently recovers 269 Scratch media files (125 PNG and 144 WAV) and 61 named MP3 samples.

## Provenance

Source repository: https://github.com/DragonFireGames/8-bit-music-maker  
Original Scratch project: https://scratch.mit.edu/projects/87829696/  
Packager: https://packager.turbowarp.org/

The original packaged HTML is not modified by the extractor. The Scratch project structure and all filenames are kept intact to support comparison and compatibility work during the JavaScript port. This extraction does not change or remove upstream attribution or licensing information.
