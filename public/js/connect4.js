// Connect 4 board: canvas with falling discs. Rules live in shared/connect4.js.
import { rowFor } from './shared/connect4.js';
import { h } from './ui.js';
import { tone, soundOn, toggleSound } from './sound.js';
import { calm, burst, drawBits } from './fx.js';

const COLOURS = [null, ['#ff5c6c', '#b92f46'], ['#ffc83d', '#b9820c']];

export function connect4Board(container, onMove) {
  const canvas = h('canvas', { class: 'c4', width: 700, height: 700, tabindex: 0,
    'aria-label': 'Connect 4 board. Left and right arrows choose a column, Enter drops a disc, or press 1 to 7.' });
  const sound = h('button', { type: 'button', class: 'btn alt', onclick: () => { toggleSound(); sound.textContent = soundOn() ? 'Sound on' : 'Sound off'; } },
    soundOn() ? 'Sound on' : 'Sound off');
  container.replaceChildren(canvas, h('div', { class: 'board-tools' }, h('span'), sound));
  const ctx = canvas.getContext('2d');
  const face = new Path2D();
  face.rect(0, 100, 700, 600);
  for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) { face.moveTo(c * 100 + 92, r * 100 + 150); face.arc(c * 100 + 50, r * 100 + 150, 42, 0, 7); }

  let game = null, interactive = false, hover = 3, falling = null, seen = false;
  const bits = [];
  const ready = () => interactive && game && !game.over;

  function disc(x, y, p, scale = 1) {
    const circle = (r, fill) => { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fillStyle = fill; ctx.fill(); };
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    circle(43, COLOURS[p][1]); circle(39, COLOURS[p][0]);
    ctx.strokeStyle = '#fff9'; ctx.lineWidth = 8; ctx.setLineDash([10, 21.6]);
    ctx.beginPath(); ctx.arc(0, 0, 33, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    circle(23, COLOURS[p][1]); circle(20, COLOURS[p][0]);
    ctx.fillStyle = '#fff'; ctx.font = '700 26px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('S', 0, 2);
    ctx.restore();
  }

  function landed() {
    falling = null;
    if (game.line) {
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.3), i * 120));
      for (const [r, c] of game.line) burst(bits, c * 100 + 50, r * 100 + 150, COLOURS[game.board[r][c]][0], 30);
    }
  }

  let started = false;
  function frame(time) {
    // Stops itself once the board has left the page.
    if (started && !canvas.isConnected) return;
    started = true;
    requestAnimationFrame(frame);
    if (!game) return;
    ctx.clearRect(0, 0, 700, 700);
    if (ready() && !falling) {
      ctx.fillStyle = '#46e0b022'; ctx.fillRect(hover * 100 + 4, 100, 92, 600);
      disc(hover * 100 + 50, 50 + (calm() ? 0 : Math.sin(time / 220) * 5), game.turn + 1);
    }
    if (falling) {
      const end = falling.r * 100 + 150;
      falling.v += 2.2; falling.y += falling.v;
      if (falling.y >= end) {
        falling.y = end; tone(180 - falling.bounce * 25, 0.1);
        if (calm() || ++falling.bounce > 2) landed(); else falling.v *= -0.3;
      }
    }
    if (falling) disc(falling.c * 100 + 50, falling.y, falling.p);
    game.board.forEach((row, r) => row.forEach((p, c) => {
      if (p && !(falling && falling.r === r && falling.c === c)) disc(c * 100 + 50, r * 100 + 150, p);
    }));
    const shade = ctx.createLinearGradient(0, 100, 0, 700);
    shade.addColorStop(0, '#1c8f86'); shade.addColorStop(1, '#0c5159');
    ctx.fillStyle = shade; ctx.fill(face, 'evenodd');
    ctx.strokeStyle = '#46e0b0'; ctx.lineWidth = 4;
    for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) { ctx.beginPath(); ctx.arc(c * 100 + 50, r * 100 + 150, 43, 0, 7); ctx.stroke(); }
    if (game.last && !game.line && !falling) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(game.last[1] * 100 + 85, game.last[0] * 100 + 115, 6, 0, 7); ctx.fill();
    }
    if (game.line && !falling) {
      game.line.forEach(([r, c], i) => disc(c * 100 + 50, r * 100 + 150, game.board[r][c], calm() ? 1 : 1 + Math.sin(time / 160 - i) * 0.08));
      const [a, b] = [game.line[0], game.line[3]];
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a[1] * 100 + 50, a[0] * 100 + 150); ctx.lineTo(b[1] * 100 + 50, b[0] * 100 + 150); ctx.stroke();
    }
    drawBits(ctx, bits);
  }

  function drop(c) {
    if (!ready() || rowFor(game.board, c) < 0) return;
    if (falling) landed();
    interactive = false;
    onMove(c);
  }
  const columnAt = e => {
    const r = canvas.getBoundingClientRect();
    return Math.max(0, Math.min(6, Math.floor((e.clientX - r.left) / r.width * 7)));
  };
  canvas.addEventListener('pointermove', e => { hover = columnAt(e); });
  canvas.addEventListener('pointerdown', e => { hover = columnAt(e); });
  canvas.addEventListener('click', e => drop(hover = columnAt(e)));
  canvas.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') hover = Math.max(0, hover - 1);
    else if (e.key === 'ArrowRight') hover = Math.min(6, hover + 1);
    else if (e.key >= '1' && e.key <= '7') drop(hover = Number(e.key) - 1);
    else if (e.key === 'Enter' || e.key === ' ') drop(hover);
    else return;
    e.preventDefault();
  });
  requestAnimationFrame(frame);

  return {
    render(next, options) {
      // Animate only when exactly one new disc has arrived.
      if (seen && next.count === game.count + 1 && next.last) {
        const [r, c] = next.last;
        falling = { r, c, p: next.board[r][c], y: 50, v: 0, bounce: 0 };
        tone(520, 0.12);
      } else if (!seen || next.count !== game.count) { falling = null; bits.length = 0; }
      seen = true; game = next; interactive = !!options.interactive;
    },
  };
}
