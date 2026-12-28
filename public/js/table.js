// 3D top-down 8-ball table. three.js is a vendored script that defines the THREE global.
import { R, POCKETS, createShot, onEight, ballsLeft, validCue } from './shared/pool.js';
import { h, toast } from './ui.js';
import { tone, soundOn, toggleSound } from './sound.js';

const COLOURS = ['#f3efe2', '#f2b90d', '#1746b5', '#c92a1e', '#5b2a86', '#e8670f', '#11713f', '#7d1f24', '#111111'];

let loading;
function loadThree() {
  return loading ||= new Promise((resolve, reject) => {
    if (window.THREE) return resolve(window.THREE);
    document.head.append(h('script', { src: '/js/vendor/three.min.js', onload: () => resolve(window.THREE),
      onerror: () => { loading = null; reject(new Error('The 3D table could not be loaded. Check your connection.')); } }));
  });
}

export const fillNames = (text, names) => text.replace(/\{([01])\}/g, (_, i) => names[i]);

export function playerCards(state, names) {
  return h('div', { class: 'players' }, [0, 1].map(i => {
    const group = state.group[i];
    return h('div', { class: !state.over && state.turn === i ? 'on' : '' }, h('b', {}, names[i]),
      group ? `${group}, ${ballsLeft(state, group) || 'on the 8'}` : 'open table');
  }));
}

