# PlayGround

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Created using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/beyondroidborgbot-eng/PlayGround)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/beyondroidborgbot-eng/PlayGround)

- 🎮 [Open the project](https://go.ondev.store/beyondroidborgbot-eng/PlayGround).
- ✨ [Remix this project](https://go.ondev.store/beyondroidborgbot-eng/PlayGround?remix=1).
- 💻 [Explore the source](https://github.com/beyondroidborgbot-eng/PlayGround).
- 🛠️ [Check build runs](https://github.com/beyondroidborgbot-eng/PlayGround/actions).
- 🐛 [Report an issue](https://github.com/beyondroidborgbot-eng/PlayGround/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/beyondroidborgbot-eng).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
<!-- omgithub:readme:end -->

## Ember Run

A complete, keyboard- and touch-playable 8-bit cave escape game. Collect all five ember crystals, avoid lava and the cave bat, then reach the green exit. It runs locally in a browser with no build step.

### Play

Open `index.html` in a browser, or serve this directory over HTTP (for example, `python3 -m http.server 8000`). Use **WASD / arrow keys** to move and **Space** to dash. On a phone, use the on-screen D-pad and Dash button. Sound can be toggled in the top-right.

### Optional cc65 data-generation workflow

The Python helper makes a validated C source file from a level prompt. It needs only Python 3; without credentials it uses a deterministic offline generator:

```sh
python3 tools/build_rom.py "Frost temple"
```

To use an OpenAI-compatible chat-completions API, set `NES_LLM_API_KEY`; optionally configure `NES_LLM_URL` and `NES_LLM_MODEL`. The response is checked before it reaches the C template: 16 safe NES palette bytes (excluding `0x0D`), an uppercase label of at most 20 characters, and exactly 240 map cells with tile IDs 0–2.

Install cc65 if you want to run the optional compiler step (`sudo apt install cc65` on Debian/Ubuntu, or `brew install cc65` on macOS), then:

```sh
python3 tools/build_rom.py "Lava cavern" --compile
```

The generated C source is `game.c`; the compiler output is `output.nes`. `main.c` is a **slot-in data/template scaffold** for a cc65 NES project, not the browser game’s runtime. You will need to connect its palette/map/text data to your own PPU/CHR game runtime before treating the generated ROM as a finished playable cartridge. Mesen is an optional emulator/debugger; install it from its official releases and open `output.nes` to inspect ROM builds. No compiler or emulator is required to play Ember Run in the browser.

