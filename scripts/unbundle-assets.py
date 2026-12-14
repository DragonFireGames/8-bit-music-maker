#!/usr/bin/env python3
"""Extract the original Scratch project and name its media from editor labels."""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import struct
import sys
import zipfile
from pathlib import Path, PurePosixPath

REPOSITORY = "DragonFireGames/8-bit-music-maker"
SOURCE_HTML = Path("8-Bit Music Maker.html")
ASSETS_DIR = Path("assets")
ARCHIVE_PATH = ASSETS_DIR / "original-project.sb3"
PROJECT_DIR = ASSETS_DIR / "scratch-project"
MEDIA_DIR = Path("media")
MANIFEST_PATH = ASSETS_DIR / "asset-manifest.json"

CHUNK_PATTERN = re.compile(r'<script data="([^"]*)">decodeChunk\((\d+)\)</script>')


def decodeBase85Chunk(encodedChunk: str, expectedSize: int) -> bytes:
    if len(encodedChunk) % 5:
        raise ValueError("A Base85 project chunk has an incomplete 5-character group.")

    decodedChunk = bytearray((len(encodedChunk) // 5) * 4)
    for chunkIndex in range(0, len(encodedChunk), 5):
        digits = []
        for character in encodedChunk[chunkIndex:chunkIndex + 5]:
            code = ord(character)
            if code == 0x28:
                code = 0x3C
            elif code == 0x29:
                code = 0x3E
            digit = code - 0x2A
            if not 0 <= digit < 85:
                raise ValueError(f"Invalid Base85 character: {character!r}")
            digits.append(digit)

        value = sum(digits[index] * (85 ** index) for index in range(5))
        if value > 0xFFFFFFFF:
            raise ValueError("A Base85 group exceeds the 32-bit output range.")
        startIndex = chunkIndex // 5 * 4
        decodedChunk[startIndex:startIndex + 4] = struct.pack("<I", value)

    if expectedSize > len(decodedChunk):
        raise ValueError("The decoded project chunk is shorter than its declared size.")
    return bytes(decodedChunk[:expectedSize])


def decodeProjectArchive(htmlText: str) -> bytes:
    chunks = CHUNK_PATTERN.findall(htmlText)
    if not chunks:
        raise RuntimeError("No TurboWarp Base85 project chunks were found in the bundled HTML.")

    expectedTotalSize = sum(int(sizeText) for _, sizeText in chunks)
    archiveBytes = bytearray(expectedTotalSize)
    outputOffset = 0
    for encodedChunk, sizeText in chunks:
        decodedChunk = decodeBase85Chunk(encodedChunk, int(sizeText))
        archiveBytes[outputOffset:outputOffset + len(decodedChunk)] = decodedChunk
        outputOffset += len(decodedChunk)

    if outputOffset != expectedTotalSize or archiveBytes[:4] != b"PK\x03\x04":
        raise RuntimeError("The reconstructed Scratch project is not a valid ZIP archive.")
    return bytes(archiveBytes)


def slugifyAssetName(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug or "unnamed"


def organizeMediaPath(fileName: str) -> str:
    mediaPath = PurePosixPath(fileName)
    stem = mediaPath.stem
    extension = mediaPath.suffix

    if "-" in stem:
        folderName, _, nestedName = stem.rpartition("-")
        return f"{folderName}/{nestedName}{extension}"

    numberedSeries = re.fullmatch(r"(tri)(\d+)", stem)
    if numberedSeries:
        return f"{numberedSeries.group(1)}/{numberedSeries.group(2)}{extension}"

    return fileName


def buildMediaFilenameMap(projectData: dict) -> dict[str, str]:
    nameToFiles: dict[str, set[str]] = {}
    for target in projectData.get("targets", []):
        for asset in target.get("costumes", []) + target.get("sounds", []):
            nameToFiles.setdefault(asset["name"], set()).add(asset["md5ext"])

    filenameByOriginal: dict[str, str] = {}
    usedFilenames: dict[str, str] = {}
    for target in projectData.get("targets", []):
        for asset in target.get("costumes", []) + target.get("sounds", []):
            originalName = asset["md5ext"]
            if originalName in filenameByOriginal:
                continue

            assetName = asset["name"]
            baseName = slugifyAssetName(assetName)
            if len(nameToFiles[assetName]) > 1:
                baseName = f"{slugifyAssetName(target['name'])}-{baseName}"

            extension = PurePosixPath(originalName).suffix.lower()
            candidate = organizeMediaPath(f"{baseName}{extension}")
            if candidate in usedFilenames and usedFilenames[candidate] != originalName:
                baseName = f"{slugifyAssetName(target['name'])}-{slugifyAssetName(assetName)}"
                candidate = organizeMediaPath(f"{baseName}{extension}")

            suffix = 2
            while candidate in usedFilenames and usedFilenames[candidate] != originalName:
                candidate = organizeMediaPath(f"{baseName}-{suffix}{extension}")
                suffix += 1

            usedFilenames[candidate] = originalName
            filenameByOriginal[originalName] = candidate

    for target in projectData.get("targets", []):
        for asset in target.get("costumes", []) + target.get("sounds", []):
            asset["md5ext"] = filenameByOriginal[asset["md5ext"]]

    return filenameByOriginal


def renameProjectReferences(projectJsonText: str, filenameByOriginal: dict[str, str]) -> str:
    for originalName, renamedName in filenameByOriginal.items():
        pattern = re.compile(r'("md5ext"\s*:\s*")' + re.escape(originalName) + r'(")')
        projectJsonText, replacements = pattern.subn(
            lambda match: match.group(1) + renamedName + match.group(2),
            projectJsonText,
        )
        if replacements == 0:
            raise RuntimeError(f"Could not update the Scratch media reference: {originalName}")
    return projectJsonText


def extractScratchProject(archiveBytes: bytes) -> dict:
    PROJECT_DIR.mkdir(parents=True, exist_ok=True)
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    # These locations are generated exclusively by this extraction script.
    for obsoleteDirectory in (ASSETS_DIR / "samples", PROJECT_DIR / "media", MEDIA_DIR):
        if obsoleteDirectory.exists():
            shutil.rmtree(obsoleteDirectory)
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    ARCHIVE_PATH.write_bytes(archiveBytes)

    extractedFiles = []
    with zipfile.ZipFile(ARCHIVE_PATH) as archive:
        originalProjectText = archive.read("project.json").decode("utf-8")
        projectData = json.loads(originalProjectText)
        filenameByOriginal = buildMediaFilenameMap(projectData)
        projectJsonText = renameProjectReferences(originalProjectText, filenameByOriginal)
        projectJsonBytes = projectJsonText.encode("utf-8")

        for member in archive.infolist():
            memberPath = PurePosixPath(member.filename)
            if memberPath.is_absolute() or ".." in memberPath.parts:
                raise RuntimeError(f"Unsafe path in Scratch archive: {member.filename}")
            if member.is_dir():
                continue

            if member.filename == "project.json":
                destination = PROJECT_DIR / "project.json"
                fileBytes = projectJsonBytes
            else:
                if len(memberPath.parts) != 1:
                    raise RuntimeError(f"Unexpected nested path in Scratch archive: {member.filename}")
                renamedName = filenameByOriginal.get(memberPath.name)
                if renamedName is None:
                    raise RuntimeError(f"No Scratch editor name found for media file: {memberPath.name}")
                destination = MEDIA_DIR / renamedName
                fileBytes = archive.read(member)

            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(fileBytes)
            extractedFiles.append({
                "path": destination.as_posix(),
                "bytes": len(fileBytes),
                "sha256": hashlib.sha256(fileBytes).hexdigest(),
            })

    targetSummary = []
    for target in projectData.get("targets", []):
        targetSummary.append({
            "name": target.get("name"),
            "costumes": len(target.get("costumes", [])),
            "sounds": len(target.get("sounds", [])),
            "blocks": len(target.get("blocks", {})),
        })

    projectPath = (PROJECT_DIR / "project.json").as_posix()
    return {
        "archivePath": ARCHIVE_PATH.as_posix(),
        "archiveBytes": len(archiveBytes),
        "projectPath": projectPath,
        "mediaDirectory": MEDIA_DIR.as_posix(),
        "fileCount": len(extractedFiles),
        "mediaCount": sum(1 for item in extractedFiles if item["path"].startswith(MEDIA_DIR.as_posix() + "/")),
        "targetCount": len(targetSummary),
        "targets": targetSummary,
        "files": extractedFiles,
    }


def main() -> int:
    if not SOURCE_HTML.is_file():
        print(f"ERROR: Required source file not found: {SOURCE_HTML}", file=sys.stderr)
        return 1

    htmlText = SOURCE_HTML.read_text(encoding="utf-8")
    archiveBytes = decodeProjectArchive(htmlText)
    projectSummary = extractScratchProject(archiveBytes)

    manifest = {
        "format": "8-bit-music-maker-assets",
        "version": 1,
        "source": {
            "repository": REPOSITORY,
            "file": SOURCE_HTML.as_posix(),
            "scratchProjectId": "87829696",
        },
        "scratchProject": projectSummary,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(
        "Extracted "
        f"{projectSummary['mediaCount']} named Scratch media files; "
        f"wrote {MANIFEST_PATH}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
