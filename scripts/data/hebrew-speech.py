# /// script
# requires-python = ">=3.11"
# ///
"""Build the heb-saspeech dataset from sam-learns' Hebrew clips.

Usage: uv run scripts/data/hebrew-speech.py <sam-learns>/public/data/hebrewscript

Only the clips named gold_* are used: they are SASPEECH's gold-standard subset.
The others there have no licence that allows publishing them. Vowel points and
cantillation are removed, as a neural net added them. Needs ffmpeg.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

FILES = Path(__file__).resolve().parents[2] / "src" / "datasets" / "heb-saspeech" / "files"
# Every Hebrew mark except the maqaf, U+05BE, which is a hyphen.
MARKS = re.compile(r"[\u0591-\u05bd\u05bf-\u05c7]")


def convert(source: Path, target: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", source, "-map_metadata", "-1", "-fflags", "+bitexact",
         "-ac", "1", "-ar", "44100", "-b:a", "64k", target],
        check=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", type=Path, help="folder with clips.json and audio/")
    source = parser.parse_args().source

    clips = [clip for clip in json.loads((source / "clips.json").read_text("utf-8"))
             if clip["filename"].startswith("gold_")]
    audio = FILES / "audio"
    shutil.rmtree(audio, ignore_errors=True)
    audio.mkdir(parents=True)
    with ThreadPoolExecutor() as pool:
        list(pool.map(lambda clip: convert(source / "audio" / f"{clip['filename']}.opus",
                                           audio / f"{clip['filename']}.mp3"), clips))
    output = [{"filename": f"{clip['filename']}.mp3", "transcript": MARKS.sub("", clip["transcript"])}
              for clip in clips]
    (FILES / "clips.json").write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"Wrote {len(output)} clips.")


if __name__ == "__main__":
    main()
