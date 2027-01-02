// Mini chat between the two players of a match.
import { run, pipe } from './redis.js';
import { fail, parse, str } from './util.js';
import { rateLimit } from './auth.js';
import { load, sideOf } from './matches.js';

const KEEP = 7 * 86400;
export const chatLines = async matchId => (await run('LRANGE', `chat:${matchId}`, 0, -1)).map(parse);

async function playerOf(matchId, user) {
  const { m } = await load(matchId);
  if (sideOf(m, user.id) < 0) fail(403, 'Only the two players can use this chat');
  return m;
}

export async function readChat(matchId, ctx) {
  await playerOf(matchId, ctx.user);
  const [lines, seq] = await pipe([['LRANGE', `chat:${matchId}`, 0, -1], ['GET', `chatseq:${matchId}`]]);
  return { messages: lines.map(parse), chatSeq: Number(seq || 0) };
}

export async function sendChat(matchId, body, ctx) {
  const m = await playerOf(matchId, ctx.user);
  const open = m.status === 'active' || (m.result && Date.now() - m.result.at < 3600000);
  if (!open) fail(409, 'Chat is closed for this match');
  await rateLimit(`chat:${ctx.user.id}`, 10, 20);
  const text = str(body.text, 'Message', 1, 200);
  await pipe([['RPUSH', `chat:${matchId}`, JSON.stringify({ id: ctx.user.id, name: ctx.user.name, text, at: Date.now() })],
    ['LTRIM', `chat:${matchId}`, -100, -1], ['EXPIRE', `chat:${matchId}`, KEEP],
    ['INCR', `chatseq:${matchId}`], ['EXPIRE', `chatseq:${matchId}`, KEEP]]);
  return readChat(matchId, ctx);
}
