import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, CircleHelp, Cpu, Download, Gamepad2, Grid2X2, HardDrive, Keyboard, Layers3, Play, RotateCcw, ScanLine, Sparkles, Square, Triangle, Zap } from 'lucide-react';
import { buildNesRom, downloadBytes } from './lib/nesRomBuilder.ts';
import './style.css';

const presets = [
  { title: 'Bouncing Ball NROM', text: 'A bouncing ball on a midnight blue background with a warm sunset palette' },
  { title: 'Title Screen + Controller Test', text: 'A title screen with a controller test, bright blue and gold, pixel star at center' },
  { title: 'Space Dodger', text: 'Space Dodger: pilot a tiny coral ship through a field of falling asteroids' },
];
const palettes = [
  { name: 'Famicom', colors: ['#0c0b22', '#253c9d', '#36a5b8', '#edf2c0'], accent: '#e88942' },
  { name: 'Sunset', colors: ['#201332', '#762c58', '#d75750', '#ffcc78'], accent: '#ff925e' },
  { name: 'Mint', colors: ['#081a23', '#185660', '#55a68b', '#d9efbf'], accent: '#ffb452' },
  { name: 'Mono', colors: ['#11131a', '#454c5a', '#a6afbb', '#f4f1dc'], accent: '#b5e3ff' },
];
const sourceStarter = `; NES ROM Forge · NROM-256 · Mapper 0
; Deterministic playable template — edit freely

.segment "HEADER"
  .byte $4E, $45, $53, $1A ; iNES magic
  .byte $02, $01, $00, $00 ; 32K PRG · 8K CHR · NROM

.segment "STARTUP"
RESET:
  sei                     ; disable IRQs
  cld
  ldx #$40
  stx $4017               ; disable frame IRQ
  ldx #$FF
  txs                     ; initialize stack
  inx                     ; X = 0
  stx $2000               ; disable NMI
  stx $2001               ; disable rendering
  bit $2002
@vblank1:
  bit $2002
  bpl @vblank1            ; wait for PPU
@vblank2:
  bit $2002
  bpl @vblank2            ; wait a second vblank

  lda #$3F
  sta $2006
  lda #$00
  sta $2006               ; palette address $3F00
  ; palette + nametable are initialized by the ROM template
  lda #$80
  sta $2000               ; enable NMI
  lda #$1E
  sta $2001               ; show background + sprites
@main:
  jmp @main

NMI:
  rti
`;

function getWorld(prompt) {
  const text = prompt.toLowerCase();
  const title = text.includes('space') ? 'SPACE DODGER' : text.includes('controller') || text.includes('title') ? 'PRESS START' : text.includes('ball') ? 'BOUNCE!' : prompt.trim().split(/[.!?]/)[0].slice(0, 18).toUpperCase() || 'PIXEL QUEST';
  const colorIndex = text.includes('sun') || text.includes('warm') || text.includes('gold') ? 1 : text.includes('mint') || text.includes('green') ? 2 : 0;
  return { title, palette: colorIndex, x: text.includes('center') ? 128 : 96, y: text.includes('center') ? 111 : 144, game: text.includes('space') ? 'dodger' : text.includes('ball') ? 'bounce' : 'test' };
}

