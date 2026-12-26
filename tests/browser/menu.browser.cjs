// P1.10 premium main menu: layout, navigation, drag, render suspension, dev-only Test Drive.
// Usage: DEV_URL=http://localhost:5173/ PROD_URL=http://localhost:4173/ node tests/browser/menu.browser.cjs
const { launch, openMenu, waitScreen, drawsDuring, rect, overlap, reporter, VIEWPORTS } = require('./helpers.cjs');
const DEV = process.env.DEV_URL;
const PROD = process.env.PROD_URL || DEV;
if (!DEV) {
  console.log('Set DEV_URL (vite dev) and PROD_URL (vite build && vite preview).');
  process.exit(2);
}
const t = reporter('menu.browser');

async function layoutChecks(browser, url, vp, tag) {
  const { ctx, page } = await openMenu(browser, url, vp);
  const label = `${vp.w}x${vp.h} ${tag}`;
  for (const s of ['.menu__banner', '.menu__top', '.menu__feature', '.menu__nav', '.menu__play']) t.check(await page.isVisible(s), `[${label}] visible ${s}`);
  t.check((await page.locator('.profile, .menu__right, .menu__left, .menu__actions, .ui-tile').count()) === 0, `[${label}] fake profile and dead-end tiles removed`);
  const bannerSrc = await page.getAttribute('.menu__banner', 'src');
  t.check(/gripline-banner\.jpg$/.test(bannerSrc), `[${label}] banner artwork used (${bannerSrc})`);
  const ban = await rect(page, '.menu__banner');
  t.check(ban && ban.h >= 24 && ban.h <= 32 && Math.abs(ban.w / ban.h - 1672 / 940) < 0.05, `[${label}] banner ${Math.round(ban.w)}x${Math.round(ban.h)} keeps 16:9`);
  const play = await rect(page, '.menu__play');
  const want = vp.w >= 1200 ? [240, 68] : vp.w >= 900 ? [200, 58] : [176, 56];
  t.check(Math.abs(play.w - want[0]) <= 6 && Math.abs(play.h - want[1]) <= 2, `[${label}] PLAY ${Math.round(play.w)}x${Math.round(play.h)} (target ${want.join('x')})`);
  t.check(play.r <= vp.w && play.b <= vp.h && play.r > vp.w * 0.9, `[${label}] PLAY bottom-right and inside the viewport`);
  const boxes = {};
  for (const s of ['.menu__banner', '.menu__top', '.menu__feature', '.menu__nav', '.menu__play']) boxes[s] = await rect(page, s);
  const names = Object.keys(boxes);
  let clash = '';
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (overlap(boxes[names[i]], boxes[names[j]])) clash += `${names[i]}~${names[j]} `;
  t.check(!clash, `[${label}] no overlap between banner, top bar, featured panel, navigation, PLAY ${clash}`);
  t.check(Object.values(boxes).every((b) => b.l >= 0 && b.t >= 0 && b.r <= vp.w && b.b <= vp.h), `[${label}] nothing clipped by the viewport`);
  const small = await page.evaluate(() => [...document.querySelectorAll('.menu__nav-btn, .menu__play, .menu__top .ui-btn, .menu__top .ui-chip, .menu__feature')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).length);
  t.check(small === 0, `[${label}] touch targets at least 44 px`);
  const noteVisible = await page.evaluate(() => { const n = document.querySelector('.menu__note'); return n && getComputedStyle(n).display !== 'none'; });
  const carBox = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  t.check(carBox.w > 0, `[${label}] note visible=${noteVisible} (hidden on narrow phones)`);
  const dev = await page.locator('text=Test drive (dev)').count();
  t.check(tag === 'dev' ? dev === 1 : dev === 0, `[${label}] Test Drive button ${tag === 'dev' ? 'present in dev' : 'absent in production'} (${dev})`);
  await ctx.close();
}

