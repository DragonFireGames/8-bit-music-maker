# 8-bit-music-maker

A JavaScript reimplementation of the original 8-Bit Music Maker, preserving its interface and sound palette while adding proper project and audio export.

The intended native format is JSON for editable songs, with MP3 for rendered audio. JSON import will also support a small code/prompt template workflow.

## Source preservation

The original TurboWarp-packaged application remains at [8-Bit Music Maker.html](./8-Bit%20Music%20Maker.html). The first migration step extracts its embedded Scratch project and sample bank without changing the original file.

- `assets/original-project.sb3` is the recovered Scratch project archive.
- `assets/scratch-project/project.json` and `assets/scratch-project/media/` are the unpacked project definition and its original media.
- `assets/samples/` contains the separate MP3 instrument and drum sample bank used by the packaged application.
- `assets/asset-manifest.json` records the source mapping, file sizes, and SHA-256 checksums.
- `scripts/unbundle-assets.py` reproduces the extraction from the original HTML file.

This commit is asset recovery only. It does not yet replace the Scratch/TurboWarp runtime or change how the original interface behaves. The extracted project and samples are retained as a reference for the ordinary-JavaScript port.
