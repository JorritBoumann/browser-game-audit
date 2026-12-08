// A game that works on the author's laptop and nowhere else. Everything here is a mistake the audit should catch:
// a fixed-size stretched canvas, a root-absolute script URL, no viewport tag, keys that scroll the page,
// no touch input, no pause, audio that keeps playing in the background, an alert, and a busy main thread.
(() => {
  const canvas = document.getElementById('game');
  const g = canvas.getContext('2d');
  const player = { x: 200, y: 150 };
  const held = {};
  let audio = null;
  let started = false;
  document.addEventListener('keydown', (e) => {
    held[e.key] = true;
    if (!started) {
      started = true;
      audio = new AudioContext();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain).connect(audio.destination);
      osc.start();
      alert('Welcome to my game!');
    }
  });
  document.addEventListener('keyup', (e) => { held[e.key] = false; });
  canvas.addEventListener('mousedown', () => { started = true; });
  try { localStorage.setItem('visits', String(Number(localStorage.getItem('visits') || 0) + 1)); } catch (e) { throw e; }
  let t = 0;
  setInterval(() => {
    t += 1;
    // Burn the main thread: about 70 ms of pointless work per tick.
    const until = performance.now() + 70;
    while (performance.now() < until) { /* spin */ }
    if (held.ArrowRight) player.x += 4;
    if (held.ArrowLeft) player.x -= 4;
    if (held.ArrowDown) player.y += 4;
    if (held.ArrowUp) player.y -= 4;
    g.fillStyle = '#334';
    g.fillRect(0, 0, 400, 300);
    for (let i = 0; i < 30; i++) { g.fillStyle = i % 2 ? '#6c6' : '#c66'; g.fillRect((i * 37 + t * 2) % 400, (i * 53) % 300, 8, 8); }
    g.fillStyle = '#fff';
    g.fillRect(player.x - 10, player.y - 10, 20, 20);
  }, 50);
})();