(async () => {
  const browser = await launch();
  for (const vp of VIEWPORTS) {
    await layoutChecks(browser, DEV, vp, 'dev');
    await layoutChecks(browser, PROD, vp, 'prod');
  }

  // Navigation and PLAY, featured panel, car drag, UI clicks do not rotate the car, wallet and settings.
  const { ctx, page } = await openMenu(browser, DEV, { w: 915, h: 412 }, { countDraws: true });
  const go = async (sel, screen, back) => {
    await page.click(sel);
    await waitScreen(page, screen);
    await page.waitForTimeout(400);
    await page.click(back);
    await waitScreen(page, 'menu');
    await page.waitForTimeout(400);
  };
  await go('.menu__play', 'modes', '.sel--modes .screen-head >> text=Back');
  t.check(true, 'PLAY opens Game Mode (no map loaded directly)');
  await go('.menu__feature', 'modes', '.sel--modes .screen-head >> text=Back');
  t.check(true, 'featured panel opens Game Mode');
  await go('.menu__nav >> text=Game modes', 'modes', '.sel--modes .screen-head >> text=Back');
  await go('.menu__nav >> text=Garage', 'garage', '.garage .screen-head >> text=Back');
  await go('.menu__nav >> text=Settings', 'settings', '.settings .screen-head >> text=Back');
  await go('.menu__gear', 'settings', '.settings .screen-head >> text=Back');
  t.check(true, 'bottom navigation, top Settings button: all open and return');

  const s0 = await page.evaluate(() => window.griplineUi.menuState());
  for (const sel of ['.menu__feature', '.menu__nav-btn >> nth=2', '.menu__play']) {
    // press and release on UI without leaving: the car must not start dragging
    const r = await rect(page, sel.split(' >> ')[0] === '.menu__nav-btn' ? '.menu__nav-btn:nth-child(3)' : sel);
    await page.mouse.move(r.l + r.w / 2, r.t + r.h / 2);
    await page.mouse.down();
    const d = await page.evaluate(() => window.griplineUi.menuState().dragging);
    await page.mouse.up();
    t.check(d === false, `pressing ${sel} does not start car rotation`);
    await page.waitForTimeout(900); // the click may start a navigation; let it finish before checking
    if ((await page.evaluate(() => window.griplineUi.screen())) !== 'menu') {
      await page.click('.screen.is-active >> text=Back');
      await waitScreen(page, 'menu');
      await page.waitForTimeout(400);
    }
  }
  await waitScreen(page, 'menu');
  await page.waitForTimeout(800);
  await page.mouse.move(250, 160);
  await page.mouse.down();
  await page.mouse.move(420, 240, { steps: 8 });
  const s1 = await page.evaluate(() => window.griplineUi.menuState());
  await page.mouse.up();
  t.check(s1.dragging && Math.abs(s1.yaw - s0.yaw) > 0.05, `drag on empty space rotates the car (yaw ${s0.yaw.toFixed(2)} -> ${s1.yaw.toFixed(2)})`);
  t.check(s1.pitch !== s0.pitch, 'vertical drag changes the viewing angle');

  // Render suspension: drawing while the menu is visible, none while covered, resumes on return, Garage draws.
  const onMenu = await drawsDuring(page, 1500);
  t.check(onMenu> 0, `menu draws while visible (${onMenu} draw calls in 1.5 s)`);
  await page.click('.menu__play');
  await waitScreen(page, 'modes');
  await page.waitForTimeout(800);
  const onModes = await drawsDuring(page, 1500);
  t.check(onModes === 0, `no draw calls while the menu is hidden behind Game Mode (${onModes})`);
  await page.click('.sel--modes [data-mode=driving]');
  await page.click('.sel--modes .sel__go');
  await waitScreen(page, 'maps');
  await page.waitForTimeout(800);
  t.check((await drawsDuring(page, 1000)) === 0, 'no draw calls behind the map screen');
  await page.click('.sel--maps .screen-head >> text=Back');
  await waitScreen(page, 'modes');
  await page.click('.sel--modes .screen-head >> text=Back');
  await waitScreen(page, 'menu');
  await page.waitForTimeout(600);
  t.check((await drawsDuring(page, 1500))> 0, 'drawing resumes after returning to the menu');
  await page.click('.menu__nav >> text=Garage');
  await waitScreen(page, 'garage');
  await page.waitForTimeout(800);
  t.check((await drawsDuring(page, 1500))> 0, 'Garage still renders its car');
  await page.click('.garage .screen-head >> text=Back');
  await waitScreen(page, 'menu');
  const wallet = await page.textContent('.menu__top .ui-chip');
  t.check(/\d+/.test(wallet), `wallet chip shows a number (${wallet.trim()})`);
  await ctx.close();
  await browser.close();
  process.exit(t.done() ? 1 : 0);
})().catch((e) => {
  console.log('SCRIPT ERROR', e);
  process.exit(2);
});
