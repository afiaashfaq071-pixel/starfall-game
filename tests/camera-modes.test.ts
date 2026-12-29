import { CAMERA_MODES, type CameraMode, CAMERA_TRANSITION_S, CameraRig, COCKPIT_POSE, DEFAULT_CAMERA, HOOD_POSE, nextCameraMode, OFFICIAL_CAMERA } from '../src/game/camera-rig';
import { isCameraKey, isTypingTarget } from '../src/input/camera-key';
import { FINISH_LINE_Z, ROAD_LENGTH, ROAD_WIDTH, SPAWN_Z, START_LINE_Z, TEST_AREA, collideRoadBox, markerPosts, treeLayout } from '../src/game/test-road';
import { Game, type GameInput } from '../src/game/game';
import { inBand, ok, run, test } from './harness';

const settle = (c: CameraRig, n: number, px = 0, pz = 0, psi = 0, u = 0, w = 0): void => {
  for (let i = 0; i < n; i++) c.update(1 / 60, px, pz, psi, u, w);
};

test('CAM there are exactly four modes in the required order, and no drone', () => {
  ok(CAMERA_MODES.join(',') === 'chase,official,cockpit,hood', CAMERA_MODES.join(','));
  let m: CameraMode = CAMERA_MODES[0];
  const seq: CameraMode[] = [m];
  for (let i = 0; i < 4; i++) seq.push((m = nextCameraMode(m)));
  ok(seq.join(',') === 'chase,official,cockpit,hood,chase', seq.join(','));
});

test('CAM a new rig starts in chase and the chase camera is unchanged', () => {
  const c = new CameraRig();
  ok(c.mode === 'chase', 'default');
  c.snap(0, 0, 0);
  settle(c, 30);
  inBand('chase distance', Math.hypot(c.x, c.z), 6.9, 7.1);
  inBand('chase height', c.y, 2.79, 2.81);
  ok(c.near === 0, 'chase keeps the map near plane');
});

test('CAM official is closer than chase and stays behind the car', () => {
  const c = new CameraRig();
  c.snap(10, 20, 0.7);
  c.setMode('official');
  settle(c, 60, 10, 20, 0.7);
  const d = Math.hypot(c.x - 10, c.z - 20);
  inBand('official distance', d, OFFICIAL_CAMERA.back - 0.05, OFFICIAL_CAMERA.back + 0.05);
  ok(d < DEFAULT_CAMERA.back - 1.5, 'closer than chase');
  inBand('official height', c.y, OFFICIAL_CAMERA.up - 0.01, OFFICIAL_CAMERA.up + 0.01);
  const behind = (c.x - 10) * Math.sin(0.7) + (c.z - 20) * Math.cos(0.7);
  ok(behind < -4, `behind the car (${behind})`);
});

test('CAM cockpit and hood are fixed to the car: same offset in the car frame at any heading, looking along the car', () => {
  for (const mode of ['cockpit', 'hood'] as const) {
    const pose = mode === 'cockpit' ? COCKPIT_POSE : HOOD_POSE;
    for (const psi of [0, 1.1, -2.4, 3.0]) {
      const c = new CameraRig();
      c.carScale = 1.12;
      c.snap(5, -7, psi);
      c.setMode(mode);
      settle(c, 60, 5, -7, psi, 20, 0);
      const dx = c.x - 5;
      const dz = c.z + 7;
      const fwd = dx * Math.sin(psi) + dz * Math.cos(psi);
      const left = dx * Math.cos(psi) - dz * Math.sin(psi);
      inBand(`${mode} forward`, fwd, pose.forward * 1.12 - 0.001, pose.forward * 1.12 + 0.001);
      inBand(`${mode} left`, left, pose.left * 1.12 - 0.001, pose.left * 1.12 + 0.001);
      inBand(`${mode} height`, c.y, pose.up * 1.12 - 0.001, pose.up * 1.12 + 0.001);
      const lf = (c.lookX - c.x) * Math.sin(psi) + (c.lookZ - c.z) * Math.cos(psi);
      ok(lf > 20, 'looks forward along the car');
      ok(c.near > 0 && c.near < 0.3, 'close near plane inside the car');
    }
  }
});

test('CAM a camera switch eases: no position jump, finishes in the transition time, car untouched', () => {
  const c = new CameraRig();
  c.snap(0, 0, 0);
  settle(c, 30, 0, 30, 0, 25, 0);
  let pz = 30;
  const before = { x: c.x, y: c.y, z: c.z };
  c.setMode('cockpit');
  ok(c.transitioning, 'transitioning');
  let maxStep = 0;
  let px = before.x;
  let py = before.y;
  let pzc = before.z;
  const steps = Math.ceil(CAMERA_TRANSITION_S * 60) + 2;
  for (let i = 0; i < steps; i++) {
    pz += 25 / 60;
    c.update(1 / 60, 0, pz, 0, 25, 0);
    maxStep = Math.max(maxStep, Math.hypot(c.x - px, c.y - py, c.z - pzc));
    px = c.x;
    py = c.y;
    pzc = c.z;
  }
  ok(!c.transitioning, 'finished');
  // the car moves 0.42 m per frame; the camera may add at most a few metres of catch-up in one frame, never a jump
  ok(maxStep < 1.2, `max step ${maxStep}`);
});