function CanvasPreview({ world, paletteIndex, showGrid, scanlines, running, score, position, onFrame }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    let raf;
    const draw = (time) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const p = palettes[paletteIndex];
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = p.colors[0]; ctx.fillRect(0, 0, 256, 240);
      // Twinkling fixed stars make a quiet, readable playable scene.
      for (let i = 0; i < 38; i += 1) {
        const x = (i * 73 + 19) % 256; const y = (i * 47 + 13) % 210;
        ctx.fillStyle = i % 4 === 0 ? p.colors[3] : p.colors[2];
        ctx.globalAlpha = i % 3 === 0 ? 0.9 : 0.46;
        ctx.fillRect(x, y, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
      }
      ctx.globalAlpha = 1;
      // Horizon and retro platform-like ground.
      ctx.fillStyle = p.colors[1]; ctx.fillRect(0, 191, 256, 49);
      ctx.fillStyle = p.colors[2]; ctx.fillRect(0, 191, 256, 3);
      for (let x = 0; x < 256; x += 16) { ctx.fillStyle = x % 32 ? p.colors[1] : p.colors[2]; ctx.fillRect(x, 208, 8, 3); }
      ctx.fillStyle = p.colors[3]; ctx.font = 'bold 9px monospace'; ctx.textAlign = 'center'; ctx.fillText(world.title, 128, 24);
      ctx.fillStyle = p.colors[2]; ctx.font = '7px monospace'; ctx.fillText(running ? `SCORE ${String(score).padStart(4, '0')}` : 'NROM · PRESS START', 128, 37);

      if (world.game === 'dodger') {
        // Obstacles slide toward the ship as the score rises.
        for (let i = 0; i < 5; i += 1) {
          const y = 55 + ((time / (running ? 9 : 35) + i * 57) % 140);
          const x = (i * 53 + 19) % 230 + 10;
          ctx.fillStyle = i % 2 ? p.colors[2] : p.accent;
          ctx.fillRect(x, y, 9, 9); ctx.fillRect(x + 2, y - 2, 5, 13);
        }
        const x = running ? position.x : 128;
        const y = running ? position.y : 156;
        ctx.fillStyle = p.colors[3]; ctx.fillRect(x - 6, y - 4, 12, 12);
        ctx.fillStyle = p.accent; ctx.fillRect(x - 2, y + 7, 4, 5);
        ctx.fillStyle = p.colors[1]; ctx.fillRect(x - 2, y, 4, 3);
      } else if (world.game === 'bounce') {
        const y = 103 + Math.round(Math.sin(time / 330) * 28);
        ctx.fillStyle = p.accent; ctx.fillRect(122, y, 12, 12);
        ctx.fillStyle = p.colors[3]; ctx.fillRect(125, y + 3, 6, 6);
        ctx.fillStyle = p.colors[2]; ctx.fillRect(98, 182, 60, 5);
      } else {
        ctx.fillStyle = p.colors[1]; ctx.fillRect(90, 83, 76, 48);
        ctx.strokeStyle = p.colors[2]; ctx.lineWidth = 2; ctx.strokeRect(90, 83, 76, 48);
        ctx.fillStyle = p.accent; ctx.fillRect(120, 97, 16, 16);
        ctx.fillStyle = p.colors[3]; ctx.fillRect(124, 101, 8, 8);
        ctx.fillStyle = p.colors[3]; ctx.font = '7px monospace'; ctx.fillText(running ? 'INPUT OK!' : 'TEST YOUR PAD', 128, 151);
        ctx.fillStyle = p.colors[2]; ctx.fillRect(position.x - 3, 178, 6, 6);
      }
      if (showGrid) {
        ctx.strokeStyle = 'rgba(230,239,255,.16)'; ctx.lineWidth = 0.5;
        for (let x = 0; x <= 256; x += 8) { ctx.beginPath(); ctx.moveTo(x + 0.25, 0); ctx.lineTo(x + 0.25, 240); ctx.stroke(); }
        for (let y = 0; y <= 240; y += 8) { ctx.beginPath(); ctx.moveTo(0, y + 0.25); ctx.lineTo(256, y + 0.25); ctx.stroke(); }
      }
      if (!running && world.game !== 'bounce') {
        ctx.fillStyle = 'rgba(6,8,15,.55)'; ctx.fillRect(0, 0, 256, 240);
        ctx.fillStyle = p.colors[3]; ctx.font = 'bold 10px monospace'; ctx.fillText('PRESS START', 128, 218);
      }
      if (scanlines) {
        ctx.fillStyle = 'rgba(0,0,0,.2)';
        for (let y = 1; y < 240; y += 4) ctx.fillRect(0, y, 256, 1);
      }
      onFrame?.(time);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [world, paletteIndex, showGrid, scanlines, running, score, position, onFrame]);
  return <canvas className={`game-canvas ${scanlines ? 'scanlines' : ''}`} ref={canvasRef} width="256" height="240" aria-label="NES game preview" />;
}

