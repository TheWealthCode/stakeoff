// End-to-end API tests against a real Redis (REDIS_URL, database is flushed!).
// TRANSPORT=rest runs the same tests through the Upstash REST client via a local shim.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const REDIS = process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6399/1';
process.env.SETUP_TOKEN = 'test-setup-token-123456';
for (const k of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) delete process.env[k];

let base, server, shim, client;

before(async () => {
  process.env.REDIS_URL = REDIS;
  const redisModule = await import('../server/redis.js');
  if (process.env.TRANSPORT === 'rest') {
    const tcpClient = redisModule.redis(); // build the TCP client first; the shim forwards to it
    shim = http.createServer(async (req, res) => {
      let raw = '';
      for await (const c of req) raw += c;
      const body = JSON.parse(raw);
      const one = c => tcpClient.cmd(...c).then(result => ({ result }), e => ({ error: e.message }));
      res.end(JSON.stringify(req.url === '/pipeline' ? await Promise.all(body.map(one)) : await one(body)));
    });
    await new Promise(r => shim.listen(0, r));
    await tcpClient.cmd('FLUSHDB');
    // A second copy of the module picks the REST transport.
    process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${shim.address().port}`;
    process.env.UPSTASH_REDIS_REST_TOKEN = 'x';
    const rest = await import('../server/redis.js?rest');
    Object.assign(tcpClient, { cmd: tcpClient.cmd });
    client = tcpClient;
    assert.equal(await rest.run('PING'), 'PONG');
    assert.deepEqual(await rest.pipe([['SET', 'a', 1], ['GET', 'a']]), ['OK', '1']);
    assert.equal(await rest.commit([['eq', 'a', '2']], [['SET', 'a', 3]]), 1);
    await rest.run('FLUSHDB');
  } else {
    client = redisModule.redis();
    await client.cmd('FLUSHDB');
  }
  ({ server } = await import('../dev-server.js'));
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); shim?.close(); client.close(); });

let ipCounter = 0;
function agent() {
  let cookie = '';
  const ip = `10.0.0.${++ipCounter}`;
  return async (path, body, headers = {}) => {
    const res = await fetch(`${base}/api/${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'x-real-ip': ip, cookie, ...headers } });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { http: res.status, ...(await res.json()) };
  };
}
async function player(name) {
  const a = agent();
  const r = await a('auth/register', { name, email: `${name}@example.com`, password: 'password123', adult: true });
  assert.equal(r.http, 200, r.error);
  a.id = r.user.id;
  return a;
}
const coins = async a => (await a('me')).balance;
async function duel(x, y, game, stake) {
  const m = await x('matches', { game, stake });
  assert.equal(m.http, 200, m.error);
  const joined = await y(`matches/${m.id}/join`, {});
  assert.equal(joined.players.length, 2, joined.error);
  const first = joined.players[0].id === x.id ? x : y;
  return { id: m.id, first, second: first === x ? y : x, match: joined };
}
async function play(id, first, second, moves) {
  let last;
  for (const [i, mv] of moves.split(' ').entries()) {
    const who = i % 2 ? second : first;
    const { version } = await who(`matches/${id}`);
    last = await who(`matches/${id}/move`, { from: mv.slice(0, 2), to: mv.slice(2), version });
    assert.equal(last.http, 200, last.error);
  }
  return last;
}

let alice, bob, admin;

test('registration, validation, sessions', async () => {
  alice = await player('alice'); bob = await player('bob'); admin = await player('patron');
  assert.equal(await coins(alice), 1000);
  const anon = agent();
  assert.equal((await anon('auth/register', { name: 'Alice', email: 'z@example.com', password: 'password123', adult: true })).http, 409);
  assert.equal((await anon('auth/register', { name: 'kid', email: 'k@example.com', password: 'password123' })).http, 400);
  assert.equal((await anon('matches/open')).http, 401);
  assert.equal((await anon('auth/login', { email: 'alice@example.com', password: 'wrongpass1' })).http, 401);
  assert.equal((await alice('admin/stats')).http, 403);
  assert.equal((await alice('matches', { game: 'chess', stake: 10 }, { origin: 'https://evil.example' })).http, 403);
});

test('only the setup token holder becomes admin, once', async () => {
  assert.equal((await alice('setup', { token: 'nope' })).http, 403);
  assert.equal((await admin('setup', { token: process.env.SETUP_TOKEN })).http, 200);
  assert.equal((await alice('setup', { token: process.env.SETUP_TOKEN })).http, 409);
});

