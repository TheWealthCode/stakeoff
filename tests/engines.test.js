import test from 'node:test';
import assert from 'node:assert/strict';
import { fromFEN, perft, START_FEN, newGame, playMove, gameStatus, replay } from '../public/js/shared/chess.js';
import { newFrame, takeShot, shotError, isFree, MAX_SHOTS } from '../public/js/shared/pool.js';

test('chess move generation matches published perft counts', () => {
  assert.equal(perft(fromFEN(START_FEN), 4), 197281);
  assert.equal(perft(fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 3), 97862);
  assert.equal(perft(fromFEN('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 4), 43238);
  assert.equal(perft(fromFEN('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'), 3), 62379);
});

const moves = s => s.split(' ').map(m => ({ from: m.slice(0, 2), to: m.slice(2, 4) }));

test('checkmate, illegal moves, repetition', () => {
  const mate = replay(moves('f2f3 e7e5 g2g4 d8h4'));
  assert.deepEqual(gameStatus(mate), { over: true, winner: 'b', reason: 'checkmate', check: true });
  assert.equal(mate.san.at(-1), 'Qh4#');
  assert.equal(playMove(newGame(), { from: 'e2', to: 'e5' }), null);
  const rep = replay(moves('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'));
  assert.equal(gameStatus(rep).reason, 'threefold repetition');
});

test('8-ball shots are deterministic and validated', () => {
  const a = takeShot(newFrame(), { aim: 0, power: 1 });
  assert.deepEqual(a, takeShot(newFrame(), { aim: 0, power: 1 }));
  assert.equal(takeShot(newFrame(), { aim: NaN, power: 0.5 }), null);
  assert.equal(takeShot(newFrame(), { aim: 0, power: 2 }), null);
  assert.match(shotError(newFrame(), { aim: 0, power: 0.5, cue: { x: 20, z: 0 } }), /cannot go there/);
  assert.equal(shotError(newFrame(), { aim: 0, power: 0.5, cue: { x: -70, z: 20 } }), null);
});

const table = spots => ({ ...newFrame(), isBreak: false, hand: false, kitchen: false,
  balls: Array.from({ length: 16 }, (_, n) => (spots[n] ? { x: spots[n][0], z: spots[n][1], in: true } : { x: 0, z: 0, in: false })) });

test('the 8-ball wins only in the called pocket', () => {
  // White, 8 and the top-right pocket in a straight line; only the opponent's balls are left.
  const state = { ...table({ 0: [61, -31], 8: [81, -41], 12: [0, 20] }), group: ['solids', 'stripes'] };
  const aim = Math.atan2(-10, 20);
  assert.match(shotError(state, { aim, power: 0.3 }), /Call a pocket/);
  const right = takeShot(state, { aim, power: 0.3, called: 2 });
  assert.equal(right.winner, 0, right.note);
  assert.equal(takeShot(state, { aim, power: 0.3, called: 3 }).winner, 1);
});

test('random frames keep balls apart, on the table, and always finish', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let f = 0; f < 40; f++) {
    let s = newFrame();
    while (!s.over) {
      const shot = { aim: random() * 6.28 - 3.14, power: 0.03 + random() * 0.97, called: Math.floor(random() * 6) };
      s = takeShot(s, shot);
      assert.ok(s.shots <= MAX_SHOTS);
      s.balls.forEach((b, n) => {
        if (!b.in) return;
        assert.ok(Math.abs(b.x) <= 102.01 && Math.abs(b.z) <= 52.01, `ball ${n} at ${b.x},${b.z}`);
        if (s.hand && n === 0) assert.ok(isFree(s.balls, b.x, b.z, 0), 'white ball overlaps after a foul');
      });
    }
  }
});

test('a soft break stands: no re-rack and the turn passes', async () => {
  const { newFrame, takeShot } = await import('../public/js/shared/pool.js');
  for (const power of [0.03, 0.2, 0.5]) {
    const after = takeShot(newFrame(), { aim: 0, power });
    assert.doesNotMatch(after.note, /re-?rack|illegal/i);
    assert.equal(after.isBreak, false);
    assert.equal(after.turn, 1);
  }
});

test('checkers: forced capture, double jump, crowning and draw', async () => {
  const ck = await import('../public/js/shared/checkers.js');
  const empty = extra => ({ ...ck.newGame(), board: Array(64).fill(null), ...extra });
  const g = empty();
  g.board[56] = { p: 0, k: false }; g.board[49] = { p: 1, k: false }; g.board[35] = { p: 1, k: false };
  g.board[62] = { p: 0, k: false }; g.board[7] = { p: 1, k: false };
  assert.deepEqual(ck.legalMoves(g).map(m => [m.from, m.to]), [[56, 42]]);
  const hop = ck.playMove(g, { from: 56, to: 42 });
  assert.equal(hop.turn, 0); assert.equal(hop.chain, 42);
  assert.equal(ck.playMove(hop, { from: 62, to: 53 }), null);
  const done = ck.playMove(hop, { from: 42, to: 28 });
  assert.equal(done.turn, 1);
  const kings = empty({ quiet: ck.QUIET_LIMIT - 1 });
  kings.board[56] = { p: 0, k: true }; kings.board[7] = { p: 1, k: true };
  const drawn = ck.playMove(kings, { from: 56, to: 49 });
  assert.ok(drawn.over); assert.equal(drawn.winner, null);
});

test('connect 4: a full random board always ends', async () => {
  const c4 = await import('../public/js/shared/connect4.js');
  for (let n = 0; n < 200; n++) {
    let g = c4.newGame();
    while (!g.over) g = c4.playMove(g, Math.floor(Math.random() * 7)) || g;
    assert.ok(g.count <= 42);
    assert.equal(c4.playMove(g, 0), null);
  }
});
