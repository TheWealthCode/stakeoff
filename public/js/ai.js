// Computer opponents for practice games.
import { LINES, rowFor, winLine } from './shared/connect4.js';
import { legalMoves, movesFrom, playMove } from './shared/checkers.js';

// Scores a Connect 4 position for the computer (disc 2).
function rate(board) {
  let score = 0;
  for (const line of LINES) {
    let mine = 0, theirs = 0;
    for (const [r, c] of line) { if (board[r][c] === 2) mine++; else if (board[r][c]) theirs++; }
    if (!theirs) score += [0, 1, 8, 40, 0][mine];
    if (!mine) score -= [0, 1, 9, 60, 0][theirs];
  }
  for (let r = 0; r < 6; r++) if (board[r][3]) score += board[r][3] === 2 ? 4 : -4;
  return score;
}
function search(board, depth, low, high, p) {
  let best = p === 2 ? -1e9 : 1e9, column = -1;
  for (const c of [3, 2, 4, 1, 5, 0, 6]) {
    const r = rowFor(board, c);
    if (r < 0) continue;
    board[r][c] = p;
    const value = winLine(board, p) ? (p === 2 ? 1 : -1) * (1e6 + depth) : depth <= 1 ? rate(board) : search(board, depth - 1, low, high, 3 - p)[0];
    board[r][c] = 0;
    if (p === 2 ? value > best : value < best) { best = value; column = c; }
    if (p === 2) low = Math.max(low, value); else high = Math.min(high, value);
    if (low >= high) break;
  }
  return column < 0 ? [0, -1] : [best, column];
}
export function connect4Move(game, depth) {
  const board = game.board.map(r => r.slice());
  if (depth === 1 && Math.random() < 0.4) {
    const open = [0, 1, 2, 3, 4, 5, 6].filter(c => rowFor(board, c) >= 0);
    return open[Math.floor(Math.random() * open.length)];
  }
  return search(board, depth, -1e9, 1e9, 2)[1];
}

// The computer plays black (side 1) and looks one reply ahead.
export function checkersMove(game) {
  let best = null, top = -Infinity;
  for (const m of legalMoves(game)) {
    const next = playMove(game, m), piece = next.board[m.to];
    let score = Math.random() + (m.cap !== undefined ? 10 : 0) + (next.last.crowned ? 6 : 0) + (piece.k ? 0 : (m.to >> 3) * 0.2);
    if (next.winner === 1) score += 1000;
    next.board.forEach((p, i) => {
      if (p?.p !== 0) return;
      for (const reply of movesFrom(next.board, i)) if (reply.cap !== undefined) score -= next.board[reply.cap]?.k ? 9 : 5;
    });
    if (score > top) { top = score; best = m; }
  }
  return best;
}
