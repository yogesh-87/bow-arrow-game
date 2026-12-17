(() => {
  const cv = document.getElementById('c'), ctx = cv.getContext('2d');
  const W = 960, H = 540, GROUND = 470, G = 650, MAXP = 150, POWER = 5.6;
  const B = { x: 112, y: 405 };               // bow position

  // ---------- state ----------
  let state = 'menu';                         // menu | play | pause | over
  let arrows, targets, parts, texts, clouds;
  let score, combo, bestStreak, timeLeft, level, wind, windTimer, spawnTimer;
  let shots, hits, lastShot, shake, aimAng = -0.55;
  let drag = null;                            // {px,py} while pulling
  let last = 0;
  let best = 0;
  try { best = +localStorage.getItem('baa_best') || 0; } catch (e) {}

  clouds = [0, 1, 2, 3].map(i => ({ x: i * 260 + 40, y: 50 + (i % 2) * 55, s: 0.7 + i * 0.15, v: 6 + i * 3 }));

  // ---------- sound ----------
  let ac = null;
  function beep(f, d, type = 'sine', vol = 0.08, slide = 0) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, ac.currentTime);
      if (slide) o.frequency.linearRampToValueAtTime(f + slide, ac.currentTime + d);
      g.gain.setValueAtTime(vol, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + d);
      o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
    } catch (e) {}
  }
  const sfx = {
    shoot: () => beep(380, 0.18, 'triangle', 0.09, -220),
    pop:   () => beep(620, 0.12, 'square', 0.06, 300),
    gold:  () => { beep(740, 0.1, 'triangle', 0.08); setTimeout(() => beep(1040, 0.18, 'triangle', 0.08), 90); },
    bird:  () => beep(500, 0.15, 'sawtooth', 0.05, 200),
    bomb:  () => beep(110, 0.45, 'sawtooth', 0.14, -70),
    miss:  () => beep(160, 0.08, 'sine', 0.05),
    end:   () => beep(300, 0.5, 'triangle', 0.1, -180)
  };

  // ---------- game flow ----------
  function reset() {
    arrows = []; targets = []; parts = []; texts = [];
    score = 0; combo = 0; bestStreak = 0; timeLeft = 60; level = 1;
    wind = 0; windTimer = 0; spawnTimer = 0.4; shots = 0; hits = 0; lastShot = 0; shake = 0; drag = null;
    newWind();
  }
  function newWind() {
    wind = Math.round((Math.random() * 2 - 1) * (30 + level * 12));
    windTimer = 7 + Math.random() * 4;
  }
  function start() {
    reset(); state = 'play';
    document.getElementById('menu').classList.add('hide');
    document.getElementById('over').classList.add('hide');
    if (ac && ac.state === 'suspended') ac.resume();
  }
  function endGame() {
    state = 'over'; drag = null; sfx.end();
    const isBest = score > best;
    if (isBest) { best = score; try { localStorage.setItem('baa_best', best); } catch (e) {} }
    document.getElementById('overTitle').textContent = isBest && score > 0 ? 'New high score!' : "Time's up!";
    document.getElementById('oScore').textContent = score;
    document.getElementById('oAcc').textContent = (shots ? Math.round(hits / shots * 100) : 0) + '%';
    document.getElementById('oStreak').textContent = bestStreak;
    document.getElementById('oLevel').textContent = level;
    document.getElementById('bestOver').textContent = 'Best: ' + best;
    document.getElementById('over').classList.remove('hide');
  }
  function togglePause() {
    if (state === 'play') { state = 'pause'; drag = null; }
    else if (state === 'pause') { state = 'play'; last = performance.now(); }
  }

  // ---------- spawning ----------
  function spawn() {
    const r = Math.random();
    if (r < 0.58) {
      const cols = ['#d6402f', '#e8772e', '#3b8fd9', '#8a4fc7', '#33a85c'];
      targets.push({ t: 'balloon', x: 330 + Math.random() * 590, y: H + 30, r: 24, vy: -(45 + level * 6 + Math.random() * 25), ph: Math.random() * 6, col: cols[Math.random() * cols.length | 0], pts: 10 });
    } else if (r < 0.74) {
      targets.push({ t: 'bird', x: W + 30, y: 70 + Math.random() * 190, r: 20, vx: -(90 + level * 12 + Math.random() * 40), ph: Math.random() * 6, pts: 20 });
    } else if (r < 0.87) {
      targets.push({ t: 'gold', x: 380 + Math.random() * 540, y: H + 30, r: 17, vy: -(95 + level * 8), ph: Math.random() * 6, pts: 30 });
    } else {
      targets.push({ t: 'bomb', x: 330 + Math.random() * 590, y: H + 30, r: 21, vy: -(55 + level * 6), ph: Math.random() * 6, pts: 0 });
    }
  }

  // ---------- effects ----------
  function burst(x, y, col, n = 14) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = 60 + Math.random() * 220;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, l: 0.5 + Math.random() * 0.4, m: 0.9, col });
    }
  }
  function float(x, y, s, col) { texts.push({ x, y, s, col, l: 1 }); }

  // ---------- input ----------
  function pos(e) {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  }
  function setAim(p) {
    let dx = B.x - p.x, dy = B.y - p.y;
    let d = Math.hypot(dx, dy);
    let ang = Math.atan2(dy, dx);
    ang = Math.max(-1.45, Math.min(0.35, ang));
    drag = { pull: Math.min(d, MAXP), ang };
  }
  cv.addEventListener('pointerdown', e => {
    if (state === 'pause') { togglePause(); return; }
    if (state !== 'play') return;
    cv.setPointerCapture(e.pointerId);
    setAim(pos(e));
  });
  cv.addEventListener('pointermove', e => {
    if (state === 'play' && drag) setAim(pos(e));
  });
  function release() {
    if (state !== 'play' || !drag) return;
    const now = performance.now();
    if (drag.pull >= 25 && now - lastShot > 330) {
      const v = drag.pull * POWER;
      arrows.push({ x: B.x + Math.cos(drag.ang) * 30, y: B.y + Math.sin(drag.ang) * 30, vx: Math.cos(drag.ang) * v, vy: Math.sin(drag.ang) * v, ang: drag.ang, hit: false, stuck: 0 });
      shots++; lastShot = now; aimAng = drag.ang; sfx.shoot();
    }
    drag = null;
  }
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', () => { drag = null; });
  window.addEventListener('keydown', e => {
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') togglePause();
  });
  window.addEventListener('blur', () => { if (state === 'play') togglePause(); });
  document.getElementById('startBtn').onclick = start;
  document.getElementById('againBtn').onclick = start;
  document.getElementById('bestMenu').textContent = best ? 'Best score: ' + best : 'No score yet. Be the first!';

  // ---------- update ----------
  function update(dt) {
    timeLeft -= dt;
    if (timeLeft <= 0) { timeLeft = 0; endGame(); return; }
    level = 1 + Math.floor(score / 150);
    windTimer -= dt; if (windTimer <= 0) newWind();
    spawnTimer -= dt;
    if (spawnTimer <= 0) { spawn(); spawnTimer = Math.max(0.45, 1.25 - level * 0.09) * (0.7 + Math.random() * 0.6); }

    for (const t of targets) {
      t.ph += dt * 2.2;
      if (t.t === 'bird') { t.x += t.vx * dt; t.y += Math.sin(t.ph * 1.5) * 30 * dt; }
      else { t.y += t.vy * dt; t.x += Math.sin(t.ph) * 22 * dt + (t.t === 'gold' ? Math.cos(t.ph * 1.7) * 40 * dt : 0); }
    }
    targets = targets.filter(t => t.y > -50 && t.x > -50);

    for (const a of arrows) {
      if (a.stuck) { a.stuck -= dt; continue; }
      const steps = 4, h = dt / steps;
      for (let s = 0; s < steps && !a.hit && !a.stuck; s++) {
        a.vx += wind * h; a.vy += G * h;
        a.x += a.vx * h; a.y += a.vy * h;
        a.ang = Math.atan2(a.vy, a.vx);
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          if (Math.hypot(a.x - t.x, a.y - t.y) < t.r + 3) { hitTarget(t); targets.splice(i, 1); a.hit = true; break; }
        }
        if (!a.hit && a.y >= GROUND) { a.y = GROUND; a.stuck = 1.6; missed(); }
        if (!a.hit && (a.x > W + 60 || a.x < -60)) { a.hit = true; missed(); }
      }
    }
    arrows = arrows.filter(a => !a.hit && !(a.stuck !== 0 && a.stuck <= 0 && a.y >= GROUND));

    for (const p of parts) { p.l -= dt; p.vy += 500 * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    parts = parts.filter(p => p.l > 0);
    for (const t of texts) { t.l -= dt; t.y -= 40 * dt; }
    texts = texts.filter(t => t.l > 0);
    shake = Math.max(0, shake - dt * 20);
  }
  function mult() { return Math.min(5, 1 + Math.floor(combo / 3)); }
  function missed() { combo = 0; sfx.miss(); }
  function hitTarget(t) {
    if (t.t === 'bomb') {
      timeLeft = Math.max(0, timeLeft - 5); score = Math.max(0, score - 20); combo = 0; shake = 14;
      burst(t.x, t.y, '#ff8a1f', 30); burst(t.x, t.y, '#333', 14);
      float(t.x, t.y, '-5s  -20', '#ff4d3a'); sfx.bomb(); return;
    }
    hits++; combo++; bestStreak = Math.max(bestStreak, combo);
    const gain = t.pts * mult(); score += gain;
    if (t.t === 'gold') { timeLeft = Math.min(99, timeLeft + 2); burst(t.x, t.y, '#ffd34d', 22); float(t.x, t.y, '+' + gain + '  +2s', '#ffe27a'); sfx.gold(); }
    else if (t.t === 'bird') { burst(t.x, t.y, '#c9b28a', 12); float(t.x, t.y, '+' + gain, '#fff'); sfx.bird(); }
    else { burst(t.x, t.y, t.col, 14); float(t.x, t.y, '+' + gain, '#fff'); sfx.pop(); }
  }

  // ---------- drawing ----------
  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, GROUND);
    g.addColorStop(0, '#6fb7dd'); g.addColorStop(1, '#f6e3b4');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.arc(820, 90, 42, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,243,176,.3)'; ctx.beginPath(); ctx.arc(820, 90, 64, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (const c of clouds) {
      ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.s, c.s);
      ctx.beginPath(); ctx.arc(0, 0, 26, 0, 7); ctx.arc(30, -10, 32, 0, 7); ctx.arc(64, 0, 24, 0, 7); ctx.rect(0, 0, 64, 24); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#7fa876'; ctx.beginPath(); ctx.moveTo(0, GROUND);
    ctx.bezierCurveTo(150, 330, 300, 400, 470, 340); ctx.bezierCurveTo(620, 290, 800, 400, W, 350); ctx.lineTo(W, GROUND); ctx.fill();
    ctx.fillStyle = '#4d8a3f'; ctx.beginPath(); ctx.moveTo(0, GROUND);
    ctx.bezierCurveTo(200, 400, 360, 440, 560, 410); ctx.bezierCurveTo(740, 385, 860, 430, W, 410); ctx.lineTo(W, GROUND); ctx.fill();
    ctx.fillStyle = '#5b9c47'; ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = '#3f7d3a'; ctx.fillRect(0, GROUND, W, 8);
    ctx.fillStyle = '#6b4a2b'; ctx.fillRect(0, GROUND + 40, W, H);
  }
  function drawArcher() {
    const ang = drag ? drag.ang : aimAng;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#2b1d14'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(84, GROUND); ctx.lineTo(96, 438); ctx.lineTo(108, GROUND); ctx.moveTo(96, 438); ctx.lineTo(96, 400); ctx.stroke();
    ctx.fillStyle = '#2f6b4a'; ctx.fillRect(86, 398, 20, 42);
    ctx.fillStyle = '#f0c9a0'; ctx.beginPath(); ctx.arc(96, 384, 13, 0, 7); ctx.fill();
    ctx.fillStyle = '#8c2f22'; ctx.beginPath(); ctx.arc(96, 380, 14, Math.PI, 0); ctx.fill();
    ctx.fillRect(108, 376, 7, 5);
    // bow
    const pull = drag ? drag.pull / MAXP * 30 : 0;
    ctx.save(); ctx.translate(B.x, B.y); ctx.rotate(ang);
    ctx.strokeStyle = '#7a4a22'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(-8, 0, 42, -1.15, 1.15); ctx.stroke();
    ctx.strokeStyle = '#f4efe2'; ctx.lineWidth = 1.8;
    const ty = Math.sin(1.15) * 42, tx = -8 + Math.cos(1.15) * 42;
    ctx.beginPath(); ctx.moveTo(tx, -ty); ctx.lineTo(-pull - 6, 0); ctx.lineTo(tx, ty); ctx.stroke();
    if (state === 'play' && (drag || performance.now() - lastShot > 330)) drawArrowShape(-pull - 6, 0, 0, 56);
    ctx.restore();
    ctx.strokeStyle = '#f0c9a0'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(98, 404); ctx.lineTo(B.x + Math.cos(ang) * 4, B.y + Math.sin(ang) * 4); ctx.stroke();
  }
  function drawArrowShape(x, y, ang, len) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.strokeStyle = '#8a6a43'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
    ctx.fillStyle = '#9aa3ab'; ctx.beginPath(); ctx.moveTo(len + 10, 0); ctx.lineTo(len - 2, -4.5); ctx.lineTo(len - 2, 4.5); ctx.fill();
    ctx.fillStyle = '#d6402f'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-7, -5); ctx.lineTo(8, -1); ctx.moveTo(0, 0); ctx.lineTo(-7, 5); ctx.lineTo(8, 1); ctx.fill();
    ctx.restore();
  }
  function drawTarget(t) {
    ctx.save(); ctx.translate(t.x, t.y);
    if (t.t === 'balloon' || t.t === 'gold') {
      const col = t.t === 'gold' ? '#f2b134' : t.col;
      ctx.strokeStyle = 'rgba(60,40,20,.6)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, t.r * 1.2); ctx.quadraticCurveTo(6, t.r * 1.9, -3, t.r * 2.6); ctx.stroke();
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 0, t.r * 0.9, t.r * 1.1, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-4, t.r * 1.1); ctx.lineTo(4, t.r * 1.1); ctx.lineTo(0, t.r * 1.35); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.ellipse(-t.r * 0.35, -t.r * 0.4, t.r * 0.2, t.r * 0.35, 0.5, 0, 7); ctx.fill();
      if (t.t === 'gold') { ctx.fillStyle = '#7a4d00'; ctx.font = 'bold 15px Georgia'; ctx.textAlign = 'center'; ctx.fillText('★', 0, 5); }
    } else if (t.t === 'bird') {
      const f = Math.sin(t.ph * 5) * 12;
      ctx.fillStyle = '#4a4f63'; ctx.beginPath(); ctx.ellipse(0, 0, 15, 9, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(-14, -3, 7, 0, 7); ctx.fill();
      ctx.fillStyle = '#f2b134'; ctx.beginPath(); ctx.moveTo(-20, -4); ctx.lineTo(-28, -1); ctx.lineTo(-20, 0); ctx.fill();
      ctx.fillStyle = '#343849'; ctx.beginPath(); ctx.moveTo(-2, -2); ctx.lineTo(6, -22 - f); ctx.lineTo(12, -2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(28, 4); ctx.lineTo(14, 6); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-16, -4, 1.8, 0, 7); ctx.fill();
    } else if (t.t === 'bomb') {
      ctx.strokeStyle = '#8a6a43'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(6, -t.r + 4); ctx.quadraticCurveTo(14, -t.r - 6, 20, -t.r - 4); ctx.stroke();
      ctx.fillStyle = (performance.now() / 120 | 0) % 2 ? '#ffb02e' : '#ff5a1f';
      ctx.beginPath(); ctx.arc(20, -t.r - 4, 4, 0, 7); ctx.fill();
      ctx.fillStyle = '#25262b'; ctx.beginPath(); ctx.arc(0, 0, t.r, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(-7, -7, 5, 0, 7); ctx.fill();
      ctx.fillStyle = '#e8402f'; ctx.font = 'bold 16px Georgia'; ctx.textAlign = 'center'; ctx.fillText('!', 0, 6);
    }
    ctx.restore();
  }
  function drawPreview() {
    if (!drag || drag.pull < 25) return;
    const v = drag.pull * POWER;
    let x = B.x + Math.cos(drag.ang) * 30, y = B.y + Math.sin(drag.ang) * 30;
    let vx = Math.cos(drag.ang) * v, vy = Math.sin(drag.ang) * v;
    for (let i = 0; i < 9; i++) {
      for (let s = 0; s < 4; s++) { vx += wind * 0.015; vy += G * 0.015; x += vx * 0.015; y += vy * 0.015; }
      ctx.fillStyle = 'rgba(255,255,255,' + (0.85 - i * 0.085) + ')';
      ctx.beginPath(); ctx.arc(x, y, 3.2 - i * 0.18, 0, 7); ctx.fill();
    }
  }
  function drawHUD() {
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(40,25,12,.78)';
    ctx.fillRect(0, 0, W, 44);
    ctx.fillStyle = '#f6e9c9'; ctx.font = 'bold 22px Georgia';
    ctx.fillText('Score ' + score, 16, 30);
    ctx.textAlign = 'center';
    ctx.fillStyle = timeLeft <= 10 ? '#ff7b66' : '#f6e9c9';
    ctx.fillText('Time ' + Math.ceil(timeLeft), 330, 30);
    ctx.fillStyle = '#f6e9c9'; ctx.fillText('Level ' + level, 450, 30);
    ctx.fillStyle = mult() > 1 ? '#ffd34d' : '#f6e9c9';
    ctx.fillText('Streak ' + combo + '  x' + mult(), 590, 30);
    ctx.fillStyle = '#f6e9c9'; ctx.font = '16px Georgia';
    const arrow = wind === 0 ? '' : wind > 0 ? ' \u2192' : '\u2190 ';
    ctx.fillText('Wind ' + (wind > 0 ? arrow : '') + Math.abs(wind) + (wind < 0 ? arrow : ''), 740, 29);
    ctx.textAlign = 'right'; ctx.fillText('Best ' + Math.max(best, score), W - 16, 29);
    // power bar
    if (drag) {
      const p = drag.pull / MAXP;
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(40, GROUND + 26, 150, 12);
      ctx.fillStyle = p > 0.8 ? '#e8402f' : p > 0.45 ? '#f2b134' : '#6bbf59';
      ctx.fillRect(40, GROUND + 26, 150 * p, 12);
    }
  }
  function render() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);
    drawSky();
    for (const t of targets) drawTarget(t);
    drawArcher();
    drawPreview();
    for (const a of arrows) {
      ctx.globalAlpha = a.stuck ? Math.max(0, Math.min(1, a.stuck)) : 1;
      drawArrowShape(a.x - Math.cos(a.ang) * 56, a.y - Math.sin(a.ang) * 56, a.ang, 56);
      ctx.globalAlpha = 1;
    }
    for (const p of parts) { ctx.globalAlpha = Math.max(0, p.l / p.m); ctx.fillStyle = p.col; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center'; ctx.font = 'bold 22px Georgia';
    for (const t of texts) { ctx.globalAlpha = Math.min(1, t.l * 1.5); ctx.fillStyle = '#2b1d14'; ctx.fillText(t.s, t.x + 1, t.y + 1); ctx.fillStyle = t.col; ctx.fillText(t.s, t.x, t.y); }
    ctx.globalAlpha = 1;
    if (state === 'play' || state === 'pause') drawHUD();
    if (state === 'pause') {
      ctx.fillStyle = 'rgba(30,20,10,.6)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f6e9c9'; ctx.textAlign = 'center'; ctx.font = 'bold 54px Georgia'; ctx.fillText('Paused', W / 2, H / 2);
      ctx.font = '20px Georgia'; ctx.fillText('Click or press P to continue', W / 2, H / 2 + 40);
    }
    ctx.restore();
  }

  // ---------- main loop ----------
  function loop(now) {
    const dt = Math.min(0.033, (now - last) / 1000 || 0.016); last = now;
    for (const c of clouds) { c.x += c.v * dt; if (c.x > W + 100) c.x = -140; }
    if (state === 'play') update(dt);
    else if (state === 'menu' || state === 'over') {
      // keep the scene alive behind the menu
      spawnTimer -= dt;
      if (!targets) targets = [];
    }
    render();
    requestAnimationFrame(loop);
  }
  reset(); state = 'menu';
  requestAnimationFrame(loop);
})();
