import { legalMoves, squareName, gameStatus, inCheck } from './shared/chess.js';
import { h } from './ui.js';
import { tone } from './sound.js';

// U+FE0E keeps phones from drawing the pieces as emoji.
const GLYPH = { k: '♚\uFE0E', q: '♛\uFE0E', r: '♜\uFE0E', b: '♝\uFE0E', n: '♞\uFE0E', p: '♟\uFE0E' };
const NAMES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const isWhite = p => p === p.toUpperCase();

// render(game, {interactive, side, lastMove}) draws the board; onMove receives {from,to,promotion}.
export function chessBoard(container, onMove) {
  const grid = h('div', { class: 'board', role: 'group', 'aria-label': 'Chess board' });
  const promo = h('div', { class: 'row promo', hidden: true });
  const taken = h('div', { class: 'taken' });
  const flipButton = h('button', { type: 'button', class: 'btn alt', onclick: () => { flipped = !flipped; draw(); } }, 'Flip board');
  const files = () => h('div', { class: 'files', 'aria-hidden': 'true' });
  const top = files(), bottom = files(), ranks = h('div', { class: 'ranks', 'aria-hidden': 'true' });
  container.replaceChildren(h('div', { class: 'board-frame' }, top, ranks, grid, bottom), promo,
    h('div', { class: 'board-tools' }, taken, flipButton));
  let game, options = {}, selected = null, flipped = false;

  function draw() {
    const flip = flipped !== (options.side === 1);
    const focused = document.activeElement?.dataset?.square;
    const moves = options.interactive && !gameStatus(game).over ? legalMoves(game.pos) : [];
    const targets = moves.filter(m => m.from === selected);
    const last = options.lastMove;
    const checked = inCheck(game.pos) ? game.pos.board.indexOf(game.pos.turn === 'w' ? 'K' : 'k') : -1;
    const letters = [...'abcdefgh'], numbers = [...'87654321'];
    if (flip) { letters.reverse(); numbers.reverse(); }
    for (const row of [top, bottom]) row.replaceChildren(...letters.map(l => h('span', {}, l)));
    ranks.replaceChildren(...numbers.map(n => h('span', {}, n)));
    grid.replaceChildren();
    for (let n = 0; n < 64; n++) {
      const i = flip ? 63 - n : n;
      const piece = game.pos.board[i], name = squareName(i);
      const colour = piece && (isWhite(piece) ? 'w' : 'b');
      const classes = ['square', (Math.floor(i / 8) + i % 8) % 2 ? 'dark' : 'light'];
      if (i === selected) classes.push('selected');
      if (last && (name === last.from || name === last.to)) classes.push('last-move');
      if (i === checked) classes.push('check');
      if (targets.some(m => m.to === i)) classes.push('possible', piece ? 'capture' : 'quiet');
      grid.append(h('button', {
        type: 'button', class: classes.join(' '), 'data-square': name,
        'aria-label': `${name}, ${piece ? `${colour === 'w' ? 'white' : 'black'} ${NAMES[piece.toLowerCase()]}` : 'empty'}`,
        onclick: () => click(i, moves),
      }, piece ? h('span', { class: `piece ${colour}${last?.to === name && options.fresh ? ' land' : ''}` }, GLYPH[piece.toLowerCase()]) : ''));
    }
    options.fresh = false;
    taken.replaceChildren(...[true, false].map(white => h('div', {}, h('small', {}, white ? 'White taken ' : 'Black taken '),
      ...game.captured.filter(p => isWhite(p) === white).map(p => h('span', { class: `piece ${white ? 'w' : 'b'}` }, GLYPH[p.toLowerCase()])))));
    if (focused) grid.querySelector(`[data-square="${focused}"]`)?.focus();
  }

  function click(i, moves) {
    promo.hidden = true;
    const choices = moves.filter(m => m.from === selected && m.to === i);
    if (choices.length) {
      const move = { from: squareName(selected), to: squareName(i) };
      selected = null;
      if (choices[0].promotion) {
        promo.hidden = false;
        promo.replaceChildren('Promote to: ', ...['q', 'r', 'b', 'n'].map(p => h('button', {
          type: 'button', class: 'btn alt', onclick: () => { promo.hidden = true; onMove({ ...move, promotion: p }); },
        }, NAMES[p])));
      } else onMove(move);
    } else selected = moves.some(m => m.from === i) ? i : null;
    draw();
  }

  return {
    render(nextGame, nextOptions) {
      const changed = nextGame.san.join() !== game?.san.join();
      const moved = game && nextGame.san.length === game.san.length + 1;
      if (changed) { selected = null; promo.hidden = true; }
      if (moved) tone(nextGame.captured.length > game.captured.length ? 180 : 320, 0.12, 0.05);
      game = nextGame; options = { ...nextOptions, fresh: moved }; draw();
    },
  };
}

export function moveList(game) {
  const items = [];
  for (let i = 0; i < game.san.length; i += 2) items.push(h('li', {}, `${game.san[i]} ${game.san[i + 1] || ''}`));
  return items.length ? h('ol', { class: 'history' }, items) : h('p', { class: 'muted' }, 'Moves will appear here.');
}
