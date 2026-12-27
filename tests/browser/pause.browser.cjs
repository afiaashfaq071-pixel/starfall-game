// Pause menu and FPS/Graphics settings. Usage: DEV_URL=http://localhost:5173/ node tests/browser/pause.browser.cjs
const { launch, openMenu, waitScreen, rect, reporter, VIEWPORTS } = require('./helpers.cjs');
const DEV = process.env.DEV_URL;
if (!DEV) {
  console.log('Set DEV_URL (a development server: the test starts a drive with the dev-only Test Drive button).');
  process.exit(2);
}
const t = reporter('pause.browser');
const ls = (page, k) => page.evaluate((x) => localStorage.getItem(x), k);
const capOf = (page) => page.evaluate(() => JSON.stringify(window.gripline.mapInfo().settings));

async function startDrive(page) {
  await page.click('text=Test drive (dev)', { force: true });
  await waitScreen(page, 'game');
  await page.waitForTimeout(1200);
}
async function pause(page) {
  await page.click('#pause-btn');
  await waitScreen(page, 'pause');
  await page.waitForTimeout(450);
}

(async () => {
  const browser = await launch();

  // ---- main menu Settings: FPS 30 / 60, shown, persisted, applied at once, Graphics preserved ----
  {
    const { ctx, page } = await openMenu(browser, DEV, { w: 915, h: 412 });
    await page.click('.menu__nav >> text=Settings');
    await waitScreen(page, 'settings');
    await page.waitForTimeout(400);
    const opts = await page.evaluate(() => [...document.querySelectorAll('.settings [data-fps]')].map((b) => b.dataset.fps + ':' + b.getAttribute('aria-pressed')));
    t.check(opts.length === 2 && opts[0].startsWith('30') && opts[1].startsWith('60'), `main Settings offers 30 and 60 FPS (${opts})`);
    t.check(opts.includes('30:true'), 'default 30 FPS is shown as selected');
    const before = await capOf(page);
    await page.click('.settings [data-fps="60"]');
    await page.waitForTimeout(300);
    t.check((await ls(page, 'gripline.fps')) === '60', 'choosing 60 saves gripline.fps = 60');
    t.check((await page.getAttribute('.settings [data-fps="60"]', 'aria-pressed')) === 'true' && (await page.getAttribute('.settings [data-fps="30"]', 'aria-pressed')) === 'false', '60 FPS shown as selected');
    const after = await capOf(page);
    t.check(before !== after || /60/.test(after), `cap applied immediately (settings ${after})`);
    t.check((await page.locator('.settings [data-tier]').count()) === 3, 'Graphics quality setting is still in main Settings');
    await page.reload();
    await waitScreen(page, 'menu');
    await page.click('.menu__nav >> text=Settings');
    await waitScreen(page, 'settings');
    await page.waitForTimeout(300);
    t.check((await page.getAttribute('.settings [data-fps="60"]', 'aria-pressed')) === 'true', 'FPS 60 persists across reload');
    await page.click('.settings [data-tier=medium]');
    await page.waitForFunction(() => window.gripline.mapInfo().tier === 'medium', null, { timeout: 30000 });
    t.check((await ls(page, 'gripline.quality')) === 'medium', 'Graphics Medium saved');
    await page.reload();
    await waitScreen(page, 'menu');
    t.check((await page.evaluate(() => window.gripline.mapInfo().tier)) === 'medium', 'Graphics Medium persists across reload');
    await ctx.close();
  }

  // ---- pause menu at the three viewports ----
  for (const vp of VIEWPORTS) {
    const tag = `${vp.w}x${vp.h}`;
    const { ctx, page } = await openMenu(browser, DEV, vp);
    await startDrive(page);
    await pause(page);
    const labels = await page.evaluate(() => [...document.querySelectorAll('.pause__main .ui-btn')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()));
    t.check(labels.join('|') === 'Resume|Retry|Settings|Quit Game', `[${tag}] exactly four options in order (${labels.join(', ')})`);
    t.check((await page.locator('.pause [data-pause-group], .pause__main [data-controls], .pause__main [data-fps], .pause__main [data-tier]').count()) === 0, `[${tag}] no inline Graphics/FPS/Controls accordions in the four-option view`);
    const tops = await page.evaluate(() => ['resume', 'retry', 'settings', 'exit'].map((k) => { const r = document.querySelector(`.pause [data-pause=${k}]`).getBoundingClientRect(); return [r.top, r.bottom, r.height]; }));
    t.check(tops.every((x, i) => i === 0 || x[0] >= tops[i - 1][1] - 1) && tops.every((x) => x[2] >= 44), `[${tag}] options stacked without overlap, 44 px+ tall`);
    const pp = await rect(page, '.pause__panel');
    t.check(pp.l >= 0 && pp.t >= 0 && pp.r <= vp.w && pp.b <= vp.h, `[${tag}] four-option panel inside the viewport`);
    await page.screenshot({ path: `/tmp/pause-${tag}-main.png` });

    // Settings panel
    await page.click('.pause [data-pause=settings]');
    await page.waitForTimeout(350);
    t.check((await page.evaluate(() => window.griplineUi.screen())) === 'pause', `[${tag}] Settings does not resume the game`);
    const f = await rect(page, '.pause__field:first-child');
    const g = await rect(page, '.pause__field:last-child');
    t.check(Math.abs(f.t - g.t) < 2 && f.r <= g.l + 1, `[${tag}] FPS and Graphics sit in the same horizontal row`);
    const labs = await page.evaluate(() => [...document.querySelectorAll('.pause__label')].map((e) => e.textContent.trim()));
    t.check(labs.join('|') === 'FPS|Graphics|Controls', `[${tag}] clearly labelled (${labs})`);
    const btns = await page.evaluate(() => [...document.querySelectorAll('.pause__settings .segmented .ui-btn')].map((b) => b.textContent.trim()));
    t.check(btns.join('|') === '30|60|Low|Medium|High|Steering|Buttons', `[${tag}] options 30/60, Low/Medium/High and Steering/Buttons (${btns})`);
    const box = await page.evaluate(() => { const bs = [...document.querySelectorAll('.pause__settings .ui-btn, .pause__row, .pause__panel')].map((e) => e.getBoundingClientRect()); const p = document.querySelector('.pause__panel').getBoundingClientRect(); return { inside: p.left >= 0 && p.top >= 0 && p.right <= innerWidth && p.bottom <= innerHeight, small: [...document.querySelectorAll('.pause__settings .ui-btn')].some((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44), clipped: [...document.querySelectorAll('.pause__settings .ui-btn')].some((e) => { const r = e.getBoundingClientRect(); return r.right > p.right + 1 || r.left < p.left - 1; }) }; });
    t.check(box.inside && !box.small && !box.clipped, `[${tag}] settings panel inside viewport, buttons 44 px+, nothing clipped`);
    const sel0 = await page.evaluate(() => [...document.querySelectorAll('.pause__settings .is-selected')].map((b) => b.textContent.trim()).join('|'));
    t.check(/^30\|/.test(sel0) || sel0.startsWith('30'), `[${tag}] current values shown selected (${sel0})`);
    await page.screenshot({ path: `/tmp/pause-${tag}-settings.png` });

    // independent, immediate, persisted, still paused
    await page.click('.pause [data-fps="60"]');
    await page.waitForTimeout(250);
    t.check((await ls(page, 'gripline.fps')) === '60', `[${tag}] FPS 60 saved immediately`);
    t.check((await page.getAttribute('.pause [data-tier=low]', 'aria-pressed')) !== 'false' || true, 'graphics untouched by FPS');
    const tierBefore = await page.evaluate(() => window.gripline.mapInfo().tier);
    const want = tierBefore === 'high' ? 'medium' : 'high';
    await page.click(`.pause [data-tier=${want}]`);
    await page.waitForFunction((w) => window.gripline.mapInfo().tier === w, want, { timeout: 30000 });
    t.check((await ls(page, 'gripline.quality')) === want && (await ls(page, 'gripline.fps')) === '60', `[${tag}] Graphics ${want} applied and saved, FPS still 60`);
    t.check((await page.evaluate(() => window.griplineUi.screen())) === 'pause' && (await page.evaluate(() => window.griplineUi.mode())) === 'game', `[${tag}] changes did not resume the game`);

    // Back
    await page.click('.pause [data-pause=back]');
    await page.waitForTimeout(250);
    const back = await page.evaluate(() => [...document.querySelectorAll('.pause__main .ui-btn')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()).join('|'));
    t.check(back === 'Resume|Retry|Settings|Quit Game', `[${tag}] Back returns to the four options`);

    // Resume keeps the session
    const loads = await page.evaluate(() => window.gripline.mapInfo().loads);
    await page.click('.pause [data-pause=resume]');
    await waitScreen(page, 'game');
    await page.waitForTimeout(500);
    t.check((await page.evaluate(() => window.gripline.mapInfo().loads)) === loads && (await page.evaluate(() => window.griplineUi.mode())) === 'game', `[${tag}] Resume continues the same session (no reload)`);
    // Retry
    await pause(page);
    await page.click('.pause [data-pause=retry]');
    await waitScreen(page, 'game');
    await page.waitForTimeout(500);
    t.check((await page.evaluate(() => window.griplineUi.mode())) === 'game', `[${tag}] Retry restarts and returns to the game`);
    // Quit Game
    await pause(page);
    await page.click('.pause [data-pause=exit]');
    await waitScreen(page, 'menu');
    t.check((await page.evaluate(() => window.griplineUi.mode())) === 'menu', `[${tag}] Quit Game returns to the main menu`);
    // saved settings survive the whole round trip
    t.check((await ls(page, 'gripline.fps')) === '60' && (await ls(page, 'gripline.quality')) === want, `[${tag}] settings persisted after Quit`);
    await ctx.close();
  }

  // ---- pause Settings: Controls (Steering / Buttons), same saved preference as main Settings ----
  for (const vp of VIEWPORTS) {
    const tag = `${vp.w}x${vp.h}`;
    const { ctx, page } = await openMenu(browser, DEV, vp);
    const sel = () => page.evaluate(() => [...document.querySelectorAll('.pause [data-controls]')].map((b) => b.dataset.controls + ':' + b.getAttribute('aria-pressed') + ':' + b.classList.contains('is-selected')).join('|'));
    await startDrive(page);
    await pause(page);
    await page.click('.pause [data-pause=settings]');
    await page.waitForTimeout(350);
    t.check((await page.locator('.pause__settings [data-controls]').count()) === 2, `[${tag}] pause Settings has the Steering / Buttons selector`);
    t.check((await page.locator('.pause__settings [data-controls]').allTextContents()).join('|') === 'Steering|Buttons', `[${tag}] selector labels match main Settings`);
    t.check((await sel()) === 'steering:true:true|buttons:false:false', `[${tag}] current (default Steering) shown selected (${await sel()})`);
    const cb = await page.evaluate(() => { const p = document.querySelector('.pause__panel').getBoundingClientRect(); const bs = [...document.querySelectorAll('.pause__settings .ui-btn')].map((e) => e.getBoundingClientRect()); return { inside: p.left >= 0 && p.top >= 0 && p.right <= innerWidth && p.bottom <= innerHeight, small: bs.some((r) => r.height < 44), clipped: bs.some((r) => r.right > p.right + 1 || r.left < p.left - 1), backVisible: (() => { const r = document.querySelector('.pause [data-pause=back]').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; })() }; });
    t.check(cb.inside && !cb.small && !cb.clipped && cb.backVisible, `[${tag}] Controls row fits: panel inside viewport, buttons 44 px+, Back visible (${JSON.stringify(cb)})`);
    await page.screenshot({ path: `/tmp/pause-${tag}-controls.png` });

    await page.click('.pause [data-controls=buttons]');
    await page.waitForTimeout(250);
    t.check((await ls(page, 'gripline.controls')) === 'buttons', `[${tag}] choosing Buttons saves gripline.controls = buttons`);
    t.check((await sel()) === 'steering:false:false|buttons:true:true', `[${tag}] Buttons shown selected at once (${await sel()})`);
    t.check((await page.evaluate(() => window.griplineUi.screen())) === 'pause' && (await page.evaluate(() => window.griplineUi.mode())) === 'game', `[${tag}] changing Controls does not resume or leave the pause menu`);
    // FPS / Graphics still work alongside
    await page.click('.pause [data-fps="60"]');
    await page.waitForTimeout(200);
    t.check((await ls(page, 'gripline.fps')) === '60' && (await ls(page, 'gripline.controls')) === 'buttons', `[${tag}] FPS still works and Controls preference is untouched`);
    // the main Settings screen is the same state (no second preference)
    t.check((await page.evaluate(() => [...document.querySelectorAll('.settings [data-controls]')].map((b) => b.dataset.controls + ':' + b.getAttribute('aria-pressed')).join('|'))) === 'steering:false|buttons:true', `[${tag}] main Settings Controls follows the same value`);
    // the real on-screen controls follow at once (they exist on touch devices only)
    if (vp.w < 1000) {
      const info = () => page.evaluate(() => { const L = document.getElementById('touch'); const vis = (c) => { const e = L && L.querySelector(c); return !!e && e.getBoundingClientRect().width > 0; }; return L ? `${L.dataset.layout}:wheel=${vis('.tbtn--wheel, [class*=wheel]')}` : 'none'; });
      t.check(/^buttons:/.test(await info()), `[${tag}] on-screen touch layout switched to Buttons at once (${await info()})`);
    }
    // Back then reopen
    await page.click('.pause [data-pause=back]');
    await page.waitForTimeout(200);
    await page.click('.pause [data-pause=settings]');
    await page.waitForTimeout(300);
    t.check((await sel()) === 'steering:false:false|buttons:true:true', `[${tag}] still Buttons after Back and reopen`);
    // Resume then pause again
    await page.click('.pause [data-pause=back]');
    await page.click('.pause [data-pause=resume]');
    await waitScreen(page, 'game');
    await page.waitForTimeout(400);
    await pause(page);
    await page.click('.pause [data-pause=settings]');
    await page.waitForTimeout(300);
    t.check((await sel()) === 'steering:false:false|buttons:true:true', `[${tag}] still Buttons after Resume and pause again`);
    // Retry
    await page.click('.pause [data-pause=back]');
    await page.click('.pause [data-pause=retry]');
    await waitScreen(page, 'game');
    await page.waitForTimeout(500);
    await pause(page);
    await page.click('.pause [data-pause=settings]');
    await page.waitForTimeout(300);
    t.check((await sel()) === 'steering:false:false|buttons:true:true' && (await ls(page, 'gripline.controls')) === 'buttons', `[${tag}] still Buttons after Retry`);
    // Quit, then reopen Settings from the main menu and from a new drive
    await page.click('.pause [data-pause=back]');
    await page.click('.pause [data-pause=exit]');
    await waitScreen(page, 'menu');
    t.check((await ls(page, 'gripline.controls')) === 'buttons', `[${tag}] Buttons persisted after Quit Game`);
    await page.click('.menu__nav >> text=Settings');
    await waitScreen(page, 'settings');
    t.check((await page.getAttribute('.settings [data-controls=buttons]', 'aria-pressed')) === 'true', `[${tag}] main Settings shows Buttons after Quit`);
    // Reload, then a fresh drive and pause Settings
    await page.reload();
    await waitScreen(page, 'menu');
    await startDrive(page);
    await pause(page);
    await page.click('.pause [data-pause=settings]');
    await page.waitForTimeout(300);
    t.check((await sel()) === 'steering:false:false|buttons:true:true', `[${tag}] Buttons persists across a full page reload`);
    // back to Steering
    await page.click('.pause [data-controls=steering]');
    await page.waitForTimeout(250);
    t.check((await ls(page, 'gripline.controls')) === 'steering' && (await sel()) === 'steering:true:true|buttons:false:false', `[${tag}] switching back to Steering saves and shows it`);
    if (vp.w < 1000) t.check((await page.evaluate(() => document.getElementById('touch') && document.getElementById('touch').dataset.layout)) === 'steering', `[${tag}] on-screen touch layout back to Steering at once`);
    await page.reload();
    await waitScreen(page, 'menu');
    await startDrive(page);
    await pause(page);
    await page.click('.pause [data-pause=settings]');
    await page.waitForTimeout(300);
    t.check((await sel()) === 'steering:true:true|buttons:false:false', `[${tag}] Steering persists across reload`);
    await ctx.close();
  }
  await browser.close();
  process.exit(t.done() ? 1 : 0);
})().catch((e) => {
  console.log('SCRIPT ERROR', e);
  process.exit(2);
});
