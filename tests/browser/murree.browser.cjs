// Murree in a real (headless, software-GL) Chromium: loads, the car and all four cameras follow the road height, reload does not leak.
// Needs a dev build served at DEV_URL that exposes window.__game / window.__view (the probe build) and playwright.
const path = require('path');
const pw = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.env.PROBE_URL || 'http://localhost:8160/';
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS ' + name + (extra ? ' ' + extra : '')); } else { fail++; console.log('FAIL ' + name + (extra ? ' ' + extra : '')); } };
// road samples (x, z, psi, y) are passed in with SPOTS='[[x,z,psi,y,label],...]'
const SPOTS = JSON.parse(process.env.SPOTS || '[]');
(async () => {
  const browser = await pw.chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  await page.goto(URL + '?touch=1&map=murree&quality=low');
  await page.waitForFunction(() => window.gripline && window.gripline.mapInfo().state === 'ready', null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => window.gripline.mapInfo());
  check('murree loads through the map runtime', info.map === 'murree' && info.state === 'ready');
  const st = await page.evaluate(() => globalThis.__murreeStats());
  check('chunks are built around the spawn', st.chunksBuilt > 4 && st.trees > 100, JSON.stringify(st));
  for (const [x, z, psi, y, label] of SPOTS) {
    await page.evaluate(([x, z, psi, y]) => { globalThis.__murreeNet.hintY = y; const g = window.__game; for (const s of [g.state, g.prev]) { s.x = x; s.z = z; s.psi = psi; s.u = 0; s.w = 0; s.r = 0; } window.__view.resetCameraMode(); window.__view.snapCamera(g.state); }, [x, z, psi, y]);
    await page.waitForTimeout(900);
    for (const mode of ['chase', 'official', 'cockpit', 'hood']) {
      const r = await page.evaluate((mode) => { const v = window.__view; while (v.cameraMode !== mode) v.cycleCamera(); return new Promise((res) => setTimeout(() => res({ cam: v.camera.position.toArray(), mode: v.cameraMode }), 700)); }, mode);
      check(`${label} ${mode}: camera finite and at road height`, r.cam.every(Number.isFinite) && r.cam[1] > y - 0.5 && r.cam[1] < y + 6, `y=${r.cam[1].toFixed(1)} road=${y.toFixed(1)}`);
    }
  }
  // minimap and full-screen map (tap to open, close button, pauses while open)
  if (process.env.CP) {
    // checkpoints: drive through the first Route A arch (CP = [x, z, psi, y] a few metres before it)
    const [cx, cz, cpsi, cy] = JSON.parse(process.env.CP);
    await page.evaluate(() => { localStorage.removeItem('gripline.murree.progress'); globalThis.__murreeProgress.done.clear(); globalThis.__murreeProgress.done.add(0); });
    await page.evaluate(([x, z, psi, y]) => { globalThis.__murreeNet.hintY = y; const g = window.__game; for (const st of [g.state, g.prev]) { st.x = x; st.z = z; st.psi = psi; st.u = 16; st.w = 0; st.r = 0; } }, [cx, cz, cpsi, cy]);
    await page.waitForTimeout(2200);
    const r1 = await page.evaluate(() => { const p = globalThis.__murreeProgress; return { done: p.done.size, route: p.route, hud: document.getElementById('cp-hud')?.innerText || '' }; });
    check('driving through an arch completes exactly one checkpoint and the HUD shows the count', r1.done === 2 && r1.route === 'a' && /Checkpoint 2 \/ \d+/.test(r1.hud), JSON.stringify(r1));
    await page.evaluate(() => window.__game.retry());
    await page.waitForTimeout(600);
    const r2 = await page.evaluate(() => { const s = window.__game.state; return { x: s.x, z: s.z, done: globalThis.__murreeProgress.done.size, saved: localStorage.getItem('gripline.murree.progress') }; });
    check('restart keeps the checkpoints and puts the car just past the last one', r2.done === 2 && Math.hypot(r2.x - cx, r2.z - cz) < 60 && /"last":1/.test(r2.saved), JSON.stringify(r2));
  }
  check('minimap is shown on Murree with a distance readout', await page.evaluate(() => { const m = document.querySelector('#minimap'); return !!m && !m.hidden && /km|m$|Finish/.test(m.querySelector('.mm-readout').textContent); }));
  await page.tap('#minimap');
  await page.waitForTimeout(600);
  const opened = await page.evaluate(() => ({ open: !document.querySelector('#map-full').hidden, paused: window.__game.paused }));
  check('tapping the minimap opens the full map and pauses', opened.open && opened.paused, JSON.stringify(opened));
  await page.mouse.move(400, 200); await page.mouse.down(); await page.mouse.move(300, 150, { steps: 4 }); await page.mouse.up();
  await page.mouse.wheel(0, -500);
  await page.waitForTimeout(300);
  await page.tap('.mf-close');
  await page.waitForTimeout(400);
  const closed = await page.evaluate(() => ({ open: !document.querySelector('#map-full').hidden, paused: window.__game.paused }));
  check('closing the map resumes the game', !closed.open && !closed.paused, JSON.stringify(closed));
  const before = await page.evaluate(() => window.gripline.mapInfo());
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.gripline.unloadMap());
    await page.evaluate(() => window.gripline.loadMap('murree'));
    await page.waitForTimeout(800);
  }
  const after = await page.evaluate(() => window.gripline.mapInfo());
  check('three unload/reload cycles complete', after.state === 'ready' && after.loads >= 4 && after.unloads >= 3, `loads ${after.loads} unloads ${after.unloads}`);
  check('no growth in tracked resources or textures after reloads', after.textures <= before.textures + 1, `textures ${before.textures}->${after.textures}, geometries ${before.geometries}->${after.geometries}`);
  await page.evaluate(() => window.gripline.unloadMap());
  const end = await page.evaluate(() => window.gripline.mapInfo());
  check('unload disposes the map', end.map === null && end.tracked === 0 && end.geometries <= 40, `geometries ${end.geometries}`);
  check('no console errors', errs.filter((e) => !/GL Driver|ReadPixels/.test(e)).length === 0, JSON.stringify(errs.slice(0, 3)));
  // wet road: Low leaves the road alone, Medium and High turn on the screen-space reflections without shader errors
  for (const [q, mode] of [['low', 'off'], ['medium', 'lite'], ['high', 'full']]) {
    const p2 = await ctx.newPage();
    const e2 = [];
    p2.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|ReadPixels/.test(m.text())) e2.push(m.text().slice(0, 200)); });
    await p2.goto(URL + `?touch=1&map=murree&quality=${q}`);
    await p2.waitForFunction(() => window.gripline && window.gripline.mapInfo().state === 'ready', null, { timeout: 90000 });
    await p2.waitForTimeout(2500);
    const wm = await p2.evaluate(() => window.__view.wet.currentMode);
    check(`wet road mode on ${q} is ${mode}`, wm === mode, wm);
    const mt = await p2.evaluate(() => window.__view.wet.motionTaps);
    check(`motion blur taps on ${q}`, mt === (q === 'low' ? 0 : q === 'medium' ? 6 : 10), mt);
    check(`no shader or console errors on ${q}`, e2.length === 0, JSON.stringify(e2.slice(0, 2)));
    await p2.close();
  }
  console.log(`murree-browser: ${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