test('escrow, cancel, and no overdraft', async () => {
  const m = await alice('matches', { game: 'chess', stake: 100 });
  assert.equal(await coins(alice), 900);
  assert.equal((await alice(`matches/${m.id}/join`, {})).http, 409);
  assert.equal((await bob(`matches/${m.id}/cancel`, {})).http, 403);
  await alice(`matches/${m.id}/cancel`, {});
  assert.equal((await alice(`matches/${m.id}/cancel`, {})).http, 409);
  assert.equal(await coins(alice), 1000);
  // Five simultaneous 500-coin challenges with 1000 coins: only two can be funded.
  const many = await Promise.all(Array.from({ length: 5 }, () => alice('matches', { game: 'chess', stake: 500 })));
  assert.equal(many.filter(r => r.http === 200).length, 2);
  assert.equal(await coins(alice), 0);
  for (const r of many) if (r.http === 200) await alice(`matches/${r.id}/cancel`, {});
  assert.equal(await coins(alice), 1000);
});

test('a full chess match pays the winner exactly once', async () => {
  const g = await duel(alice, bob, 'chess', 100);
  assert.equal((await g.second(`matches/${g.id}/move`, { from: 'e7', to: 'e5', version: g.match.version })).http, 409);
  assert.equal((await g.first(`matches/${g.id}/move`, { from: 'e2', to: 'e5', version: g.match.version })).http, 400);
  const end = await play(g.id, g.first, g.second, 'f2f3 e7e5 g2g4 d8h4');
  assert.equal(end.status, 'finished');
  assert.equal(end.result.winner, 1);
  assert.equal(await coins(g.second), 1100);
  assert.equal(await coins(g.first), 900);
  assert.equal((await g.first(`matches/${g.id}/resign`, {})).http, 409);
  assert.equal(await coins(g.second), 1100);

  // Loser disputes; a moderator voids; both stakes come back.
  assert.equal((await g.first(`matches/${g.id}/dispute`, { reason: 'My opponent used an engine' })).status, 'finished');
  assert.equal((await g.second(`matches/${g.id}/dispute`, { reason: 'Second dispute attempt' })).http, 409);
  const { disputes } = await admin('staff/disputes');
  assert.equal((await admin(`staff/disputes/${disputes[0].id}`, { decision: 'void', note: 'Engine use confirmed' })).http, 200);
  assert.equal(await coins(alice), 1000);
  assert.equal(await coins(bob), 1000);
  assert.equal((await admin(`staff/disputes/${disputes[0].id}`, { decision: 'void', note: 'again' })).http, 409);
});

test('draws refund, resign pays, concurrent moves apply once', async () => {
  const g = await duel(alice, bob, 'chess', 50);
  await g.first(`matches/${g.id}/draw`, {});
  assert.equal((await g.second(`matches/${g.id}/draw`, {})).result.winner, null);
  assert.equal(await coins(alice), 1000);
  const h = await duel(alice, bob, 'chess', 50);
  const moves = await Promise.all(['e4', 'd4', 'c4'].map((sq, i) =>
    h.first(`matches/${h.id}/move`, { from: ['e2', 'd2', 'c2'][i], to: sq, version: h.match.version })));
  assert.equal(moves.filter(r => r.status === 'active').length, 1);
  await h.second(`matches/${h.id}/resign`, {});
  assert.equal(await coins(h.first), 1050);
  await admin(`admin/users/${h.first.id}`, { action: 'coins', amount: -50 });
  await admin(`admin/users/${h.second.id}`, { action: 'coins', amount: 50 });
});

test('running out of time loses the match', async () => {
  const g = await duel(alice, bob, 'chess', 10);
  const m = JSON.parse(await client.cmd('GET', `match:${g.id}`));
  m.deadline = Date.now() - 1000;
  await client.cmd('SET', `match:${g.id}`, JSON.stringify(m));
  const seen = await g.second(`matches/${g.id}`);
  assert.equal(seen.result.winner, 1);
  assert.equal(seen.result.reason, 'time ran out');
});

test('8-ball shots are simulated on the server', async () => {
  const g = await duel(alice, bob, 'pool', 0);
  const r = await g.first(`matches/${g.id}/move`, { aim: 0, power: 0.9, version: g.match.version, winner: 0, frame: { over: true } });
  assert.equal(r.http, 200, r.error);
  assert.equal(r.shot.power, 0.9);
  assert.equal(r.frame.shots, 1);
  assert.equal(r.frame.over, false);
  const other = r.frame.turn === 0 ? g.second : g.first;
  assert.equal((await other(`matches/${g.id}/move`, { aim: 0, power: 0.9, version: r.version })).http, 409);
  assert.deepEqual(await g.first(`matches/${g.id}?ver=${r.version}&deadline=${r.deadline}`), { http: 200, unchanged: true, chatSeq: 0 });
});

