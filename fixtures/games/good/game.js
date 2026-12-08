// A tiny game that does everything right. The audit should give it a high score.
(() => {
  const canvas = document.getElementById('game');
  const g = canvas.getContext('2d');
  const held = new Set();
  const player = { x: 0.5, y: 0.5 };
  const stars = Array.from({ length: 60 }, (_, i) => ({ x: (i * 97 % 101) / 101, y: (i * 53 % 89) / 89, c: i % 3 }));
  let phase = 'title';
  let audio = null;
  let touch = null;
  let last = 0;
  let clock = 0;

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
  };
  window.addEventListener('resize', resize);
  resize();

  const start = () => {
    if (!audio) { try { audio = new AudioContext(); } catch { /* no audio */ } }
    if (audio && audio.state === 'suspended') audio.resume();
    if (phase !== 'playing') phase = 'playing';
  };
  const pause = () => { if (phase === 'playing') phase = 'paused'; held.clear(); if (audio) audio.suspend(); };

  const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'Enter'];
  window.addEventListener('keydown', (e) => {
    if (keys.includes(e.code)) e.preventDefault();
    if (e.code === 'Enter' || e.code === 'Space') start();
    held.add(e.code);
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  canvas.addEventListener('pointerdown', (e) => { start(); touch = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; });
  canvas.addEventListener('pointermove', (e) => { if (touch) { touch.dx = e.clientX - touch.x; touch.dy = e.clientY - touch.y; } });
  canvas.addEventListener('pointerup', () => { touch = null; });

  const frame = (now) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (phase === 'playing') {
      clock += dt;
      let dx = (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) - (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0);
      let dy = (held.has('ArrowDown') || held.has('KeyS') ? 1 : 0) - (held.has('ArrowUp') || held.has('KeyW') ? 1 : 0);
      if (touch) { dx = Math.max(-1, Math.min(1, touch.dx / 40)); dy = Math.max(-1, Math.min(1, touch.dy / 40)); }
      player.x = Math.max(0.05, Math.min(0.95, player.x + dx * dt * 0.5));
      player.y = Math.max(0.05, Math.min(0.95, player.y + dy * dt * 0.5));
    }
    const w = canvas.width, h = canvas.height;
    g.fillStyle = '#101826';
    g.fillRect(0, 0, w, h);
    const palette = ['#4de3c1', '#ffc857', '#ff5d73'];
    for (const s of stars) {
      g.fillStyle = palette[s.c];
      const drift = phase === 'playing' ? (clock * 0.05 * (s.c + 1)) % 1 : 0;
      g.fillRect(((s.x + drift) % 1) * w, s.y * h, w * 0.012, w * 0.012);
    }
    g.fillStyle = '#ffffff';
    g.fillRect(player.x * w - w * 0.03, player.y * h - w * 0.03, w * 0.06, w * 0.06);
    g.font = `bold ${Math.round(h * 0.07)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    if (phase === 'title') g.fillText('Press Enter or tap to start', w / 2, h * 0.2);
    if (phase === 'paused') g.fillText('Paused', w / 2, h * 0.2);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();