test('CAM cycling through every mode while driving never produces a non-finite pose', () => {
  const c = new CameraRig();
  c.snap(0, 0, 0);
  let m: CameraMode = c.mode;
  for (let i = 0; i < 40; i++) {
    if (i % 7 === 0) c.setMode((m = nextCameraMode(m)));
    c.update(1 / 30, i, i * 2, i * 0.1, 30, 5);
    for (const v of [c.x, c.y, c.z, c.lookX, c.lookY, c.lookZ, c.fov, c.near]) ok(Number.isFinite(v), `non-finite in ${c.mode}`);
  }
});

test('CAM reset returns to chase with no transition; snap ends a transition', () => {
  const c = new CameraRig();
  c.setMode('hood');
  c.reset();
  ok(c.mode === 'chase' && !c.transitioning, 'reset');
  c.setMode('cockpit');
  c.snap(0, 0, 0);
  ok(!c.transitioning, 'snap');
});

test('CAM drifting does not move the cockpit camera off the car', () => {
  const c = new CameraRig();
  c.carScale = 1;
  c.snap(0, 0, 0);
  c.setMode('cockpit');
  settle(c, 40);
  // heading 0.5 rad but the car travels sideways: chase would swing toward the travel direction, cockpit must follow the heading
  settle(c, 30, 3, 4, 0.5, 15, -12);
  const lf = (c.lookX - c.x) * Math.sin(0.5) + (c.lookZ - c.z) * Math.cos(0.5);
  ok(lf > 29, `cockpit looks along the heading (${lf})`);
});

test('KEY C: first press only, no modifiers, never while typing', () => {
  const base = { code: 'KeyC', repeat: false, ctrlKey: false, metaKey: false, altKey: false, target: { tagName: 'DIV' } };
  ok(isCameraKey(base), 'plain C');
  ok(!isCameraKey({ ...base, repeat: true }), 'auto-repeat');
  ok(!isCameraKey({ ...base, ctrlKey: true }), 'ctrl+C');
  ok(!isCameraKey({ ...base, metaKey: true }), 'cmd+C');
  ok(!isCameraKey({ ...base, code: 'KeyV' }), 'other key');
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) ok(!isCameraKey({ ...base, target: { tagName: tag } }), tag);
  ok(!isCameraKey({ ...base, target: { tagName: 'DIV', isContentEditable: true } }), 'contenteditable');
  ok(!isTypingTarget(null) && isCameraKey({ ...base, target: null }), 'no target');
});

test('ROAD geometry: about 2 km straight, wide, trees on both sides, nothing on the road, start and end areas', () => {
  ok(ROAD_LENGTH === 2000 && ROAD_WIDTH >= 12, 'size');
  ok(SPAWN_Z < START_LINE_Z && START_LINE_Z > 0 && FINISH_LINE_Z < ROAD_LENGTH && FINISH_LINE_Z - START_LINE_Z > 1900, 'start and finish');
  const trees = treeLayout();
  const left = trees.filter((t) => t.x < 0).length;
  const right = trees.filter((t) => t.x > 0).length;
  ok(left > 100 && right > 100 && Math.abs(left - right) < 30, `trees ${left}/${right}`);
  ok(trees.every((t) => Math.abs(t.x) > ROAD_WIDTH / 2 + 3 && Math.abs(t.x) < TEST_AREA.maxX - 1), 'trees clear of the road, inside the barriers');
  ok(trees.every((t) => t.z > TEST_AREA.minZ && t.z < TEST_AREA.maxZ), 'trees inside the area');
  ok(JSON.stringify(treeLayout()) === JSON.stringify(trees), 'deterministic');
  ok(trees.length < 600, `lightweight (${trees.length} trees)`);
  const posts = markerPosts();
  ok(posts.length >= 18 && posts.every((z, i) => i === 0 || z - posts[i - 1] === 100), 'markers every 100 m');
});

test('ROAD the car cannot leave the test area, and a bounce keeps speed finite', () => {
  const g = new Game(0);
  const idle: GameInput = { steer: 0, throttle: 1, brake: 0, handbrake: false, resetPressed: false, pausePressed: false } as GameInput;
  const s = g.state;
  s.x = 0;
  s.z = SPAWN_Z;
  s.psi = 0;
  g.setWorld({ spawn: { x: 0, z: SPAWN_Z, psi: 0 }, ground: { sample: (_x: number, _z: number, out: unknown) => out }, collision: { bounds: TEST_AREA, resolveVehicle: collideRoadBox } } as never, false);
  for (let i = 0; i < 60 * 90; i++) g.update(1 / 60, idle);
  ok(g.state.z <= TEST_AREA.maxZ && g.state.z > ROAD_LENGTH - 100, `stopped at the far end (z ${g.state.z.toFixed(0)})`);
  ok(Number.isFinite(g.state.u) && Math.abs(g.state.x) <= TEST_AREA.maxX, 'finite and inside');
  const s2 = { ...g.state, x: 30, z: 500, psi: 1.2, u: 20, w: 0, r: 0 };
  ok(collideRoadBox(s2 as never) && s2.x <= TEST_AREA.maxX, 'side wall pushes back');
});

void run();
