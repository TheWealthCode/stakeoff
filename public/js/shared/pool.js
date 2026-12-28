// 8-ball rules and physics, shared by the browser and the server.
// Only + - * / and sqrt are used while balls move, so every device computes the same result.
export const R = 2.4;
export const POCKETS = [[-101, -51, 7], [0, -53, 6], [101, -51, 7], [-101, 51, 7], [0, 53, 6], [101, 51, 7]];
export const MAX_SHOTS = 150;
const DT = 1 / 60, SUBSTEPS = 8, MAX_TICKS = 3600, HEAD = -50;
const len = (x, z) => Math.sqrt(x * x + z * z);
const kind = n => (n < 8 ? 'solids' : 'stripes');

export const ballsLeft = (state, group) => state.balls.filter((b, n) => b.in && (group === 'solids' ? n > 0 && n < 8 : n > 8)).length;
export const onEight = state => !!state.group[state.turn] && !ballsLeft(state, state.group[state.turn]);

// Can the ball numbered `skip` sit at this point without touching another?
export const isFree = (balls, x, z, skip) => balls.every((b, n) => n === skip || !b.in || len(b.x - x, b.z - z) >= 2 * R);
function place(balls, n, x, z) {
  for (let step = 0; step < 200; step++) {
    const offset = Math.ceil(step / 2) * R * (step % 2 ? 1 : -1);
    if (Math.abs(z + offset) <= 50 - R && isFree(balls, x, z + offset, n)) {
      balls[n] = { x, z: z + offset, in: true };
      return;
    }
  }
  place(balls, n, x - R, z);
}

// Notes use {0} and {1} where player names go.
export function newFrame(starter = 0, note) {
  const balls = Array.from({ length: 16 }, () => ({ x: 0, z: 0, in: false }));
  const order = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12];
  let i = 0;
  for (let row = 0; row < 5; row++)
    for (let k = 0; k <= row; k++) balls[order[i++]] = { x: round(50 + row * R * 1.75), z: round((k - row / 2) * R * 2.02), in: true };
  balls[0] = { x: HEAD, z: 0, in: true };
  return { balls, turn: starter, group: [null, null], over: false, winner: null, hand: true, kitchen: true, isBreak: true, shots: 0,
    note: note || `{${starter}} to break. The white ball may be moved behind the line.` };
}

function round(n) { return Math.round(n * 10000) / 10000; }

export function validCue(state, cue) {
  return !!cue && Number.isFinite(cue.x) && Number.isFinite(cue.z)
    && cue.x >= -100 + R && cue.x <= (state.kitchen ? HEAD : 100 - R) && Math.abs(cue.z) <= 50 - R
    && isFree(state.balls, cue.x, cue.z, 0);
}

// Returns a reason the shot is not allowed, or null.
export function shotError(state, shot) {
  if (state.over) return 'The frame is over';
  if (!shot || !Number.isFinite(shot.aim) || Math.abs(shot.aim) > 7) return 'Invalid aim';
  if (!Number.isFinite(shot.power) || shot.power < 0.03 || shot.power > 1) return 'Invalid power';
  if (shot.cue !== undefined && shot.cue !== null && !(state.hand && validCue(state, shot.cue))) return 'The white ball cannot go there';
  if (onEight(state) && !(Number.isInteger(shot.called) && shot.called >= 0 && shot.called < 6)) return 'Call a pocket first';
  return null;
}

