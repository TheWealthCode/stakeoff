import { $, h, api, layout, toast, attempt, onSubmit, setCoins } from './ui.js';
import { chessBoard, moveList } from './board.js';
import { poolTable, playerCards, fillNames } from './table.js';
import { copyInvite } from './share.js';
import { replay, newGame, playMove, gameStatus } from './shared/chess.js';
import { newFrame } from './shared/pool.js';
import * as c4 from './shared/connect4.js';
import * as ck from './shared/checkers.js';
import { connect4Board } from './connect4.js';
import { checkersBoard } from './checkers.js';
import { connect4Move, checkersMove } from './ai.js';
import { matchChat } from './chat.js';

const app = $('#app');
const params = new URLSearchParams(location.search);
const me = await layout();
const GAME = { chess: 'Chess', pool: '8-ball', connect4: 'Connect 4', checkers: 'Checkers', snooker: 'Snooker (retired)' };
const PLAYABLE = ['chess', 'pool', 'connect4', 'checkers'];
const SIDES = { chess: ['white', 'black'], checkers: ['white', 'black'], connect4: ['red', 'gold'] };
const BOARDS = { connect4: { engine: c4, make: connect4Board }, checkers: { engine: ck, make: checkersBoard } };
// Each game keeps its own look.
const setTheme = game => { for (const g of PLAYABLE) document.body.classList.toggle(`theme-${g}`, g === game); };

if (params.has('practice')) practice(params.get('practice'));
else if (params.has('match') && me.user) matchPage(encodeURIComponent(params.get('match')));
else lobby();

// ---------- Lobby ----------
async function lobby() {
  const practiceLinks = h('div', { class: 'row' },
    PLAYABLE.map(g => h('a', { class: 'btn alt', href: `?practice=${g}` }, `Practise ${GAME[g]}`)));
  const intro = h('section', {}, h('h1', {}, 'Play'),
    h('p', { class: 'muted' }, 'Practice needs no account and no coins. Play a friend on this device, or the computer at Connect 4 and checkers.'), practiceLinks);
  if (!me.user) {
    app.replaceChildren(intro, h('section', { class: 'card' }, h('h2', {}, 'Challenge real players'),
      h('a', { class: 'btn', href: `/account.html${params.has('match') ? `?match=${encodeURIComponent(params.get('match'))}` : ''}` },
        'Sign in or create an account')));
    return;
  }
  const settings = await attempt(() => api('settings')) || {};
  const form = h('form', { class: 'card' }, h('h3', {}, 'New challenge'),
    h('label', {}, 'Game', h('select', { name: 'game' }, PLAYABLE.map(g =>
      h('option', { value: g, selected: g === params.get('game') }, GAME[g])))),
    h('label', {}, `Stake in coins (0 for a friendly, otherwise ${settings.minStake}–${settings.maxStake})`,
      h('input', { name: 'stake', type: 'number', min: 0, max: settings.maxStake, step: 1, value: 0, required: true })),
    h('p', { class: 'muted' }, `${settings.turnMinutes} minutes per turn.${settings.feePercent ? ` ${settings.feePercent}% fee on winnings.` : ''}`),
    h('button', { class: 'btn' }, 'Create challenge'));
  onSubmit(form, async f => {
    const m = await api('matches', { game: f.game, stake: Number(f.stake) });
    location.search = `?match=${m.id}`;
  });
  const open = h('div'), mine = h('div');
  app.replaceChildren(intro, h('section', { class: 'grid' }, form, h('div', { class: 'card' }, h('h3', {}, 'Your matches'), mine)),
    h('section', { class: 'card' }, h('h3', {}, 'Open challenges'), open));

  const table = (rows, empty) => rows.length
    ? h('div', { class: 'tablewrap' }, h('table', {}, h('tbody', {}, rows))) : h('p', { class: 'muted' }, empty);
  const refresh = async () => {
    if (!document.hidden) await attempt(async () => {
      const [o, m] = await Promise.all([api('matches/open'), api('matches/mine')]);
      setCoins(m.balance);
      open.replaceChildren(table(o.matches.filter(x => x.players[0] !== me.user.name).map(x => h('tr', {},
        h('td', {}, GAME[x.game]), h('td', {}, x.players[0]), h('td', {}, x.stake ? `${x.stake} coins` : 'friendly'),
        h('td', {}, h('button', { class: 'btn', onclick: () => attempt(async () => {
          await api(`matches/${x.id}/join`, {});
          location.search = `?match=${x.id}`;
        }) }, 'Join')))), 'No open challenges yet. Create one.'));
      mine.replaceChildren(table(m.matches.filter(x => x.status !== 'cancelled').map(x => h('tr', {},
        h('td', {}, GAME[x.game]), h('td', {}, x.players.join(' v ')), h('td', {}, x.status),
        h('td', {}, h('div', { class: 'row' }, h('a', { href: `?match=${x.id}` }, 'View'),
          x.status === 'open' ? h('button', { class: 'btn small', type: 'button', onclick: () => copyInvite(x.id) }, 'Copy link') : '')))),
      'No matches yet.'));
    });
    setTimeout(refresh, 8000);
  };
  refresh();
}

