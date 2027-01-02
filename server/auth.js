import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { run, pipe, commit } from './redis.js';
import { fail, id, sha256, hash, str } from './util.js';
import { getSettings, ledgerOp, notifyOp, list, audit } from './store.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 14;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
async function checkPassword(password, stored) {
  const [salt, key] = (stored || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  const given = await scrypt(password, salt, 64);
  return crypto.timingSafeEqual(given, Buffer.from(key, 'hex')) && !!stored;
}

export async function rateLimit(key, max, seconds) {
  // One script, so a counter can never be left without an expiry.
  const count = await run('EVAL', "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n",
    1, `rl:${key}`, seconds);
  if (count > max) fail(429, 'Too many attempts. Please wait a little and try again.');
}

const email = v => {
  const s = str(v, 'Email', 5, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(400, 'Enter a valid email address');
  return s;
};
const password = v => {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) fail(400, 'Password must be at least 8 characters');
  return v;
};

export const getUser = async userId => hash(await run('HGETALL', `user:${userId}`));
export const balance = async userId => Number(await run('GET', `bal:${userId}`) || 0);

export const publicUser = u => ({ id: u.id, name: u.name, role: u.role, wins: Number(u.wins || 0),
  losses: Number(u.losses || 0), draws: Number(u.draws || 0) });

async function startSession(user, ctx) {
  const token = crypto.randomBytes(32).toString('base64url');
  await run('SET', `session:${sha256(token)}`, `${user.id}:${user.sv}`, 'EX', SESSION_DAYS * 86400);
  ctx.setSession(token, SESSION_DAYS * 86400);
}

export async function currentUser(token) {
  if (!token) return null;
  const session = await run('GET', `session:${sha256(token)}`);
  if (!session) return null;
  const [userId, sv] = session.split(':');
  const user = await getUser(userId);
  return user && user.sv === sv && user.status === 'active' ? user : null;
}

export async function register(body, ctx) {
  await rateLimit(`register:${ctx.ip}`, 30, 3600);
  // Slows down the farming of welcome coins with throwaway accounts.
  await rateLimit(`register-day:${ctx.ip}`, 60, 86400);
  const mail = email(body.email);
  const name = str(body.name, 'Player name', 3, 20);
  if (!/^[A-Za-z0-9_ -]+$/.test(name)) fail(400, 'Player name can use letters, numbers, spaces, _ and -');
  if (body.adult !== true) fail(400, 'You must confirm that you are 18 or older');
  const pass = await hashPassword(password(body.password));
  const userId = id(), settings = await getSettings(), now = Date.now();
  // A referral link names the person who invited them. A bad or old code is simply ignored.
  const code = typeof body.ref === 'string' && /^[A-Za-z0-9_-]{8,20}$/.test(body.ref) ? body.ref : null;
  const referrer = code ? await getUser(code) : null;
  const referral = referrer?.status === 'active' ? referrer : null;
  const until = new Date(now);
  until.setUTCMonth(until.getUTCMonth() + 2);
  // 31 December plus two months is the end of February, not early March.
  if (until.getUTCDate() !== new Date(now).getUTCDate()) until.setUTCDate(0);
  const referralOps = referral ? [['HSET', `user:${userId}`, 'ref', referral.id, 'refUntil', until.getTime()],
    ['ZADD', `referrals:${referral.id}`, now, userId], notifyOp(referral.id, `${name} joined with your referral link`)] : [];
  const failed = await commit(
    [['eq', `email:${mail}`, ''], ['eq', `name:${name.toLowerCase()}`, '']],
    [...referralOps, ['SET', `email:${mail}`, userId], ['SET', `name:${name.toLowerCase()}`, userId],
      ['HSET', `user:${userId}`, 'id', userId, 'email', mail, 'name', name, 'pass', pass, 'role', 'player',
        'status', 'active', 'sv', 1, 'created', now, 'wins', 0, 'losses', 0, 'draws', 0],
      ['SET', `bal:${userId}`, settings.signupBonus], ledgerOp(userId, settings.signupBonus, 'Welcome coins'),
      ['ZADD', 'users', now, userId]]);
  if (failed) fail(409, failed === 1 ? 'That email is already registered' : 'That player name is taken');
  const user = await getUser(userId);
  await startSession(user, ctx);
  return { user: publicUser(user) };
}

export async function login(body, ctx) {
  const mail = email(body.email);
  await rateLimit(`login:${ctx.ip}`, 100, 900);
  await rateLimit(`login:${mail}:${ctx.ip}`, 8, 900);
  await rateLimit(`login:${mail}`, 40, 900);
  const userId = await run('GET', `email:${mail}`);
  const user = userId ? await getUser(userId) : null;
  if (!await checkPassword(password(body.password), user?.pass)) fail(401, 'Wrong email or password');
  if (user.status !== 'active') fail(403, 'This account is suspended. Contact support.');
  await startSession(user, ctx);
  return { user: publicUser(user) };
}

export async function logout(ctx) {
  if (ctx.token) await run('DEL', `session:${sha256(ctx.token)}`);
  ctx.setSession('', 0);
  return { ok: true };
}

// Bumping sv signs out every existing session.
async function setPassword(userId, pass) {
  await pipe([['HSET', `user:${userId}`, 'pass', await hashPassword(pass)], ['HINCRBY', `user:${userId}`, 'sv', 1]]);
}

export async function changePassword(body, ctx) {
  await rateLimit(`password:${ctx.user.id}`, 5, 900);
  if (!await checkPassword(password(body.current), ctx.user.pass)) fail(401, 'Current password is wrong');
  await setPassword(ctx.user.id, password(body.next));
  await startSession(await getUser(ctx.user.id), ctx);
  return { ok: true };
}

// Reset codes are issued by an admin (no email provider required).
export async function createResetCode(userId) {
  const code = crypto.randomBytes(9).toString('base64url');
  await run('SET', `reset:${userId}`, sha256(code), 'EX', 3600);
  return code;
}
export async function resetPassword(body, ctx) {
  await rateLimit(`reset:${ctx.ip}`, 8, 900);
  const userId = await run('GET', `email:${email(body.email)}`);
  const next = password(body.password);
  const code = str(body.code, 'Reset code', 8, 40);
  if (!userId || await commit([['eq', `reset:${userId}`, sha256(code)]], [['DEL', `reset:${userId}`]])) {
    fail(400, 'That reset code is wrong or has expired');
  }
  await setPassword(userId, next);
  return { ok: true };
}

// One-time: the holder of SETUP_TOKEN becomes the first administrator.
export async function claimAdmin(body, ctx) {
  await rateLimit(`setup:${ctx.ip}`, 5, 900);
  const expected = process.env.SETUP_TOKEN;
  if (!expected || expected.length < 16) fail(503, 'SETUP_TOKEN (16+ characters) is not configured');
  if (typeof body.token !== 'string' || sha256(body.token) !== sha256(expected)) fail(403, 'Wrong setup token');
  if (await commit([['eq', 'admin:claimed', '']],
    [['SET', 'admin:claimed', ctx.user.id], ['HSET', `user:${ctx.user.id}`, 'role', 'admin']])) {
    fail(409, 'An administrator already exists');
  }
  await audit(ctx.user, 'claimed admin', ctx.user.email);
  return { ok: true };
}

export async function me(ctx) {
  if (!ctx.user) return { user: null };
  // Keep histories from growing without limit.
  await pipe([['LTRIM', `ledger:${ctx.user.id}`, 0, 499], ['LTRIM', `notes:${ctx.user.id}`, 0, 99]]);
  const [coins, ledger, notes] = await Promise.all([
    balance(ctx.user.id), list(`ledger:${ctx.user.id}`), list(`notes:${ctx.user.id}`, 10)]);
  return { user: { ...publicUser(ctx.user), email: ctx.user.email }, balance: coins, ledger, notifications: notes };
}

export async function leaderboard() {
  const ids = await run('ZREVRANGE', 'leaderboard', 0, 19);
  const [rows, scores] = await Promise.all([pipe(ids.map(i => ['HGETALL', `user:${i}`])), pipe(ids.map(i => ['ZSCORE', 'leaderboard', i]))]);
  return { players: rows.map(hash).map((u, i) => u && u.status === 'active' && Number(scores[i]) > 0
    ? { ...publicUser(u), ranked: Number(scores[i]) } : null).filter(Boolean) };
}

export async function referrals(ctx) {
  const [ids, earned] = await pipe([['ZREVRANGE', `referrals:${ctx.user.id}`, 0, 99], ['HGETALL', `refearn:${ctx.user.id}`]]);
  const rows = (await pipe(ids.map(i => ['HGETALL', `user:${i}`]))).map(hash).filter(Boolean);
  const by = hash(earned) || {};
  return { code: ctx.user.id, total: Object.values(by).reduce((sum, v) => sum + Number(v), 0),
    people: rows.map(u => ({ name: u.name, joined: Number(u.created), until: Number(u.refUntil), earned: Number(by[u.id] || 0) })) };
}
