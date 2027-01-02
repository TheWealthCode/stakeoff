// Connect 4 rules, shared by the browser and the server. Discs are 1 (side 0) and 2 (side 1).
const LINES = [];
for (let r = 0; r < 6; r++)
  for (let c = 0; c < 7; c++)
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const cells = [0, 1, 2, 3].map(i => [r + dr * i, c + dc * i]);
      if (cells.every(([a, b]) => a < 6 && b >= 0 && b < 7)) LINES.push(cells);
    }
export { LINES };

export const rowFor = (board, c) => { for (let r = 5; r >= 0; r--) if (!board[r][c]) return r; return -1; };
export const winLine = (board, p) => LINES.find(l => l.every(([r, c]) => board[r][c] === p));

export const newGame = () => ({ board: Array.from({ length: 6 }, () => Array(7).fill(0)), turn: 0,
  count: 0, last: null, line: null, over: false, winner: null, reason: '' });

// Returns the new position, or null when the column cannot be played.
export function playMove(game, column) {
  if (game.over || !Number.isInteger(column) || column < 0 || column > 6) return null;
  const row = rowFor(game.board, column);
  if (row < 0) return null;
  const board = game.board.map(r => r.slice()), p = game.turn + 1;
  board[row][column] = p;
  const line = winLine(board, p) || null, full = board[0].every(Boolean);
  return { board, turn: 1 - game.turn, count: game.count + 1, last: [row, column], line,
    over: !!line || full, winner: line ? game.turn : null, reason: line ? 'four in a row' : full ? 'board full' : '' };
}
export const replay = moves => moves.reduce((g, m) => playMove(g, m) || g, newGame());
