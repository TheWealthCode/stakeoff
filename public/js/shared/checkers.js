// Checkers rules, shared by the browser and the server.
// Squares are 0..63, row by row from black's end. Side 0 is white (moves up), side 1 is black.
// A double jump is sent as one move per hop; the turn stays until no further jump exists.
export const QUIET_LIMIT = 80; // half-turns with no capture and no advance of a plain piece

export function newGame() {
  const board = Array.from({ length: 64 }, (_, i) => {
    const r = i >> 3, c = i % 8;
    return (r + c) % 2 && (r < 3 || r > 4) ? { p: r < 3 ? 1 : 0, k: false } : null;
  });
  return { board, turn: 0, chain: null, quiet: 0, count: 0, last: null, over: false, winner: null, reason: '' };
}

export function movesFrom(board, from) {
  const q = board[from], out = [];
  if (!q) return out;
  const r = from >> 3, c = from % 8;
  for (const dr of q.k ? [1, -1] : [q.p === 0 ? -1 : 1]) {
    for (const dc of [1, -1]) {
      const a = r + dr, b = c + dc;
      if (a < 0 || a > 7 || b < 0 || b > 7) continue;
      const near = a * 8 + b;
      if (!board[near]) out.push({ from, to: near });
      else if (board[near].p !== q.p) {
        const e = a + dr, f = b + dc;
        if (e >= 0 && e < 8 && f >= 0 && f < 8 && !board[e * 8 + f]) out.push({ from, to: e * 8 + f, cap: near });
      }
    }
  }
  return out;
}

// Capturing is compulsory.
export function legalMoves(game) {
  if (game.over) return [];
  if (game.chain !== null) return movesFrom(game.board, game.chain).filter(m => m.cap !== undefined);
  const all = game.board.flatMap((q, i) => (q && q.p === game.turn ? movesFrom(game.board, i) : []));
  const jumps = all.filter(m => m.cap !== undefined);
  return jumps.length ? jumps : all;
}

export function playMove(game, move) {
  const found = legalMoves(game).find(m => m.from === move?.from && m.to === move?.to);
  if (!found) return null;
  const board = game.board.slice(), piece = { ...board[found.from] };
  board[found.from] = null;
  board[found.to] = piece;
  const captured = found.cap !== undefined ? board[found.cap] : null;
  if (captured) board[found.cap] = null;
  const crowned = !piece.k && (found.to >> 3) === (piece.p === 0 ? 0 : 7);
  const quiet = captured || !piece.k ? 0 : game.quiet + 1;
  if (crowned) piece.k = true;
  const next = { board, turn: game.turn, chain: null, quiet, count: game.count + 1, over: false, winner: null, reason: '',
    last: { ...found, captured, crowned } };
  // Crowning ends the turn.
  if (captured && !crowned && movesFrom(board, found.to).some(m => m.cap !== undefined)) next.chain = found.to;
  else {
    next.turn = 1 - game.turn;
    if (!legalMoves(next).length) Object.assign(next, { over: true, winner: game.turn, reason: 'no moves left' });
    else if (quiet >= QUIET_LIMIT) Object.assign(next, { over: true, reason: '40 moves each with no progress' });
  }
  return next;
}
export const replay = moves => moves.reduce((g, m) => playMove(g, m) || g, newGame());