test('unfinished snooker matches are closed and refunded', async () => {
  const before = [await coins(alice), await coins(bob)];
  const g = await duel(alice, bob, 'pool', 40);
  const m = JSON.parse(await client.cmd('GET', `match:${g.id}`));
  m.game = 'snooker';
  await client.cmd('SET', `match:${g.id}`, JSON.stringify(m));
  assert.equal((await alice(`matches/${g.id}`)).status, 'cancelled');
  await bob(`matches/${g.id}`);
  assert.deepEqual([await coins(alice), await coins(bob)], before);
});

test('admin controls: settings, suspension, password reset, audit', async () => {
  assert.equal((await admin('admin/settings', { signupBonus: 500, minStake: 10, maxStake: 200, feePercent: 10, turnMinutes: 5, stakingEnabled: true, announcement: 'hi' })).http, 200);
  const g = await duel(alice, bob, 'chess', 100);
  const before = await coins(g.first);
  await g.second(`matches/${g.id}/resign`, {});
  assert.equal(await coins(g.first), before + 180);
  assert.equal((await admin('admin/stats')).fees, 20);
  await admin(`admin/users/${bob.id}`, { action: 'status', status: 'suspended' });
  assert.equal((await bob('matches/mine')).http, 401);
  await admin(`admin/users/${bob.id}`, { action: 'status', status: 'active' });
  const { code } = await admin(`admin/users/${bob.id}`, { action: 'reset' });
  const fresh = agent();
  assert.equal((await fresh('auth/reset', { email: 'bob@example.com', code, password: 'newpassword1' })).http, 200);
  assert.equal((await fresh('auth/reset', { email: 'bob@example.com', code, password: 'newpassword2' })).http, 400);
  assert.equal((await fresh('auth/login', { email: 'bob@example.com', password: 'newpassword1' })).http, 200);
  assert.ok((await admin('admin/audit')).entries.length > 3);
  assert.ok((await alice('leaderboard')).players.length);
});

test('Connect 4 and checkers are played and checked on the server', async () => {
  const x = await player('fourx'), y = await player('foury');
  const c4 = await duel(x, y, 'connect4', 50);
  const startCoins = await coins(c4.first);
  let last;
  for (let i = 0; i < 7; i++) {
    const who = i % 2 ? c4.second : c4.first;
    const { version } = await who(`matches/${c4.id}`);
    if (i === 0) {
      assert.equal((await c4.second(`matches/${c4.id}/move`, { column: 0, version })).http, 409);
      assert.equal((await who(`matches/${c4.id}/move`, { column: 7, version })).http, 400);
    }
    last = await who(`matches/${c4.id}/move`, { column: i % 2, version });
  }
  assert.equal(last.status, 'finished');
  assert.equal(last.result.reason, 'four in a row');
  assert.equal(await coins(c4.first), startCoins + last.result.payout);

  const ck = await duel(x, y, 'checkers', 20);
  const { version } = await ck.first(`matches/${ck.id}`);
  assert.equal((await ck.first(`matches/${ck.id}/move`, { from: 40, to: 24, version })).http, 400);
  const moved = await ck.first(`matches/${ck.id}/move`, { from: 40, to: 33, version });
  assert.equal(moved.moves.length, 1, moved.error);
  const done = await ck.second(`matches/${ck.id}/resign`, {});
  assert.equal(done.result.winner, 0);
});

