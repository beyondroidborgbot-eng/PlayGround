(() => {
  'use strict';
  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const overlay = document.querySelector('#overlay');
  const title = document.querySelector('#overlayTitle');
  const kicker = document.querySelector('#overlayKicker');
  const copy = document.querySelector('#overlayCopy');
  const hint = document.querySelector('#overlayHint');
  const startButton = document.querySelector('#startButton');
  const bestNode = document.querySelector('#bestScore');
  const soundButton = document.querySelector('#soundToggle');
  const dashButton = document.querySelector('#dashButton');
  const crystalCount = document.querySelector('#crystalCount');
  const heartCount = document.querySelector('#heartCount');
  const W = 256, H = 240, TILE = 8, COLS = 32, ROWS = 30;
  const colors = { deep:'#101626', floor:'#20283a', floor2:'#252d3e', wall:'#444557', wallTop:'#696074', lava:'#dc563d', glow:'#ffad57', gold:'#ffd56e', mint:'#91e7a5' };
  const map = new Uint8Array(COLS * ROWS);
  const at = (x, y) => y * COLS + x;
  const setTile = (x, y, value) => { if (x >= 0 && x < COLS && y >= 0 && y < ROWS) map[at(x, y)] = value; };
  // 0 = cave floor, 1 = solid rock, 2 = hot lava. The top three rows sit under the HUD.
  for (let x = 0; x < COLS; x++) { setTile(x, 3, 1); setTile(x, ROWS - 1, 1); }
  for (let y = 3; y < ROWS; y++) { setTile(0, y, 1); setTile(COLS - 1, y, 1); }
  const rockLine = (x1, y1, x2, y2) => {
    const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1); let x = x1, y = y1;
    for (;;) { setTile(x, y, 1); if (x === x2 && y === y2) break; x += dx; y += dy; }
  };
  rockLine(7, 7, 12, 7); rockLine(12, 7, 12, 12);
  rockLine(20, 6, 25, 6); rockLine(20, 6, 20, 11);
  rockLine(4, 17, 10, 17); rockLine(23, 14, 28, 14);
  rockLine(15, 20, 15, 24);
  // Lava is placed beside the main routes, leaving generous ways around it.
  [[4,10],[5,10],[6,10],[25,10],[26,10],[27,10],[17,15],[18,15],[19,15],[7,22],[8,22],[9,22],[25,22],[26,22]].forEach(([x,y]) => setTile(x,y,2));
  const gems = [
    { x: 54, y: 61, taken: false }, { x: 205, y: 65, taken: false },
    { x: 142, y: 104, taken: false }, { x: 45, y: 190, taken: false },
    { x: 202, y: 190, taken: false }
  ];
  const player = { x: 21, y: 57, r: 3.2, face: 1, hearts: 3, invuln: 0, dash: 0, dashCooldown: 0, crystals: 0, step: 0 };
  const bat = { x: 175, y: 112, phase: 0, stun: 0 };
  let started = false, ended = false, won = false, last = 0, elapsed = 0, particles = [], audio = null, soundOn = true, touchDir = '', dashQueued = false;
  const keyState = new Set();
  let best = Number(localStorage.getItem('emberRunBest') || 0);
  bestNode.textContent = best ? String(best) : '—';

  function tone(freq, duration = .07, type = 'square', volume = .035) {
    if (!soundOn) return;
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = type; osc.frequency.value = freq; gain.gain.setValueAtTime(volume, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + duration);
      osc.connect(gain); gain.connect(audio.destination); osc.start(); osc.stop(audio.currentTime + duration);
    } catch (_) { /* Audio is an optional flourish. */ }
  }
  function burst(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, speed = 18 + Math.random() * 48;
      particles.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: .35 + Math.random() * .3, color, size: Math.random() < .5 ? 2 : 3 });
    }
  }
  function blocked(x, y) {
    const points = [[-player.r,-player.r],[player.r,-player.r],[-player.r,player.r],[player.r,player.r]];
    return points.some(([ox,oy]) => {
      const tx = Math.floor((x + ox) / TILE), ty = Math.floor((y + oy) / TILE);
      return tx < 0 || tx >= COLS || ty < 3 || ty >= ROWS || map[at(tx,ty)] === 1;
    });
  }
  function tileAt(x,y) { const tx=Math.floor(x/TILE),ty=Math.floor(y/TILE); return tx<0||tx>=COLS||ty<0||ty>=ROWS?1:map[at(tx,ty)]; }
  function reset() {
    Object.assign(player, { x:21,y:57,hearts:3,invuln:0,dash:0,dashCooldown:0,crystals:0,step:0 });
    gems.forEach(g => g.taken = false); bat.x=175;bat.y=112;bat.phase=0;bat.stun=0;
    particles=[]; elapsed=0; won=false; ended=false; started=true; if(crystalCount)crystalCount.textContent='0'; if(heartCount)heartCount.textContent='3'; overlay.classList.add('hidden'); tone(440,.08);
  }
  function showEnd(isWin) {
    ended=true; started=false; won=isWin;
    if (player.crystals > best) { best=player.crystals; localStorage.setItem('emberRunBest',String(best)); bestNode.textContent=String(best); }
    kicker.textContent = isWin ? 'CAVE CLEARED · BEAUTIFUL RUN' : 'THE CAVE CLAIMS ANOTHER';
    title.innerHTML = isWin ? 'YOU<br><span>ESCAPED</span>' : 'TRY<br><span>AGAIN</span>';
    copy.textContent = isWin ? `All five embers found in ${Math.floor(elapsed)} seconds.` : `${player.crystals} of 5 crystals recovered. The exit is still down there.`;
    hint.textContent = 'WASD / ARROWS TO MOVE'; startButton.innerHTML = '<span>▶</span> PLAY AGAIN'; overlay.classList.remove('hidden');
    if (isWin) tone(660,.25,'triangle'); else tone(145,.35,'sawtooth');
  }
  function movePlayer(dx,dy,dt) {
    const speed = player.dash > 0 ? 190 : 102;
    const x = player.x + dx * speed * dt, y = player.y + dy * speed * dt;
    if (!blocked(x,player.y)) player.x=x;
    if (!blocked(player.x,y)) player.y=y;
    if (dx) player.face = dx > 0 ? 1 : -1;
  }
  function update(dt) {
    if (!started) return;
    elapsed += dt;
    player.invuln=Math.max(0,player.invuln-dt); player.dash=Math.max(0,player.dash-dt); player.dashCooldown=Math.max(0,player.dashCooldown-dt);
    if (dashQueued && player.dashCooldown <= 0) { player.dash=.16; player.dashCooldown=.78; tone(260,.045,'square',.025); }
    dashQueued=false;
    let dx=(keyState.has('ArrowRight')||keyState.has('KeyD')||touchDir==='right'?1:0)-(keyState.has('ArrowLeft')||keyState.has('KeyA')||touchDir==='left'?1:0);
    let dy=(keyState.has('ArrowDown')||keyState.has('KeyS')||touchDir==='down'?1:0)-(keyState.has('ArrowUp')||keyState.has('KeyW')||touchDir==='up'?1:0);
    if(dx&&dy){dx*=.707;dy*=.707;}
    if (dx||dy) { movePlayer(dx,dy,dt); player.step += dt*13; }
    const tile=tileAt(player.x,player.y);
    if(tile===2 && player.invuln===0){ damage(); }
    for(const gem of gems){
      if(!gem.taken && Math.hypot(player.x-gem.x,player.y-gem.y)<8){gem.taken=true;player.crystals++;if(crystalCount)crystalCount.textContent=String(player.crystals);burst(gem.x,gem.y,colors.gold,10);tone(720+player.crystals*70,.1,'triangle');}
    }
    bat.phase+=dt*2.7; bat.stun=Math.max(0,bat.stun-dt);
    const targetX=player.x+Math.sin(bat.phase*.8)*24, targetY=player.y+Math.cos(bat.phase)*20;
    if(bat.stun===0){const d=Math.hypot(targetX-bat.x,targetY-bat.y)||1;bat.x+=(targetX-bat.x)/d*23*dt;bat.y+=(targetY-bat.y)/d*23*dt;}
    if(Math.hypot(player.x-bat.x,player.y-bat.y)<8 && player.invuln===0){bat.stun=.85;damage();}
    if(player.crystals===5 && Math.hypot(player.x-238,player.y-220)<11) showEnd(true);
    particles=particles.filter(p=>p.life>0);
    for(const p of particles){p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=25*dt;p.life-=dt;}
  }
  function damage(){
    player.hearts--; if(heartCount)heartCount.textContent=String(player.hearts);player.invuln=1.35;burst(player.x,player.y,colors.orange,11);tone(115,.18,'sawtooth');
    player.x=21;player.y=57;
    if(player.hearts<=0) showEnd(false);
  }
  function drawTile(x,y,id){
    const px=x*TILE, py=y*TILE;
    if(id===1){ctx.fillStyle=colors.wall;ctx.fillRect(px,py,8,8);ctx.fillStyle=colors.wallTop;ctx.fillRect(px,py,8,2);ctx.fillStyle='#777081';ctx.fillRect(px+1,py+3,2,1);ctx.fillStyle='#292d3c';ctx.fillRect(px+5,py+5,2,1);}
    else if(id===2){ctx.fillStyle='#7c342f';ctx.fillRect(px,py,8,8);ctx.fillStyle=colors.lava;ctx.fillRect(px,py+2,8,5);ctx.fillStyle=colors.glow;ctx.fillRect(px+(Math.floor(elapsed*8+x)%5),py+2,3,1);ctx.fillStyle='#ffda78';if((x+y+Math.floor(elapsed*9))%3===0)ctx.fillRect(px+5,py+4,1,1);}
    else {ctx.fillStyle=((x*7+y*13)%5===0)?colors.floor2:colors.floor;ctx.fillRect(px,py,8,8);if((x*11+y*3)%17===0){ctx.fillStyle='#394153';ctx.fillRect(px+2,py+5,2,1);}}
  }
  function drawGem(g){if(g.taken)return;const bob=Math.sin(elapsed*4+g.x)*1.5,x=Math.round(g.x),y=Math.round(g.y+bob);ctx.fillStyle='#704c53';ctx.fillRect(x-3,y-3,6,6);ctx.fillStyle=colors.gold;ctx.fillRect(x-2,y-3,4,5);ctx.fillStyle='#fff0a0';ctx.fillRect(x-1,y-2,1,2);ctx.fillStyle='#df8e56';ctx.fillRect(x-1,y+2,3,2);}
  function drawPlayer(){
    if(player.invuln>0 && Math.floor(elapsed*16)%2===0)return;
    const x=Math.round(player.x),y=Math.round(player.y), bob=(player.step%1>.5)?1:0;
    ctx.save();ctx.translate(x,y+bob);ctx.scale(player.face,1);
    // Tiny lantern-bearing miner, drawn entirely from chunky pixels.
    ctx.fillStyle='#202339';ctx.fillRect(-4,1,8,6);ctx.fillStyle='#d99a68';ctx.fillRect(-3,-5,6,6);ctx.fillStyle='#f2bd83';ctx.fillRect(-2,-4,4,3);
    ctx.fillStyle='#4b3546';ctx.fillRect(-4,-6,8,2);ctx.fillStyle='#f28051';ctx.fillRect(-3,-8,6,3);ctx.fillStyle='#ffd06d';ctx.fillRect(1,-3,1,1);
    ctx.fillStyle='#ef814f';ctx.fillRect(-3,6,2,2);ctx.fillRect(1,6,2,2);ctx.fillStyle='#72b5ad';ctx.fillRect(-4,0,8,3);
    ctx.fillStyle='#ffd978';ctx.fillRect(4,-2,3,4);ctx.fillStyle='#fff2a3';ctx.fillRect(6,-1,2,2);
    ctx.restore();
  }
  function drawBat(){const flap=Math.floor(elapsed*12)%2;ctx.fillStyle='#453449';ctx.fillRect(Math.round(bat.x)-3,Math.round(bat.y)-2,7,5);ctx.fillStyle='#685067';ctx.fillRect(Math.round(bat.x)-6,Math.round(bat.y)+(flap?0:-3),4,3);ctx.fillRect(Math.round(bat.x)+3,Math.round(bat.y)+(flap?0:-3),4,3);ctx.fillStyle='#ff8c65';ctx.fillRect(Math.round(bat.x)+1,Math.round(bat.y)-1,1,1);}
  function drawHud(){
    ctx.fillStyle='#111522';ctx.fillRect(0,0,W,24);ctx.fillStyle='#343849';ctx.fillRect(0,23,W,1);
    ctx.fillStyle='#f3e8cd';ctx.font='7px monospace';ctx.textBaseline='top';ctx.fillText('EMBER RUN',7,5);
    ctx.fillStyle='#a2a3ad';ctx.fillText('CRYSTALS',83,5);
    for(let i=0;i<5;i++){ctx.fillStyle=i<player.crystals?colors.gold:'#55596a';ctx.fillRect(124+i*9,6,5,7);if(i<player.crystals){ctx.fillStyle='#fff2a3';ctx.fillRect(126+i*9,7,1,2);}}
    ctx.fillStyle='#a2a3ad';ctx.fillText('HP',190,5);
    for(let i=0;i<3;i++){ctx.fillStyle=i<player.hearts?colors.orange:'#4b3b48';ctx.fillRect(204+i*11,6,7,6);ctx.fillRect(206+i*11,4,3,2);}
    if(player.crystals===5){ctx.fillStyle=colors.mint;ctx.fillText('EXIT OPEN!',7,15);}
    else {ctx.fillStyle='#777d8e';ctx.fillText('FIND 5 EMBERS',7,15);}
    ctx.fillStyle='#777d8e';ctx.fillText(String(Math.floor(elapsed)).padStart(3,'0')+'s',225,15);
  }
  function drawExit(){const x=238,y=220,open=player.crystals===5;ctx.fillStyle=open?'#426554':'#3e414e';ctx.fillRect(x-6,y-9,12,16);ctx.fillStyle=open?'#7fc28b':'#676879';ctx.fillRect(x-4,y-7,8,13);ctx.fillStyle=open?colors.mint:'#f4c769';ctx.fillRect(x+2,y,1,2);if(open){ctx.fillStyle='#b9ffb5';ctx.fillRect(x-2,y-5,4,9);}}
  function render(){
    ctx.fillStyle=colors.deep;ctx.fillRect(0,0,W,H);
    for(let y=3;y<ROWS;y++)for(let x=0;x<COLS;x++)drawTile(x,y,map[at(x,y)]);
    drawExit();gems.forEach(drawGem);drawBat();drawPlayer();
    for(const p of particles){ctx.globalAlpha=Math.max(0,p.life/0.55);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,p.size,p.size);}ctx.globalAlpha=1;
    drawHud();
    if(started&&player.crystals===5){ctx.fillStyle='#101522cc';ctx.fillRect(56,105,144,26);ctx.fillStyle=colors.mint;ctx.font='8px monospace';ctx.textAlign='center';ctx.fillText('THE EXIT IS OPEN!',128,114);ctx.textAlign='left';}
  }
  function frame(now){const dt=Math.min(.04,(now-last)/1000||0);last=now;update(dt);render();requestAnimationFrame(frame);}
  requestAnimationFrame(frame);
  startButton.addEventListener('click',reset);
  document.addEventListener('keydown',e=>{
    const keys=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'];
    if(keys.includes(e.code))e.preventDefault();
    keyState.add(e.code);
    if(e.code==='Space'&&!e.repeat)dashQueued=true;
    if((e.code==='Enter'||e.code==='Space')&&!started) { if(e.code==='Enter'||ended) reset(); }
  });
  document.addEventListener('keyup',e=>keyState.delete(e.code));
  window.addEventListener('blur',()=>keyState.clear());
  document.querySelectorAll('.dpad button').forEach(button=>{
    const dir=button.dataset.dir;
    const on=ev=>{ev.preventDefault();touchDir=dir;};
    const off=ev=>{ev.preventDefault();if(touchDir===dir)touchDir='';};
    button.addEventListener('pointerdown',on);button.addEventListener('pointerup',off);button.addEventListener('pointercancel',off);button.addEventListener('pointerleave',off);
  });
  dashButton.addEventListener('pointerdown',e=>{e.preventDefault();dashQueued=true;});
  soundButton.addEventListener('click',()=>{soundOn=!soundOn;soundButton.innerHTML=soundOn?'♫ <span>Sound on</span>':'♫ <span>Sound off</span>';if(soundOn)tone(560,.07);});
})();