// ---------- Practice (same device) ----------
function practice(wanted) {
  const kind = PLAYABLE.includes(wanted) ? wanted : 'chess';
  const isPool = kind === 'pool';
  setTheme(kind);
  const stage = h('div'), side = h('aside', { class: 'card' });
  app.replaceChildren(h('p', {}, h('a', { href: '/play.html' }, '← Back')),
    h('h2', {}, `Practice ${GAME[kind]}`), h('div', { class: isPool ? 'pool-layout' : 'game-layout' }, stage, side));
  if (isPool) return practicePool(stage, side);
  if (BOARDS[kind]) return practiceBoard(kind, stage, side);
  const moves = [];
  let game = newGame();
  const board = chessBoard(stage, move => {
    const next = playMove(game, move);
    if (next) { moves.push(move); game = next; draw(); }
  });
  const draw = () => {
    board.render(game, { interactive: true, lastMove: moves.at(-1) });
    side.replaceChildren(h('p', { 'aria-live': 'polite' }, chessStatus(game, ['White', 'Black'])), moveList(game),
      h('div', { class: 'row' },
        h('button', { class: 'btn alt', onclick: () => { moves.pop(); game = replay(moves); draw(); } }, 'Undo'),
        h('button', { class: 'btn alt', onclick: () => { moves.length = 0; game = newGame(); draw(); } }, 'New game')));
  };
  draw();
}

// Connect 4 and checkers: against the computer or a friend on this device.
function practiceBoard(kind, stage, side) {
  const { engine, make } = BOARDS[kind], isC4 = kind === 'connect4';
  const modes = isC4 ? [['1', 'Easy computer'], ['4', 'Medium computer'], ['7', 'Hard computer'], ['0', 'Two players']]
    : [['1', 'Play the computer'], ['0', 'Two players']];
  const mode = h('select', { 'aria-label': 'Opponent' }, modes.map(([v, t]) => h('option', { value: v, selected: v === (isC4 ? '4' : '1') }, t)));
  const status = h('p', { 'aria-live': 'polite' }), scores = h('p', { class: 'muted' });
  let game, round = 0, score = [0, 0];
  const versus = () => Number(mode.value) > 0;
  const names = () => (versus() ? ['You', 'Computer'] : SIDES[kind].map(s => s[0].toUpperCase() + s.slice(1)));
  const board = make(stage, move => { if (!(versus() && game.turn === 1)) apply(move); });

  function draw() {
    board.render(game, { interactive: !game.over && !(versus() && game.turn === 1), side: versus() ? 0 : undefined });
    const [a, b] = names();
    scores.textContent = `${a} ${score[0]} · ${b} ${score[1]}`;
    status.textContent = game.over
      ? (game.winner === null ? `Draw: ${game.reason}.` : `${names()[game.winner]}${versus() && !game.winner ? ' win' : ' wins'}!`)
      : game.chain !== undefined && game.chain !== null ? 'Keep jumping!'
        : versus() ? (game.turn === 0 ? 'Your turn' : 'Computer is thinking…') : `${names()[game.turn]} to play`;
  }
  function apply(move) {
    const next = engine.playMove(game, move);
    if (!next) return;
    game = next;
    if (game.over && game.winner !== null) score[game.winner]++;
    draw();
    think();
  }
  function think() {
    if (!versus() || game.turn !== 1 || game.over) return;
    const current = round;
    setTimeout(() => {
      if (current === round && stage.isConnected) apply(isC4 ? connect4Move(game, Number(mode.value)) : checkersMove(game));
    }, 650);
  }
  function restart() { round++; game = engine.newGame(); draw(); }
  mode.addEventListener('change', () => { score = [0, 0]; restart(); });
  side.replaceChildren(h('label', {}, 'Opponent', mode), status, scores,
    h('button', { type: 'button', class: 'btn alt', onclick: restart }, 'New game'));
  restart();
}