// A steppable simulation of one stroke. One tick = 1/60 s.
export function createShot(state, shot) {
  const balls = state.balls.map(b => ({ ...b, vx: 0, vz: 0 }));
  const cue = balls[0];
  if (shot.cue) { cue.x = shot.cue.x; cue.z = shot.cue.z; }
  const speed = 20 + shot.power * 330;
  cue.vx = Math.round(Math.cos(shot.aim) * speed * 1000) / 1000;
  cue.vz = Math.round(Math.sin(shot.aim) * speed * 1000) / 1000;
  const info = { first: null, potted: [], rail: false, railed: new Set(), eight: onEight(state), pocket: null };
  let ticks = 0;

  function substep(dt, events) {
    for (let n = 0; n < 16; n++) {
      const b = balls[n];
      if (!b.in) continue;
      const s = len(b.vx, b.vz);
      if (!s) continue;
      const next = Math.max(0, s - (14 + s * 0.45) * dt);
      b.vx *= next / s; b.vz *= next / s;
      b.x += b.vx * dt; b.z += b.vz * dt;
      const rail = speedIn => {
        if (info.first !== null) info.rail = true;
        if (n) info.railed.add(n);
        events.push({ hit: speedIn });
      };
      if (Math.abs(b.z) > 50 - R && Math.abs(b.x) < 93 && Math.abs(b.x) > 5 && b.z * b.vz > 0) {
        b.z = Math.sign(b.z) * (50 - R); rail(Math.abs(b.vz)); b.vz *= -0.8;
      }
      if (Math.abs(b.x) > 100 - R && Math.abs(b.z) < 43 && b.x * b.vx > 0) {
        b.x = Math.sign(b.x) * (100 - R); rail(Math.abs(b.vx)); b.vx *= -0.8;
      }
      let k = POCKETS.findIndex(p => len(b.x - p[0], b.z - p[1]) < p[2]);
      if (k < 0 && (Math.abs(b.x) > 102 || Math.abs(b.z) > 52)) {
        k = POCKETS.reduce((best, p, j) => (len(b.x - p[0], b.z - p[1]) < len(b.x - POCKETS[best][0], b.z - POCKETS[best][1]) ? j : best), 0);
      }
      if (k >= 0) {
        b.in = false; b.vx = b.vz = 0; info.potted.push(n); events.push({ pot: n });
        if (n === 8) info.pocket = k;
      }
    }
    for (let i = 0; i < 16; i++) {
      for (let j = i + 1; j < 16; j++) {
        const a = balls[i], b = balls[j];
        if (!a.in || !b.in) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = len(dx, dz);
        if (!d || d >= 2 * R) continue;
        const nx = dx / d, nz = dz / d, overlap = (2 * R - d) / 2;
        a.x -= nx * overlap; a.z -= nz * overlap; b.x += nx * overlap; b.z += nz * overlap;
        const u = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (u <= 0) continue;
        const f = u * 0.975;
        a.vx -= f * nx; a.vz -= f * nz; b.vx += f * nx; b.vz += f * nz;
        if (i === 0 && info.first === null) info.first = j;
        events.push({ hit: u });
      }
    }
  }

  return {
    balls,
    tick() {
      const events = [];
      for (let s = 0; s < SUBSTEPS; s++) substep(DT / SUBSTEPS, events);
      const moving = balls.some(b => b.vx || b.vz) && ++ticks < MAX_TICKS;
      return { moving, events };
    },
    result: () => settle(state, shot, balls, info),
  };
}

function settle(state, shot, moved, { first, potted, rail, railed, eight, pocket }) {
  const me = state.turn, them = 1 - me, shots = state.shots + 1, mine = state.group[me];
  const balls = moved.map(b => ({ x: round(b.x), z: round(b.z), in: b.in }));
  const next = { ...state, balls, group: state.group.slice(), shots, hand: false, kitchen: false, isBreak: false };
  const scratch = potted.includes(0), objects = potted.filter(n => n && n !== 8);
  let foul = scratch ? 'white ball potted' : first === null ? 'no ball was hit' : null;

  if (!foul && !state.isBreak) {
    if (eight ? first !== 8 : mine ? first === 8 || kind(first) !== mine : first === 8) foul = 'wrong ball hit first';
    else if (!potted.length && !rail) foul = 'no ball reached a cushion';
  }
  if (state.isBreak) {
    if (!potted.length && railed.size < 4) return { ...newFrame(them, `Illegal break. Re-racked for {${them}}.`), shots };
    if (potted.includes(8)) place(balls, 8, 50, 0);
  } else if (potted.includes(8)) {
    const win = eight && !foul && pocket === shot.called;
    const winner = win ? me : them;
    return { ...next, over: true, winner, note: `{${winner}} wins. ${win ? '8-ball in the called pocket.' : 'The 8 was potted illegally.'}` };
  }
  if (!state.isBreak && !foul && !mine && objects.length && new Set(objects.map(kind)).size === 1) {
    next.group[me] = kind(objects[0]);
    next.group[them] = next.group[me] === 'solids' ? 'stripes' : 'solids';
  }
  const keep = !foul && (state.isBreak ? potted.length > 0 : next.group[me] ? objects.some(n => kind(n) === next.group[me]) : objects.length > 0);
  if (!keep) next.turn = them;
  if (foul) {
    next.hand = true;
    next.kitchen = state.isBreak;
    if (scratch || next.kitchen) { balls[0].in = false; place(balls, 0, -60, 0); }
    next.note = `Foul: ${foul}. {${next.turn}} has ball in hand.`;
  } else next.note = `{${next.turn}} to shoot.`;
  if (shots >= MAX_SHOTS) return { ...next, over: true, winner: null, note: 'Shot limit reached: the frame is drawn.' };
  return next;
}

export function takeShot(state, shot) {
  if (shotError(state, shot)) return null;
  const sim = createShot(state, shot);
  while (sim.tick().moving);
  return sim.result();
}
