# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = ["faster-whisper", "av<17"]
# ///
"""Listens to the number-audio clips and reports those that say another number.

Usage: uv run scripts/data/number-words/check-audio.py [language...] [--voice name] [--model large-v3-turbo]

Whisper runs locally, so the check does not depend on who made the clips. It
hears digits ("34") or words; both count. Single words are often too short for
it to write down well, so a clip that fails is then compared: does the sound fit
its own number, and better than those that share its unit or ten? Clips that fail
both are reported, and so are those much longer than others with as many words,
where a voice babbled. It cannot judge an accent.
"""
from __future__ import annotations

import argparse
import json
import re
import unicodedata
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[3] / "src" / "datasets"
CODES = {"vie": "vi", "arz": "ar", "arb": "ar", "ita": "it"}
DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
# What Whisper writes for sounds that Egyptian and Standard Arabic spell apart.
ARABIC = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ة": "ه", "ى": "ي", "ث": "ت", "ئ": "ي"})


def plain(text: str) -> str:
    text = unicodedata.normalize("NFC", re.sub("[\u064b-\u0652\u0640]", "", text)).lower().translate(DIGITS).translate(ARABIC)
    return re.sub(r"[^\w]", "", text)


def fits(model, sound, language: str, texts: list[str]) -> list[tuple[float, int]]:
    """How likely each text is for the sound, as a log probability and its number of tokens."""
    import numpy
    from faster_whisper.audio import pad_or_trim
    from faster_whisper.tokenizer import Tokenizer

    tokenizer = Tokenizer(model.hf_tokenizer, True, task="transcribe", language=language)
    encoded = model.encode(pad_or_trim(model.feature_extractor(sound)))
    out = []
    for text in texts:
        tokens = tokenizer.encode(" " + text)
        [result] = model.model.align(encoded, [*tokenizer.sot_sequence, tokenizer.no_timestamps], [tokens], 1500)
        out.append((float(numpy.sum(numpy.log(numpy.maximum(result.text_token_probs, 1e-10)))), len(tokens)))
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("languages", nargs="*", default=[])
    parser.add_argument("--only", help="numbers to check, separated by commas")
    parser.add_argument("--voice", help="only this one, to check several at the same time")
    parser.add_argument("--model", default="large-v3-turbo")
    args = parser.parse_args()
    from faster_whisper import WhisperModel
    from faster_whisper.audio import decode_audio

    model = WhisperModel(args.model, device="cpu", compute_type="int8", cpu_threads=4)
    for language in args.languages or CODES:
        numbers = json.loads((ROOT / f"number-words-{language}/files/numbers.json").read_text(encoding="utf8"))["numbers"]
        said: dict[str, int] = {}
        for entry in numbers:
            for form in [entry, *entry.get("also", [])]:
                said[plain(form["text"])] = entry["n"]
            said[str(entry["n"])] = entry["n"]
        audio = ROOT / f"number-audio-{language}/files/audio"
        for voice in sorted(path.name for path in audio.iterdir() if args.voice in (None, path.name)):
            doubts, compared = [], 0
            sounds = {entry["n"]: decode_audio(str(audio / voice / f"{entry['n']}.mp3")) for entry in numbers}
            usual = {count: median(len(sounds[entry["n"]]) for entry in numbers if len(entry["tokens"]) == count)
                     for count in {len(entry["tokens"]) for entry in numbers}}
            for entry in numbers:
                if args.only and str(entry["n"]) not in args.only.split(","):
                    continue
                segments, _ = model.transcribe(sounds[entry["n"]], language=CODES[language], beam_size=5,
                                               condition_on_previous_text=False, without_timestamps=True)
                heard = " ".join(segment.text.strip() for segment in segments)
                n = entry["n"]
                length = len(sounds[n]) / usual[len(entry["tokens"])]
                if length > 1.7:
                    compared += 1
                    doubts.append(f"  {n} {entry['text']}: {length:.1f} times as long as usual")
                    continue
                if said.get(plain(heard)) == n:
                    continue
                compared += 1
                # A number that begins this one always fits at least as well: the end of a text is not scored.
                near = [entry, *(other for other in numbers if other["n"] != n and not entry["text"].startswith(other["text"])
                                 and (other["n"] % 10 == n % 10 or other["n"] // 10 == n // 10))]
                (own, count), *rest = fits(model, sounds[n], CODES[language], [other["text"] for other in near])
                best, other = max((score, other["n"]) for (score, _), other in zip(rest, near[1:]))
                if own <= best or own / count < -1.5:
                    doubts.append(f"  {n} {entry['text']}: heard {heard!r}, fits by {own / count:.1f} a token, {other} by {best - own:+.1f} in all")
            print(f"{language} {voice}: {(len(args.only.split(',')) if args.only else len(numbers)) - compared} heard as written, {compared - len(doubts)} fit best, {len(doubts)} in doubt", *doubts, sep="\n", flush=True)


if __name__ == "__main__":
    main()