async function practicePool(stage, side) {
  const names = ['Player 1', 'Player 2'];
  let frame = newFrame(), shooting = false;
  const table = await attempt(() => poolTable(stage, async shot => {
    shooting = true;
    table.render(frame, false);
    frame = await table.animate(frame, shot);
    shooting = false;
    draw();
  }));
  if (!table) return;
  const draw = () => {
    table.render(frame, true);
    side.replaceChildren(playerCards(frame, names), h('p', { 'aria-live': 'polite' }, fillNames(frame.note, names)),
      h('button', { class: 'btn alt', onclick: () => {
        if (shooting) return toast('Wait for the balls to stop');
        frame = newFrame(); draw();
      } }, 'New rack'));
  };
  draw();
}

function chessStatus(game, names) {
  const s = gameStatus(game), turn = game.pos.turn === 'w' ? 0 : 1;
  if (s.over) return s.winner ? `${s.reason}: ${names[s.winner === 'w' ? 0 : 1]} wins!` : `Draw: ${s.reason}.`;
  return `${names[turn]} to move${s.check ? ' — CHECK!' : ''}`;
}

// ---------- Online match ----------
function matchPage(matchId) {
  const stage = h('div'), side = h('aside', { class: 'card' }), title = h('h2'), layoutBox = h('div', {}, stage, side);
  const chatBox = h('div', { class: 'chat-box' });
  let chat = null;
  app.replaceChildren(h('p', {}, h('a', { href: '/play.html' }, '← Lobby')), title, layoutBox, chatBox);
  let m = null, component = null, busy = false, sending = false, clock = null, offset = 0;

  // One action at a time, so a double click cannot send a second move.
  const act = (action, body = {}) => attempt(async () => {
    if (sending) return;
    sending = busy = true;
    try { await show(await api(`matches/${matchId}/${action}`, body)); return true; }
    finally { sending = busy = false; }
  });

  // Updates are drawn strictly one after another, so a new one never interrupts a stroke still rolling.
  let queue = Promise.resolve();
  const show = next => queue = queue.catch(() => {}).then(() => next.version < m?.version ? null : draw(next));

  async function draw(next) {
    const before = m;
    m = next;
    offset = m.now - Date.now();
    title.textContent = `${GAME[m.game]} · ${m.stake ? `${m.stake} coins each` : 'friendly'}`;
    setTheme(m.game);
    layoutBox.className = m.game === 'pool' ? 'pool-layout' : 'game-layout';
    const names = m.players.map(p => p.name), active = m.status === 'active';
    let status = '', extra = null;
    if (m.status === 'open') {
      status = m.mine ? 'Waiting for an opponent. Send them your invite link.' : 'Open challenge.';
      stage.replaceChildren();
      component = null;
    } else if (m.status === 'cancelled') status = 'This challenge was cancelled.';
    else if (m.game === 'snooker') status = 'Snooker has been replaced by 8-ball.';
    else if (m.game === 'chess') {
      component ||= chessBoard(stage, move => act('move', { ...move, version: m.version }));
      const game = replay(m.moves);
      component.render(game, { interactive: active && m.side >= 0 && game.pos.turn === (m.side === 0 ? 'w' : 'b'),
        side: m.side, lastMove: m.moves.at(-1) });
      status = active ? chessStatus(game, names) : '';
      extra = moveList(game);
    } else if (BOARDS[m.game]) {
      const { engine, make } = BOARDS[m.game];
      const game = engine.replay(m.moves);
      const options = () => ({ side: m.side, interactive: m.status === 'active' && engine.replay(m.moves).turn === m.side });
      component ||= make(stage, async move => {
        const body = m.game === 'connect4' ? { column: move } : move;
        // A refused move hands the board back.
        if (!await act('move', { ...body, version: m.version })) component.render(engine.replay(m.moves), options());
      });
      component.render(game, options());
      if (active) {
        status = `${names[game.turn]} to move (${SIDES[m.game][game.turn]})`;
        if (game.chain !== undefined && game.chain !== null) status += ': keep jumping!';
      }
    } else {
      const canShoot = () => m.status === 'active' && m.frame.turn === m.side;
      try {
        component ||= await poolTable(stage, async shot => {
          // A refused shot hands the table back; an accepted one is redrawn by the reply.
          if (!await act('move', { ...shot, version: m.version })) component.render(m.frame, canShoot());
        });
      } catch (e) {
        stage.replaceChildren(h('p', { class: 'card' }, `${e.message} Reload the page to try again.`));
      }
      // Replay the latest stroke once, then show the server's table.
      if (component && before?.frame && m.shot && m.frame.shots === before.frame.shots + 1) await component.animate(m.previous, m.shot);
      component?.render(m.frame, canShoot());
      status = active ? fillNames(m.frame.note, names) : '';
      extra = playerCards(m.frame, names);
    }
    if (m.result) {
      const { winner, reason, payout } = m.result;
      status = winner === null ? `Draw (${reason}).` : `${names[winner]} won: ${reason}.${m.stake ? ` Payout ${payout} coins.` : ''}`;
    }
    if (m.status === 'void') status = 'This match was voided by a moderator. Stakes were returned.';

    clock = h('p', { class: 'muted' });
    const buttons = h('div', { class: 'row' });
    const button = (label, fn, style = 'alt') => buttons.append(h('button', { class: `btn ${style}`, onclick: fn }, label));
    if (m.status === 'open') {
      if (m.mine) {
        button('Copy invite link', () => copyInvite(matchId), '');
        button('Cancel challenge', () => act('cancel'), 'danger');
      }
      else button('Join match', () => act('join'), '');
    }
    if (active && m.side >= 0) {
      if (m.drawOffer === m.side) button('Draw offered', () => toast('Waiting for your opponent'));
      else button(m.drawOffer === undefined ? 'Offer draw' : 'Accept draw', () => act('draw'));
      button('Resign', () => confirm('Resign this match?') && act('resign'), 'danger');
    }
    side.replaceChildren(
      h('p', {}, m.players.length > 1 ? names.map((n, i) => (SIDES[m.game] ? `${n} (${SIDES[m.game][i]})` : n)).join(' v ') : `Created by ${names[0]}`),
      h('p', { 'aria-live': 'polite' }, h('b', {}, status)), clock, ...(extra ? [extra] : []), buttons);
    if (m.status === 'finished' && m.side >= 0 && !m.dispute) {
      const form = h('form', {}, h('label', {}, 'Problem with this result? (48 hours)',
        h('textarea', { name: 'reason', required: true, minlength: 10, maxlength: 1000 })), h('button', { class: 'btn alt' }, 'Open dispute'));
      onSubmit(form, f => act('dispute', f));
      side.append(form);
    } else if (m.dispute) side.append(h('p', { class: 'muted' }, 'A dispute has been filed for this match.'));
    tick();
    if (before && before.status === 'active' && !active) api('me').then(r => setCoins(r.balance)).catch(() => {});
  }

  function tick() {
    if (!clock || m?.status !== 'active') return;
    const left = Math.max(0, Math.round((m.deadline - Date.now() - offset) / 1000));
    clock.textContent = `Time left for this turn: ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }
  setInterval(tick, 1000);

  async function poll() {
    if (!busy && !document.hidden) {
      busy = true;
      try {
        const query = m?.status === 'active' ? `?ver=${m.version}&deadline=${m.deadline}` : '';
        const next = await api(`matches/${matchId}${query}`);
        if (!next.unchanged && !(next.version <= m?.version)) await show(next);
        if (m && m.side >= 0 && m.players.length === 2) {
          chat ||= matchChat(chatBox, matchId);
          chat.sync(next.chatSeq, me.user.id, chatOpen());
        }
      } catch (e) {
        toast(e.message, true);
        if (e.status === 404 || e.status === 401) return;
      } finally { busy = false; }
    }
    const over = m && ['finished', 'cancelled', 'void'].includes(m.status);
    setTimeout(poll, !over ? 2500 : chatOpen() ? 5000 : 15000);
  }
  function chatOpen() { return !!m && (m.status === 'active' || (!!m.result && Date.now() + offset - m.result.at < 3600000)); }
  poll();
}
