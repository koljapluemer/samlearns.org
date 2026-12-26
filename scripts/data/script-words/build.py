# /// script
# requires-python = ">=3.11"
# ///
"""Build a script-words dataset: a spoken clip per word and words.json.

Usage: uv run scripts/data/script-words/build.py grc [--force]

The input is scripts/data/script-words/<language>.json, kept by hand: the dataset,
the espeak-ng voice and the words, each with `id`, `text` and optionally
`image` and `imageCredit`. Pictures are added by hand as files/images/<id>.webp.
IDs are stored in learners' history: never change one.

Existing clips are kept; --force makes them again. Needs espeak-ng and ffmpeg.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import tempfile
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATASETS = HERE.parents[2] / "src" / "datasets"
WORDS_PER_MINUTE = "120"
BITRATE = "64k"
# Positional forms that count as the same letter.
MERGED = {"ς": "σ"}


def base_letters(text: str) -> list[str]:
    """One lower-case letter without marks per grapheme, in order."""
    bare = [c for c in unicodedata.normalize("NFD", text) if not unicodedata.category(c).startswith("M")]
    if not all(c.isalpha() for c in bare):
        raise SystemExit(f"{text!r} is not a single word")
    return [MERGED.get(c, c) for c in "".join(bare).lower()]


def speak(text: str, voice: str, target: Path) -> None:
    with tempfile.TemporaryDirectory() as folder:
        wav = Path(folder) / "word.wav"
        mp3 = Path(folder) / "word.mp3"
        subprocess.run(["espeak-ng", "-v", voice, "-s", WORDS_PER_MINUTE, "-w", str(wav), text], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-b:a", BITRATE, str(mp3)], check=True)
        target.write_bytes(mp3.read_bytes())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("language", choices=sorted(path.stem for path in HERE.glob("*.json")))
    parser.add_argument("--force", action="store_true", help="make existing clips again")
    args = parser.parse_args()

    source = json.loads((HERE / f"{args.language}.json").read_text(encoding="utf8"))
    files = DATASETS / source["dataset"] / "files"
    (files / "audio").mkdir(parents=True, exist_ok=True)

    words = []
    seen = set()
    for word in source["words"]:
        id, text = word["id"], unicodedata.normalize("NFC", word["text"])
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", id) or id in seen:
            raise SystemExit(f"Invalid or repeated id {id!r}")
        seen.add(id)
        audio = f"audio/{id}.mp3"
        entry = {"id": id, "text": text, "letters": base_letters(text), "audio": audio}
        if "image" in word:
            if not (files / word["image"]).is_file():
                raise SystemExit(f"Missing picture {word['image']}")
            entry["image"] = word["image"]
            if "imageCredit" in word:
                entry["imageCredit"] = word["imageCredit"]
        if args.force or not (files / audio).exists():
            speak(text, source["voice"], files / audio)
            print(f"{text} -> {audio}")
        words.append(entry)

    rows = ",\n".join("  " + json.dumps(word, ensure_ascii=False) for word in words)
    (files / "words.json").write_text(f"[\n{rows}\n]\n", encoding="utf8")
    print(f"Wrote {len(words)} words")


if __name__ == "__main__":
    main()