test('referrer gets half the fee for two months, and a void takes it back', async () => {
  const boss = await player('sponsor');
  const recruit = agent(), rival = await player('rival');
  const made = await recruit('auth/register', { name: 'recruit', email: 'recruit@example.com', password: 'password123', adult: true, ref: boss.id });
  assert.equal(made.http, 200, made.error);
  recruit.id = made.user.id;
  await client.cmd('SET', 'settings', JSON.stringify({ feePercent: 10 }));
  const winAs = async (winner, loser) => {
    const d = await duel(winner, loser, 'chess', 100);
    await loser(`matches/${d.id}/resign`, {});
    return d.id;
  };
  const before = await coins(boss);
  const first = await winAs(recruit, rival);
  assert.equal(await coins(boss), before + 10, 'half of the 20 coin fee');
  await winAs(rival, recruit); // the referred player lost: no fee from them
  assert.equal(await coins(boss), before + 10);
  const list = await boss('referrals');
  assert.equal(list.total, 10);
  assert.equal(list.people[0].name, 'recruit');
  await client.cmd('HSET', `user:${recruit.id}`, 'refUntil', Date.now() - 1);
  await winAs(recruit, rival);
  assert.equal(await coins(boss), before + 10, 'nothing after the window');

  await recruit(`matches/${first}/dispute`, { reason: 'this was not a fair game at all' });
  const admin = await player('judge');
  await client.cmd('HSET', `user:${admin.id}`, 'role', 'admin');
  const dispute = (await admin('staff/disputes')).disputes.find(d => d.matchId === first);
  assert.equal((await admin(`staff/disputes/${dispute.id}`, { decision: 'void', note: 'voided in test' })).http, 200);
  assert.equal(await coins(boss), before);
  assert.equal((await boss('referrals')).total, 0);

  const found = await admin('admin/matches?game=chess&player=RECRUIT&status=finished&min=100&max=100');
  assert.equal(found.total, 2, found.error);
  assert.ok((await admin('admin/matches?status=void')).matches.some(m => m.id === first));
  assert.equal((await admin('admin/matches?min=5000')).total, 0);
  assert.equal((await rival('admin/matches')).http, 403);
  await client.cmd('DEL', 'settings');
});

test('chat is private to the two players and limited', async () => {
  const x = await player('chatx'), y = await player('chaty'), outsider = await player('nosy');
  const d = await duel(x, y, 'connect4', 0);
  const sent = await x(`matches/${d.id}/chat`, { text: '  <b>hello</b>  ' });
  assert.equal(sent.messages[0].text, '<b>hello</b>', sent.error);
  assert.equal((await y(`matches/${d.id}`)).chatSeq, 1);
  assert.equal((await y(`matches/${d.id}/chat`)).messages.length, 1);
  assert.equal((await outsider(`matches/${d.id}/chat`)).http, 403);
  assert.equal((await outsider(`matches/${d.id}/chat`, { text: 'hi' })).http, 403);
  assert.equal((await x(`matches/${d.id}/chat`, { text: 'a'.repeat(201) })).http, 400);
  let status;
  for (let i = 0; i < 12; i++) status = (await x(`matches/${d.id}/chat`, { text: 'spam' })).http;
  assert.equal(status, 429);
});

test('loopholes stay closed', async () => {
  const x = await player('loopx'), y = await player('loopy');
  assert.equal((await x('matches', { game: ['chess'], stake: 0 })).http, 400);
  assert.equal((await x('matches', { game: '__proto__', stake: 0 })).http, 400);
  assert.equal((await x('matches', { game: 'chess', stake: -50 })).http, 400);
  assert.equal((await x('matches', { game: 'chess', stake: '50' })).http, 400);

  // Free friendlies never reach the leaderboard.
  const free = await duel(x, y, 'chess', 0);
  await free.second(`matches/${free.id}/resign`, {});
  const board = async () => (await x('leaderboard')).players.map(p => p.name);
  assert.ok(!(await board()).includes(free.first === x ? 'loopx' : 'loopy'));

  // Who referred whom is not shown, and a referrer cannot judge a match they earned from.
  const boss = await player('agentm'), kid = agent();
  const made = await kid('auth/register', { name: 'kiddo', email: 'kiddo@example.com', password: 'password123', adult: true, ref: boss.id });
  kid.id = made.user.id;
  await client.cmd('HSET', `user:${boss.id}`, 'role', 'moderator');
  await client.cmd('SET', 'settings', JSON.stringify({ feePercent: 10 }));
  const d = await duel(kid, y, 'connect4', 100);
  const end = await y(`matches/${d.id}/resign`, {});
  assert.equal(end.result.referral, undefined);
  assert.equal((await boss(`matches/${d.id}`)).result.referral, undefined);
  assert.ok((await board()).includes('kiddo'));
  await y(`matches/${d.id}/dispute`, { reason: 'please check this result' });
  const dispute = (await boss('staff/disputes')).disputes.find(q => q.matchId === d.id);
  assert.equal((await boss(`staff/disputes/${dispute.id}`, { decision: 'uphold', note: 'fine' })).http, 403);
  await client.cmd('DEL', 'settings');
});
