export type RomOptions = {
  prgSize: 16 | 32;
  region: 'NTSC' | 'PAL';
  mirroring: 'Horizontal' | 'Vertical';
  palette?: number[];
};

const DEFAULT_PALETTE = [0x0f, 0x01, 0x11, 0x21, 0x0f, 0x06, 0x16, 0x26, 0x0f, 0x09, 0x19, 0x29, 0x0f, 0x0c, 0x1c, 0x2c];

/** Builds a valid iNES 1.0 NROM image with executable 6502 code and an 8KB CHR bank. */
export function buildNesRom(options: RomOptions): Uint8Array {
  const prgSize = options.prgSize * 1024;
  const prg = new Uint8Array(prgSize).fill(0xea);
  const code: number[] = [];
  const labels: Record<string, number> = {};
  const branches: Array<{ at: number; label: string }> = [];
  const emit = (...bytes: number[]) => code.push(...bytes.map((byte) => byte & 0xff));
  const label = (name: string) => { labels[name] = code.length; };
  const branch = (opcode: number, name: string) => { emit(opcode, 0); branches.push({ at: code.length - 1, label: name }); };

  // Reset: disable interrupts/rendering, initialize stack, then wait two vblanks.
  emit(0x78, 0xd8, 0xa2, 0x40, 0x8e, 0x17, 0x40, 0xa2, 0xff, 0x9a, 0xe8);
  emit(0x8e, 0x00, 0x20, 0x8e, 0x01, 0x20, 0x2c, 0x02, 0x20);
  label('vblank1'); emit(0x2c, 0x02, 0x20); branch(0x10, 'vblank1');
  label('vblank2'); emit(0x2c, 0x02, 0x20); branch(0x10, 'vblank2');

  // Set all four background palettes through $2007.
  emit(0xa9, 0x3f, 0x8d, 0x06, 0x20, 0xa9, 0x00, 0x8d, 0x06, 0x20);
  const palette = options.palette?.length ? options.palette : DEFAULT_PALETTE;
  for (let i = 0; i < 32; i += 1) {
    const color = palette[i % palette.length] ?? DEFAULT_PALETTE[i % DEFAULT_PALETTE.length];
    emit(0xa9, color, 0x8d, 0x07, 0x20);
  }

  // Fill the nametable with tile 1, then clear the attribute bytes.
  emit(0xa9, 0x20, 0x8d, 0x06, 0x20, 0xa9, 0x00, 0x8d, 0x06, 0x20);
  emit(0xa9, 0x01, 0xa0, 0x04, 0xa2, 0x00);
  label('nametable'); emit(0x8d, 0x07, 0x20, 0xe8); branch(0xd0, 'nametable');
  emit(0x88); branch(0xd0, 'nametable');
  emit(0xa9, 0x23, 0x8d, 0x06, 0x20, 0xa9, 0xc0, 0x8d, 0x06, 0x20);
  emit(0xa9, 0x00, 0xa2, 0x40);
  label('clearAttributes'); emit(0x8d, 0x07, 0x20, 0xca); branch(0xd0, 'clearAttributes');

  // Enable NMI and background/sprite rendering. The main thread idles forever.
  emit(0xa9, 0x80, 0x8d, 0x00, 0x20, 0xa9, 0x1e, 0x8d, 0x01, 0x20);
  label('idle'); emit(0x4c, labels.idle & 0xff, 0x80);
  const nmi = code.length;
  emit(0x40); // RTI is safe for NMI and masked IRQ vector.

  for (const fix of branches) {
    const target = labels[fix.label];
    const displacement = target - (fix.at + 1);
    if (displacement < -128 || displacement > 127) throw new Error(`Branch out of range: ${fix.label}`);
    code[fix.at] = displacement & 0xff;
  }
  code.forEach((byte, index) => { prg[index] = byte; });

  // A tiny 8x8 checker/star tile in pattern table 0; all other CHR bytes are transparent/background color.
  const chr = new Uint8Array(8192);
  const tileOne = [0x18, 0x3c, 0x7e, 0xdb, 0xff, 0x7e, 0x24, 0x00];
  tileOne.forEach((byte, index) => { chr[16 + index] = byte; });
  [0x7e, 0x42, 0x5a, 0x5a, 0x42, 0x66, 0x3c, 0x18].forEach((byte, index) => { chr[16 + 8 + index] = byte; });

  const header = new Uint8Array(16);
  header.set([0x4e, 0x45, 0x53, 0x1a]);
  header[4] = options.prgSize === 16 ? 1 : 2;
  header[5] = 1; // One 8KB CHR bank.
  header[6] = options.mirroring === 'Vertical' ? 0x01 : 0x00;
  header[7] = 0x00; // iNES 1.0, mapper 0 (NROM).
  header[9] = options.region === 'PAL' ? 0x01 : 0x00;

  const image = new Uint8Array(header.length + prg.length + chr.length);
  image.set(header, 0);
  image.set(prg, header.length);
  image.set(chr, header.length + prg.length);
  // NMI, RESET, IRQ vectors at the final six PRG bytes ($FFFA-$FFFF).
  const resetAddress = 0x8000;
  const nmiAddress = 0x8000 + nmi;
  const vectorStart = prg.length - 6;
  prg[vectorStart] = nmiAddress & 0xff; prg[vectorStart + 1] = nmiAddress >> 8;
  prg[vectorStart + 2] = resetAddress & 0xff; prg[vectorStart + 3] = resetAddress >> 8;
  prg[vectorStart + 4] = nmiAddress & 0xff; prg[vectorStart + 5] = nmiAddress >> 8;
  image.set(prg, header.length);
  return image;
}

export function downloadBytes(bytes: Uint8Array, filename: string, mime = 'application/octet-stream') {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