export async function poolTable(container, onShot) {
  const T = await loadThree();
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); }
  catch { throw new Error('This browser cannot draw the 3D table (WebGL is off).'); }

  const stage = h('div', { class: 'stage', tabindex: 0,
    'aria-label': '8-ball table. Left and right arrows aim, up and down set power, Enter shoots, keys 1 to 6 call a pocket.' });
  const fill = h('div', { class: 'fill' });
  const label = h('span', {}, 'Pull down to shoot');
  const bar = h('div', { class: 'powerbar', role: 'slider', tabindex: 0, 'aria-label': 'Power: drag down and release to shoot',
    'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, fill, label);
  const sound = h('button', { type: 'button', class: 'btn alt', onclick: () => { toggleSound(); sound.textContent = soundOn() ? 'Sound on' : 'Sound off'; } },
    soundOn() ? 'Sound on' : 'Sound off');
  const help = h('p', { class: 'muted' });
  container.replaceChildren(h('div', { class: 'pool' }, bar, stage), help, h('div', { class: 'row' }, sound));

  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  stage.append(renderer.domElement);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(35, 1, 1, 2000);
  scene.add(new T.HemisphereLight(0xffffff, 0x223038, 0.75));
  const sun = new T.DirectionalLight(0xfff2da, 0.6);
  sun.position.set(-30, 150, 40); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130 });
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun);

  const material = (color, extra) => new T.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  const add = (geometry, mat, x, y, z) => {
    const mesh = new T.Mesh(geometry, mat);
    mesh.position.set(x, y, z); mesh.receiveShadow = true; scene.add(mesh);
    return mesh;
  };
  add(new T.BoxGeometry(212, 4, 112), material(0x147a5c), 0, -2, 0);
  const wood = material(0x56291a, { roughness: 0.45 }), cushion = material(0x0f5f48);
  for (const s of [-1, 1]) {
    add(new T.BoxGeometry(230, 9, 9), wood, 0, 1, s * 60);
    add(new T.BoxGeometry(9, 9, 111), wood, s * 110.5, 1, 0);
    for (const t of [-1, 1]) add(new T.BoxGeometry(87, 5, 3), cushion, t * 49.5, 2, s * 51.5);
    add(new T.BoxGeometry(3, 5, 85), cushion, s * 101.5, 2, 0);
  }
  for (const p of POCKETS) add(new T.CylinderGeometry(p[2], p[2], 1, 32), new T.MeshBasicMaterial({ color: 0x05080a }), p[0], 0.2, p[1]);
  add(new T.BoxGeometry(0.5, 0.1, 100), material(0x8fc7b4), -50, 0.05, 0);
  const callRing = add(new T.TorusGeometry(8, 0.8, 8, 40), new T.MeshBasicMaterial({ color: 0xffd257 }), 0, 6, 0);
  callRing.rotation.x = Math.PI / 2;

  function texture(n) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    const g = canvas.getContext('2d'), colour = COLOURS[n > 8 ? n - 8 : n];
    g.fillStyle = n > 8 ? COLOURS[0] : colour; g.fillRect(0, 0, 256, 128);
    if (n > 8) { g.fillStyle = colour; g.fillRect(0, 30, 256, 68); }
    for (const x of [64, 192]) {
      g.fillStyle = n ? '#fff' : '#c92a1e';
      g.beginPath(); g.arc(x, 64, n ? 21 : 6, 0, 7); g.fill();
      if (n) { g.fillStyle = '#111'; g.font = 'bold 27px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, x, 66); }
    }
    return new T.CanvasTexture(canvas);
  }
  const ballShape = new T.SphereGeometry(R, 32, 24);
  const meshes = Array.from({ length: 16 }, (_, n) => {
    const mesh = add(ballShape, material(0xffffff, { map: texture(n), roughness: 0.2 }), 0, R, 0);
    mesh.castShadow = true; mesh.rotation.x = -Math.PI / 2;
    return mesh;
  });
  const stick = new T.Group();
  for (const [top, bottom, length, colour, x] of [[0.9, 0.7, 55, 0xd9b274, -28.5], [1.3, 0.9, 30, 0x3a1c10, -71], [0.7, 0.7, 1.2, 0x3a78c2, -0.4]]) {
    const rod = new T.Mesh(new T.CylinderGeometry(top, bottom, length, 16), material(colour, { roughness: 0.4 }));
    rod.rotation.z = -Math.PI / 2; rod.position.x = x; rod.castShadow = true;
    stick.add(rod);
  }
  scene.add(stick);
  const line = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0xffffff }));
  scene.add(line);
  const ghost = add(new T.TorusGeometry(R, 0.25, 8, 32), new T.MeshBasicMaterial({ color: 0xffffff }), 0, R, 0);
  ghost.rotation.x = Math.PI / 2;

  let state = null, interactive = false, animating = false, aim = 0, power = 0, called = null, cue = null, lastHit = 0, frameId = 0;
  const ready = () => interactive && !animating && state && !state.over;
  const cuePoint = () => cue || state.balls[0];

  function showBalls(balls) {
    balls.forEach((b, n) => { meshes[n].visible = b.in; meshes[n].position.set(b.x, R, b.z); });
  }
  const setPower = p => { power = p; fill.style.height = `${p * 100}%`;
    label.textContent = p ? `Power ${Math.round(p * 100)}%` : 'Pull down to shoot'; bar.setAttribute('aria-valuenow', Math.round(p * 100)); };
  function setHelp() {
    help.textContent = !ready() ? ''
      : onEight(state) && called === null ? 'Tap a pocket to call it for the 8-ball.'
      : `${state.hand ? 'Drag the white ball to place it. ' : ''}Touch the table to aim, then pull the power bar down and let go.`;
  }

  function shoot() {
    if (!ready()) return;
    if (power < 0.03) return;
    if (onEight(state) && called === null) return toast('Call a pocket first');
    const shot = { aim, power };
    if (cue) shot.cue = { x: cue.x, z: cue.z };
    if (onEight(state)) shot.called = called;
    // Locked until the next render, so one stroke cannot be sent twice.
    interactive = false; setHelp();
    onShot(shot);
  }

  // ----- aiming and ball in hand -----
  const ray = new T.Raycaster(), plane = new T.Plane(new T.Vector3(0, 1, 0), -R);
  function at(event) {
    const r = renderer.domElement.getBoundingClientRect(), point = new T.Vector3();
    ray.setFromCamera({ x: (event.clientX - r.left) / r.width * 2 - 1, y: 1 - (event.clientY - r.top) / r.height * 2 }, camera);
    ray.ray.intersectPlane(plane, point);
    return point;
  }
  let mode = null;
  function drag(event) {
    if (!mode || !ready()) return;
    const v = at(event);
    if (mode === 'aim') {
      const p = cuePoint();
      aim = Math.atan2(v.z - p.z, v.x - p.x);
      return;
    }
    const next = { x: Math.max(-100 + R, Math.min(state.kitchen ? -50 : 100 - R, v.x)), z: Math.max(-50 + R, Math.min(50 - R, v.z)) };
    if (validCue(state, next)) cue = next;
  }
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', event => {
    if (!ready()) return;
    canvas.setPointerCapture(event.pointerId);
    const v = at(event), p = cuePoint();
    const pocket = POCKETS.findIndex(q => Math.hypot(v.x - q[0], v.z - q[1]) < 12);
    if (onEight(state) && pocket >= 0) { called = pocket; mode = null; return setHelp(); }
    mode = state.hand && Math.hypot(v.x - p.x, v.z - p.z) < R * 4 ? 'move' : 'aim';
    drag(event);
  });
  canvas.addEventListener('pointermove', drag);
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { mode = null; });

  // ----- drag power bar -----
  let startY = null, range = 1;
  const release = () => { startY = null; setPower(0); };
  bar.addEventListener('pointerdown', event => { if (!ready()) return; bar.setPointerCapture(event.pointerId); startY = event.clientY;
    // Full power is a short pull, and always reachable before the finger leaves the screen.
    range = Math.max(60, Math.min(220, bar.clientHeight * 0.6, innerHeight - startY - 16));
  });
  bar.addEventListener('pointermove', event => {
    if (startY !== null) setPower(Math.max(0, Math.min(1, (event.clientY - startY) / range)));
  });
  bar.addEventListener('pointerup', () => { if (startY !== null) shoot(); release(); });
  bar.addEventListener('pointercancel', release);

  function key(event) {
    if (!ready()) return;
    const k = event.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') aim += (k === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 0.002 : 0.015);
    else if (k === 'ArrowUp' || k === 'ArrowDown') setPower(Math.max(0, Math.min(1, power + (k === 'ArrowDown' ? 0.05 : -0.05))));
    else if (k === 'Enter' || k === ' ') { shoot(); setPower(0); }
    else if (k >= '1' && k <= '6' && onEight(state)) { called = Number(k) - 1; setHelp(); }
    else return;
    aim = Math.atan2(Math.sin(aim), Math.cos(aim));
    event.preventDefault();
  }
  stage.addEventListener('keydown', key);
  bar.addEventListener('keydown', key);

  // ----- camera and drawing -----
  function size() {
    const w = stage.clientWidth, height = stage.clientHeight;
    if (!w || !height) return;
    const a = w / height, tall = a < 1, d = Math.max(tall ? 124 : 71, (tall ? 71 : 124) / a) / 0.315;
    renderer.setSize(w, height);
    camera.aspect = a;
    camera.up.set(tall ? 1 : 0, 0, tall ? 0 : -1);
    camera.position.set(tall ? -d * 0.18 : 0, d, tall ? 0 : d * 0.18);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(size).observe(stage);

  function guide() {
    const show = !!state && !animating && !state.over && state.balls[0].in;
    stick.visible = line.visible = ghost.visible = show;
    callRing.visible = !!state && !state.over && called !== null;
    if (callRing.visible) callRing.position.set(POCKETS[called][0], 6, POCKETS[called][1]);
    if (!show) return;
    const p = cuePoint(), dx = Math.cos(aim), dz = Math.sin(aim);
    meshes[0].position.set(p.x, R, p.z);
    let t = Math.min(Math.abs(((dx > 0 ? 100 - R : R - 100) - p.x) / (dx || 1e-6)), Math.abs(((dz > 0 ? 50 - R : R - 50) - p.z) / (dz || 1e-6)));
    let target = null;
    state.balls.forEach((b, n) => {
      if (!n || !b.in) return;
      const x = b.x - p.x, z = b.z - p.z, m = x * dx + z * dz, q = 4 * R * R - (x * x + z * z - m * m);
      if (m > 0 && q > 0 && m - Math.sqrt(q) < t) { t = m - Math.sqrt(q); target = b; }
    });
    const contact = new T.Vector3(p.x + dx * t, R, p.z + dz * t), points = [new T.Vector3(p.x, R, p.z), contact];
    ghost.position.copy(contact);
    if (target) {
      const o = new T.Vector3(target.x, R, target.z);
      points.push(o.clone(), o.clone().add(o.clone().sub(contact).setLength(14)));
    }
    line.geometry.setFromPoints(points);
    const back = R + 1 + power * 25;
    stick.position.set(p.x - dx * back, R + 1.5, p.z - dz * back);
    stick.rotation.set(0, -aim, 0);
  }

  let sim = null, done = null, owed = 0, previous = performance.now();
  const axis = new T.Vector3();
  function play(events) {
    for (const e of events) {
      if (e.pot !== undefined) tone(e.pot === 0 ? 180 : 420, 0.18, 0.06);
      else if (e.hit > 8 && performance.now() - lastHit > 34) {
        lastHit = performance.now();
        tone(150 + Math.min(220, e.hit), 0.05, Math.min(0.05, e.hit / 3000));
      }
    }
  }
  function loop(now) {
    if (!stage.isConnected) return renderer.dispose();
    frameId = requestAnimationFrame(loop);
    owed = sim ? Math.min(owed + now - previous, 250) : 0;
    previous = now;
    while (sim && owed >= 1000 / 60) {
      owed -= 1000 / 60;
      const t = sim.tick();
      for (let n = 0; n < 16; n++) {
        const b = sim.balls[n], speed = Math.hypot(b.vx, b.vz);
        if (speed) meshes[n].rotateOnWorldAxis(axis.set(b.vz / speed, 0, -b.vx / speed), speed / 60 / R);
      }
      showBalls(sim.balls);
      play(t.events);
      if (!t.moving) { const finish = done; const result = sim.result(); sim = done = null; animating = false; finish(result); }
    }
    guide();
    renderer.render(scene, camera);
  }
  size();
  frameId = requestAnimationFrame(loop);

  return {
    render(next, canPlay) {
      const newTurn = next !== state && JSON.stringify(next) !== JSON.stringify(state);
      state = next; interactive = canPlay;
      if (newTurn) { cue = null; called = null; setPower(0); }
      if (!animating) showBalls(state.balls);
      setHelp();
    },
    // Resolves with the new state when every ball has stopped. Runs at 60 ticks a second on any screen.
    animate(from, shot) {
      state = from; animating = true; cue = null; setPower(0); setHelp();
      showBalls(from.balls);
      return new Promise(resolve => { done = resolve; sim = createShot(from, shot); });
    },
    destroy() { cancelAnimationFrame(frameId); renderer.dispose(); },
  };
}
