#!/usr/bin/env python3
"""Generate validated NES palette/map/text data and optionally compile with cc65.

No third-party packages are required. Set NES_LLM_API_KEY (and optionally
NES_LLM_URL / NES_LLM_MODEL) to use an OpenAI-compatible chat-completions API.
Without a key, a deterministic offline generator is used.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_TEMPLATE = ROOT / "main.c"
SYSTEM_PROMPT = """You are an NES game data generator. Convert the user's request into a small, playable-feeling level data set. Return ONLY one JSON object with exactly these keys:
- palette: exactly 16 valid NES PPU color codes as strings, such as \"0x0F\" or \"0x21\". Values must be in 0x00..0x3F; never use 0x0D.
- text: uppercase ASCII screen label, at most 20 characters.
- map: exactly 240 integers for a 16 by 15 tile map. Use only 0 (empty), 1 (brick/solid), or 2 (hazard). Keep a walkable route from the top-left to the bottom-right and surround the outer edge with tile 1.
Do not include markdown, comments, or any extra keys."""
DEFAULT_PALETTE = ["0x0F", "0x16", "0x27", "0x30"] * 4


def offline_data(prompt: str) -> dict[str, Any]:
    """Safe offline example so the workflow can be tried without credentials."""
    words = prompt.upper()
    palette = list(DEFAULT_PALETTE)
    if any(word in words for word in ("ICE", "FROST", "SNOW")):
        palette = ["0x0F", "0x11", "0x21", "0x31"] * 4
    elif any(word in words for word in ("FOREST", "JUNGLE", "WOOD")):
        palette = ["0x0F", "0x18", "0x19", "0x29"] * 4
    label = re.sub(r"[^A-Z0-9 ]", " ", words)
    label = " ".join(label.split())[:20] or "EMBER RUN"
    level = [0] * 240
    width, height = 16, 15
    for x in range(width):
        level[x] = 1
        level[(height - 1) * width + x] = 1
    for y in range(height):
        level[y * width] = 1
        level[y * width + width - 1] = 1
    # Break up the interior without blocking a simple route across the map.
    for x, y in ((4, 4), (5, 4), (10, 5), (11, 5), (6, 9), (7, 9), (12, 10)):
        level[y * width + x] = 2 if (x + y) % 2 == 0 else 1
    return {"palette": palette, "text": label, "map": level}


def call_llm(prompt: str) -> dict[str, Any]:
    api_key = os.environ.get("NES_LLM_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not api_key:
        return offline_data(prompt)
    endpoint = os.environ.get("NES_LLM_URL", "https://api.openai.com/v1/chat/completions")
    model = os.environ.get("NES_LLM_MODEL", "gpt-4o-mini")
    payload = {
        "model": model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    }
    request = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            body = json.loads(response.read().decode("utf-8"))
        content = body["choices"][0]["message"]["content"]
        if isinstance(content, list):
            content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
        return json.loads(content)
    except (urllib.error.URLError, KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"LLM request/response failed: {exc}") from exc


def validate(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict) or set(data) != {"palette", "text", "map"}:
        raise ValueError("Response must contain exactly palette, text, and map.")
    palette = data["palette"]
    if not isinstance(palette, list) or len(palette) != 16:
        raise ValueError("palette must contain exactly 16 NES color codes.")
    clean_palette: list[str] = []
    for color in palette:
        match = re.fullmatch(r"(?:0[xX])?([0-9a-fA-F]{1,2})", str(color).strip())
        if not match:
            raise ValueError(f"Invalid NES palette value: {color!r}")
        value = int(match.group(1), 16)
        if value > 0x3F or value == 0x0D:
            raise ValueError(f"Color 0x{value:02X} is outside the safe NES palette range.")
        clean_palette.append(f"0x{value:02X}")
    text = data["text"]
    if not isinstance(text, str):
        raise ValueError("text must be a string.")
    text = re.sub(r"[^A-Za-z0-9 !?'.-]", " ", text).upper()
    text = " ".join(text.split())[:20]
    level = data["map"]
    if not isinstance(level, list) or len(level) != 240:
        raise ValueError("map must contain exactly 240 tile IDs.")
    clean_map: list[int] = []
    for tile in level:
        if isinstance(tile, bool) or not isinstance(tile, int) or tile not in (0, 1, 2):
            raise ValueError(f"Invalid map tile ID: {tile!r}; use only 0, 1, or 2.")
        clean_map.append(tile)
    return {"palette": clean_palette, "text": text, "map": clean_map}


def render_template(data: dict[str, Any], template_path: Path) -> str:
    source = template_path.read_text(encoding="utf-8")
    replacements = {
        "/* AI_PALETTE_DATA */": ", ".join(data["palette"]),
        "/* AI_LEVEL_MAP */": ", ".join(str(tile) for tile in data["map"]),
        "AI_SCREEN_TEXT": json.dumps(data["text"], ensure_ascii=True),
    }
    for marker, value in replacements.items():
        if marker not in source:
            raise ValueError(f"Template is missing required slot: {marker}")
        source = source.replace(marker, value, 1)
    if any(marker in source for marker in ("/* AI_PALETTE_DATA */", "/* AI_LEVEL_MAP */", "AI_SCREEN_TEXT")):
        raise ValueError("Template contains an unfilled data slot.")
    return source


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("prompt", nargs="?", default="Lava cavern", help="theme or level request for the generator")
    parser.add_argument("--template", type=Path, default=DEFAULT_TEMPLATE, help="C template path (default: ./main.c)")
    parser.add_argument("--output", type=Path, default=ROOT / "game.c", help="generated C output path")
    parser.add_argument("--compile", action="store_true", help="compile generated C to an iNES ROM using cl65")
    parser.add_argument("--rom", type=Path, default=ROOT / "output.nes", help="ROM output path when --compile is used")
    parser.add_argument("--offline", action="store_true", help="use the built-in deterministic generator, not an API")
    args = parser.parse_args()

    try:
        generated = validate(offline_data(args.prompt) if args.offline else call_llm(args.prompt))
        source = render_template(generated, args.template)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(source, encoding="utf-8")
        print(f"C source generated: {args.output}")
        print(f"Validated 16 palette entries, 240 map tiles, and label {generated['text']!r}.")
        if args.compile:
            compiler = shutil.which("cl65")
            if not compiler:
                raise RuntimeError("cl65 was not found. Install cc65 or omit --compile.")
            args.rom.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run([compiler, "-O", "-t", "nes", str(args.output), "-o", str(args.rom)], check=True)
            print(f"ROM built: {args.rom}")
        elif shutil.which("cl65"):
            print("cc65 detected. Add --compile to produce output.nes.")
        else:
            print("cc65 not detected; install cc65 and pass --compile to create a ROM.")
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"build_rom.py: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