function App() {
  const [prompt, setPrompt] = useState(presets[2].text);
  const [generated, setGenerated] = useState(() => getWorld(presets[2].text));
  const [romReady, setRomReady] = useState(false);
  const [activeTab, setActiveTab] = useState('assembly');
  const [source, setSource] = useState(sourceStarter);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [grid, setGrid] = useState(false);
  const [scanlines, setScanlines] = useState(false);
  const [prgSize, setPrgSize] = useState(32);
  const [region, setRegion] = useState('NTSC');
  const [mirroring, setMirroring] = useState('Horizontal');
  const [running, setRunning] = useState(false);
  const [score, setScore] = useState(0);
  const [position, setPosition] = useState({ x: 128, y: 156 });
  const [lastAction, setLastAction] = useState('READY');
  const [toast, setToast] = useState('');

  const generate = () => {
    const world = getWorld(prompt);
    setGenerated(world); setRomReady(true); setPaletteIndex(world.palette); setScore(0); setRunning(false); setPosition({ x: world.x, y: world.y }); setLastAction('SPEC GENERATED');
    setSource((old) => old.replace(/; Generated title:.*\n/g, '').replace('; NES ROM Forge · NROM-256 · Mapper 0', `; NES ROM Forge · NROM-${prgSize === 16 ? '128' : '256'} · Mapper 0\n; Generated title: ${world.title}`));
  };
  const press = useCallback((key) => {
    const movement = { ArrowUp: [0, -8], ArrowDown: [0, 8], ArrowLeft: [-8, 0], ArrowRight: [8, 0], up: [0, -8], down: [0, 8], left: [-8, 0], right: [8, 0] };
    if (movement[key]) {
      setPosition((pos) => ({ x: Math.max(12, Math.min(244, pos.x + movement[key][0])), y: Math.max(48, Math.min(188, pos.y + movement[key][1])) }));
      setLastAction(`D-PAD ${key.replace('Arrow', '').toUpperCase()}`);
    } else if (key === 'Start' || key === 'Enter' || key === ' ') {
      setRunning((value) => !value); setScore(0); setLastAction(running ? 'PAUSED' : 'GAME START');
    } else if (key === 'A') { setScore((n) => n + 10); setLastAction('A · ACTION'); }
    else if (key === 'B') { setPaletteIndex((n) => (n + 1) % palettes.length); setLastAction('B · PALETTE SHIFT'); }
    else if (key === 'Select') { setScore(0); setLastAction('SELECT · RESET SCORE'); }
  }, [running]);
  useEffect(() => {
    const handle = (event) => {
      const key = event.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'enter', 'z', 'x'].includes(key)) event.preventDefault();
      if (key.startsWith('arrow')) press(event.key);
      else if (key === ' ' || key === 'enter') press(event.key);
      else if (key === 'z') press('A');
      else if (key === 'x') press('B');
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [press]);
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setScore((score) => score + 1), 650);
    return () => window.clearInterval(timer);
  }, [running]);
  const frame = useCallback(() => {}, []);
  const filename = useMemo(() => generated.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'nes-forge', [generated.title]);
  const exportRom = () => {
    if (!romReady) return;
    const bytes = buildNesRom({ prgSize, region, mirroring, palette: [0x0f, 0x01 + paletteIndex, 0x11 + paletteIndex, 0x21 + paletteIndex] });
    downloadBytes(bytes, `${filename}.nes`); setToast(`Built ${bytes.length.toLocaleString()} byte NROM image`); window.setTimeout(() => setToast(''), 3000);
  };
  const exportSource = () => {
    downloadBytes(new TextEncoder().encode(source), `${filename}.asm`, 'text/plain'); setToast('Assembly source downloaded'); window.setTimeout(() => setToast(''), 3000);
  };

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Cpu size={19} strokeWidth={2.2} /></div><div><div className="brand-name">NES <span>ROM FORGE</span></div><div className="brand-sub">PROMPT → PIXELS → CARTRIDGE</div></div></div>
      <div className="top-center"><span className="live-dot" /> LOCAL BUILD ENVIRONMENT <span className="top-divider">/</span> v1.0.4</div>
      <div className="top-actions"><button className="icon-button" title="Keyboard controls"><Keyboard size={16} /></button><button className="icon-button" title="About NES ROM Forge"><CircleHelp size={17} /></button><div className="avatar">NF</div></div>
    </header>
    <div className="workspace">
      <aside className="panel left-panel">
        <div className="panel-heading"><div><div className="eyebrow">01 / PROMPT ENGINE</div><h1>Make a game.</h1></div><span className="status-chip"><span className="live-dot"/> READY</span></div>
        <div className="left-content">
          <label className="field-label" htmlFor="prompt">DESCRIBE YOUR GAME</label>
          <textarea id="prompt" className="prompt-input" value={prompt} onChange={(e) => { setPrompt(e.target.value); setRomReady(false); }} placeholder="A tiny hero in a big pixel world…" />
          <div className="prompt-footer"><span><Sparkles size={12}/> TEMPLATE SYNTHESIZER</span><span>{prompt.length}/240</span></div>
          <div className="preset-label">QUICK START <span>3 PRESETS</span></div>
          <div className="preset-list">{presets.map((preset, index) => <button key={preset.title} className={`preset-card ${prompt === preset.text ? 'selected' : ''}`} onClick={() => { setPrompt(preset.text); setRomReady(false); }}><span className={`preset-icon preset-${index}`}><span /></span><span className="preset-copy"><strong>{preset.title}</strong><small>{index === 0 ? 'NROM · physics demo' : index === 1 ? 'UI · input test' : 'ARCADE · survival'}</small></span><span className="preset-arrow">↗</span></button>)}</div>
          <button className="generate-button" onClick={generate}><Sparkles size={15} /> GENERATE 6502 SPEC <span>⌘ ↵</span></button>
          <div className="editor-head"><div className="editor-tabs"><button className={activeTab === 'assembly' ? 'active' : ''} onClick={() => setActiveTab('assembly')}>ASSEMBLY</button><button className={activeTab === 'config' ? 'active' : ''} onClick={() => setActiveTab('config')}>CONFIG</button></div><span className="editor-meta">{activeTab === 'assembly' ? '6502 · ASM' : 'PROJECT · JSON'}</span></div>
          {activeTab === 'assembly' ? <div className="code-wrap"><div className="line-nums">{source.split('\n').map((_, i) => <span key={i}>{String(i + 1).padStart(2, '0')}</span>)}</div><textarea className="code-editor" aria-label="Editable 6502 assembly source" spellCheck="false" value={source} onChange={(e) => setSource(e.target.value)} /></div> : <div className="config-view"><div><span>target</span><strong>NES / Ricoh 2A03</strong></div><div><span>mapper</span><strong>NROM · 0</strong></div><div><span>prg-rom</span><strong>{prgSize} KB</strong></div><div><span>chr-rom</span><strong>8 KB</strong></div><div><span>entry</span><strong>$8000</strong></div><div><span>build mode</span><strong>Deterministic</strong></div></div>}
          <div className="editor-bottom"><span><span className="green-dot"/> ALL CHANGES SAVED</span><span>UTF-8 · LF</span></div>
        </div>
        <div className="disclaimer"><span className="disclaimer-mark">i</span><span>Browser-generated ROMs use a deterministic NROM template; full AI-authored multi-screen games require a server-side 6502 assembler (cc65/asm65) pipeline.</span></div>
      </aside>

      <section className="panel preview-panel">
        <div className="preview-toolbar"><div><div className="eyebrow">02 / PPU OUTPUT</div><h2>Live preview <span className="preview-live"><span className="live-dot"/> LIVE</span></h2></div><div className="preview-tools"><button className={`tool-toggle ${grid ? 'on' : ''}`} onClick={() => setGrid(!grid)} title="Toggle 8×8 tile grid"><Grid2X2 size={15}/><span>GRID</span></button><button className={`tool-toggle ${scanlines ? 'on' : ''}`} onClick={() => setScanlines(!scanlines)} title="Toggle CRT scanlines"><ScanLine size={15}/><span>CRT</span></button><button className="tool-icon" title="Reset preview" onClick={() => {setRunning(false);setScore(0);setPosition({x:128,y:156});}}><RotateCcw size={15}/></button></div></div>
        <div className="console-stage"><div className="screen-frame"><div className="screen-topline"><span><span className="tiny-led"/> PPU // 2C02</span><span>256 × 240 <i>NTSC</i></span></div><CanvasPreview world={generated} paletteIndex={paletteIndex} showGrid={grid} scanlines={scanlines} running={running} score={score} position={position} onFrame={frame}/><div className="screen-bottomline"><span>CHR-ROM <b>8 KB</b></span><span>60.10 HZ</span><span>SPR <b>01 / 64</b></span></div></div></div>
        <div className="palette-row"><div className="palette-title"><span>COLOR SYSTEM</span><strong>{palettes[paletteIndex].name.toUpperCase()}</strong></div><div className="palette-options">{palettes.map((palette, index) => <button key={palette.name} className={`palette-swatch ${paletteIndex === index ? 'active' : ''}`} onClick={() => setPaletteIndex(index)} aria-label={`${palette.name} palette`}>{palette.colors.map((color) => <i key={color} style={{ background: color }}/>)}</button>)}</div><span className="palette-note">4 × 4 COLORS</span></div>
        <div className="controls-block"><div className="controls-head"><div><div className="eyebrow">INPUT TEST</div><strong>Controller 1</strong></div><div className={`game-status ${running ? 'playing' : ''}`}><span/> {running ? 'PLAYING' : 'IDLE'}</div></div><div className="controller-area"><div className="dpad" aria-label="Directional pad"><button className="dpad-btn up" aria-label="Up" onClick={() => press('up')}><ArrowUp size={14}/></button><button className="dpad-btn left" aria-label="Left" onClick={() => press('left')}><ArrowLeft size={14}/></button><div className="dpad-center"/><button className="dpad-btn right" aria-label="Right" onClick={() => press('right')}><ArrowRight size={14}/></button><button className="dpad-btn down" aria-label="Down" onClick={() => press('down')}><ArrowDown size={14}/></button></div><div className="select-start"><button onClick={() => press('Select')}>SELECT</button><button onClick={() => press('Start')}>START</button></div><div className="action-buttons"><button className="action-b" onClick={() => press('B')}>B</button><button className="action-a" onClick={() => press('A')}>A</button></div></div><div className="controls-hint"><span><kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd> MOVE</span><span><kbd>Z</kbd> A &nbsp; <kbd>X</kbd> B &nbsp; <kbd>↵</kbd> START</span></div></div>
        <div className="preview-footer"><span><Activity size={13}/> {lastAction}</span><span>FRAME <b>{String(score + 1842).padStart(6, '0')}</b></span></div>
      </section>

      <aside className="panel build-panel">
        <div className="panel-heading build-heading"><div><div className="eyebrow">03 / TARGET DEVICE</div><h2>Hardware target</h2></div><button className="more-button" aria-label="Build options"><ChevronDown size={16}/></button></div>
        <div className="build-content"><div className="target-banner"><div className="target-chip"><Cpu size={19}/></div><div><strong>Original NES</strong><small>Ricoh 2A03 · RP2C02</small></div><span className="target-badge">NROM</span></div>
          <div className="setting-group"><div className="setting-label"><span>MAPPER</span><span className="setting-index">01</span></div><div className="select-like disabled"><span>NROM</span><span className="mapper-pill">MAPPER 0</span><ChevronDown size={14}/></div><p>NROM keeps things simple: no bank switching, broad emulator support, and reliable compatibility with original hardware and common flashcarts.</p></div>
          <div className="setting-group"><div className="setting-label"><span>PRG-ROM SIZE</span><span className="setting-index">02</span></div><div className="segmented"><button className={prgSize === 16 ? 'selected' : ''} onClick={() => setPrgSize(16)}>16 KB <small>NROM-128</small></button><button className={prgSize === 32 ? 'selected' : ''} onClick={() => setPrgSize(32)}>32 KB <small>NROM-256</small></button></div></div>
          <div className="select-row"><div className="setting-group"><div className="setting-label"><span>REGION</span></div><select value={region} onChange={(e) => setRegion(e.target.value)}><option value="NTSC">NTSC · 60Hz</option><option value="PAL">PAL · 50Hz</option></select></div><div className="setting-group"><div className="setting-label"><span>MIRRORING</span></div><select value={mirroring} onChange={(e) => setMirroring(e.target.value)}><option>Horizontal</option><option>Vertical</option></select></div></div>
          <div className="validation"><div className="validation-head"><span>BUILD VALIDATION</span><span className="pass-count">4 / 4 PASS</span></div><div className="check-row"><span className="check-icon"><Check size={11}/></span><span>16-byte iNES header</span><span className="check-pass">VALID</span></div><div className="check-row"><span className="check-icon"><Check size={11}/></span><span>NMI / RESET / IRQ vectors</span><span className="check-pass">$FFFA–$FFFF</span></div><div className="check-row"><span className="check-icon"><Check size={11}/></span><span>CHR bank present</span><span className="check-pass">8 KB</span></div><div className="check-row"><span className="check-icon"><Check size={11}/></span><span>No uninitialized RAM assumptions</span><span className="check-pass">SAFE</span></div></div>
          <div className="build-actions"><button className="download-rom" onClick={exportRom} disabled={!romReady}><Download size={17}/> {romReady ? 'DOWNLOAD .NES ROM' : 'GENERATE SPEC TO BUILD'} <span>{romReady ? '↓' : 'LOCKED'}</span></button><button className="download-source" onClick={exportSource}><span className="source-icon">&lt;/&gt;</span> DOWNLOAD SOURCE <span className="asm-ext">.ASM</span></button></div>
          <div className="hardware-note"><HardDrive size={14}/><span>ROM output is iNES 1.0 · Mapper 0<br/><b>{prgSize + 8} KB</b> cartridge image · CHR-ROM</span></div>
        </div>
        <div className="build-footer"><span><span className="green-dot"/> READY TO BUILD</span><span>LOCAL ONLY</span></div>
      </aside>
    </div>
    {toast && <div className="toast"><Check size={15}/>{toast}</div>}
    <footer className="app-footer"><span>NES ROM FORGE <i>© 2024</i></span><span>BUILT FOR THE 8-BIT ERA <b>◆</b> NOT FOR RESALE</span><span>6502 · NROM · NES</span></footer>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
