/*
 * Slot-in data template for the Ember Run NES data cartridge.
 * Run: python3 tools/build_rom.py "Lava cavern" --output game.c
 * The AI_* tokens are intentionally simple for safe, deterministic replacement.
 */
const unsigned char palette[16] = {
    /* AI_PALETTE_DATA */
};

/* 16 x 15 logical level cells: 0 empty, 1 brick, 2 hazard. */
const unsigned char level_map[240] = {
    /* AI_LEVEL_MAP */
};

const char screen_text[] = AI_SCREEN_TEXT;

/* Keep a valid cc65 entry point; attach a PPU/game loop for your chosen CHR set. */
int main(void) {
    for (;;) {
        /* Data is ready for a NES runtime to consume. */
    }
    return 0;
}
