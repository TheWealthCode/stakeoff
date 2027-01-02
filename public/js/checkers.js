// Checkers board: canvas with sliding, jumping and crowning. Rules live in shared/checkers.js.
import { legalMoves } from './shared/checkers.js';
import { h } from './ui.js';
import { tone, soundOn, toggleSound } from './sound.js';
import { calm, burst, drawBits } from './fx.js';

const LOOK = [['#ffffff', '#b8b8b8', '#777777'], ['#33353a', '#050506', '#d0d0d0']];

export function checkersBoard(container, onMove) {
  const canvas = h('canvas', { class: 'draughts', width: 800, height: 800, tabindex: 0,
    'aria-label': 'Checkers board. Use the arrow keys to move the cursor and Enter to select.' });
  let flipped = false, chosenFlip = false;
  const flip = h('button', { type: 'button', class: 'btn alt', onclick: () => { flipped = !flipped; chosenFlip = true; } }, 'Flip board');
  const sound = h('button', { type: 'button', class: 'btn alt', onclick: () => { toggleSound(); sound.textContent = soundOn() ? 'Sound on' : 'Sound off'; } },
    soundOn() ? 'Sound on' : 'Sound off');
  container.replaceChildren(canvas, h('div', { class: 'board-tools' }, flip, sound));
  const ctx = canvas.getContext('2d');

  let game = null, interactive = false, selected = null, move = null, cursor = null, seen = false;
  const bits = [], crowns = new Map();
  const ready = () => interactive && game && !game.over;
  // Board square <-> screen centre, respecting the viewer's side.
  const centre = i => { const s = flipped ? 63 - i : i; return [(s % 8) * 100 + 50, (s >> 3) * 100 + 50]; };

  function disc(x, y, piece, scale = 1, lift = 0, born, now) {
    const look = LOOK[piece.p];
    ctx.fillStyle = '#0006'; ctx.beginPath(); ctx.arc(x + 4, y + 8, 38 * scale, 0, 7); ctx.fill();
    y -= lift;
    for (const [radius, down, colour] of [[39, 5, look[1]], [39, 0, look[0]], [29, 0, look[1]], [25, 0, look[0]]]) {
      ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y + down, radius * scale, 0, 7); ctx.fill();
    }
    ctx.fillStyle = look[2];
    if (piece.k) {
      const k = scale * (born ? Math.min(1, (now - born) / 350) : 1);
      ctx.beginPath();
      [[-18, 12], [-21, -13], [-9, -1], [0, -17], [9, -1], [21, -13], [18, 12]].forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](x + a * k, y + b * k));
      ctx.fill();
    } else {
      ctx.font = 'bold 30px Georgia,serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('S', x, y + 1);
    }
  }

  let started = false;
  function arrive(now) {
    const [x, y] = centre(move.to);
    if (move.captured) burst(bits, ...centre(move.cap), move.captured.p === 0 ? '#ffffff' : '#111111', 18);
    if (move.crowned) { crowns.set(move.to, now); burst(bits, x, y, '#ffe27a', 30); tone(880, 0.25); }
    if (game.over && game.winner !== null) for (let i = 0; i < 8; i++) burst(bits, 80 + Math.random() * 640, 100 + Math.random() * 500, ['#e8b63a', '#f3eedf', '#e5604d'][i % 3], 20);
    tone(move.captured ? 200 : 300, 0.08);
    move = null;
  }

  function frame(now) {
    if (started && !canvas.isConnected) return;
    started = true;
    requestAnimationFrame(frame);
    if (!game) return;
    if (move && now - move.start >= move.length) arrive(now);
    const moves = ready() && !move ? legalMoves(game) : [], pulse = calm() ? 0 : Math.sin(now / 220);
    for (let i = 0; i < 64; i++) {
      const [x, y] = centre(i);
      ctx.fillStyle = ((i >> 3) + i) % 2 ? '#1f6258' : '#d9e4d6';
      ctx.fillRect(x - 50, y - 50, 100, 100);
      if (game.last && (game.last.from === i || game.last.to === i)) { ctx.fillStyle = '#e8b63a44'; ctx.fillRect(x - 50, y - 50, 100, 100); }
    }
    ctx.lineWidth = 6;
    for (const m of moves) {
      if (selected === null) {
        ctx.strokeStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(...centre(m.from), 45 + pulse * 2, 0, 7); ctx.stroke();
      } else if (m.from === selected) {
        ctx.fillStyle = m.cap !== undefined ? '#e5604d' : '#ffe27a'; ctx.beginPath(); ctx.arc(...centre(m.to), 15 + pulse * 4, 0, 7); ctx.fill();
      }
    }
    game.board.forEach((piece, i) => {
      if (!piece || (move && move.to === i)) return;
      const on = selected === i;
      disc(...centre(i), piece, on ? 1.08 : 1, on ? 8 + pulse * 3 : 0, crowns.get(i), now);
    });
    if (move) {
      // The captured piece stays until the jumping one lands.
      if (move.captured) disc(...centre(move.cap), move.captured);
      const p = Math.min(1, (now - move.start) / move.length), e = p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2;
      const lift = Math.sin(p * Math.PI) * (move.captured ? 70 : 10);
      const [ax, ay] = centre(move.from), [bx, by] = centre(move.to);
      const piece = { ...game.board[move.to], k: game.board[move.to].k && !move.crowned };
      disc(ax + (bx - ax) * e, ay + (by - ay) * e, piece, 1 + lift / 400, lift);
    }
    if (document.activeElement === canvas && cursor !== null) {
      const [x, y] = centre(cursor);
      ctx.strokeStyle = '#ff5c6c'; ctx.lineWidth = 5; ctx.strokeRect(x - 47, y - 47, 94, 94);
    }
    drawBits(ctx, bits);
  }

  function pick(i) {
    if (!ready()) return;
    if (move) arrive(performance.now());
    const moves = legalMoves(game);
    const chosen = moves.find(m => m.from === selected && m.to === i);
    if (chosen) { interactive = false; selected = null; return onMove({ from: chosen.from, to: chosen.to }); }
    if (game.chain === null) selected = moves.some(m => m.from === i) ? i : null;
  }
  canvas.addEventListener('click', e => {
    const r = canvas.getBoundingClientRect();
    const c = Math.floor((e.clientX - r.left) / r.width * 8), row = Math.floor((e.clientY - r.top) / r.height * 8);
    if (c < 0 || c > 7 || row < 0 || row > 7) return;
    pick(flipped ? 63 - (row * 8 + c) : row * 8 + c);
  });
  canvas.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
    if (step) {
      const screen = cursor === null ? 40 : (flipped ? 63 - cursor : cursor) + step;
      const s = Math.max(0, Math.min(63, screen));
      cursor = flipped ? 63 - s : s;
    } else if ((e.key === 'Enter' || e.key === ' ') && cursor !== null) pick(cursor);
    else return;
    e.preventDefault();
  });
  requestAnimationFrame(frame);

  return {
    render(next, options) {
      if (!chosenFlip) flipped = options.side === 1;
      if (seen && next.count === game.count + 1 && next.last) {
        move = { ...next.last, start: performance.now(), length: calm() ? 1 : next.last.cap !== undefined ? 430 : 260 };
        crowns.delete(next.last.from);
      } else if (!seen || next.count !== game.count) { move = null; crowns.clear(); bits.length = 0; }
      if (!seen || next.count !== game.count) selected = null;
      seen = true; game = next; interactive = !!options.interactive;
      if (game.chain !== null && interactive) selected = game.chain;
    },
  };
}
