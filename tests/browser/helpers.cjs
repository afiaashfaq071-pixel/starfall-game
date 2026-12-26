// Shared helpers for the browser tests. Playwright is not a dependency of the game: install it where you run these
// (npm i -D playwright && npx playwright install chromium) or point PLAYWRIGHT_PATH at an existing install.
const path = require('path');
function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_PATH, 'playwright', '/home/claude/.npm-global/lib/node_modules/playwright'].filter(Boolean);
  for (const t of tries) {
    try {
      return require(t);
    } catch {
      /* try next */
    }
  }
  throw new Error('Playwright not found. Run "npm i -D playwright" or set PLAYWRIGHT_PATH.');
}
const { chromium } = loadPlaywright();

const ARGS = ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const VIEWPORTS = [
  { w: 1280, h: 720 },
  { w: 915, h: 412 },
  { w: 640, h: 360 },
];

function reporter(name) {
  let fails = 0;
  let passes = 0;
  return {
    check(ok, msg) {
      if (ok) passes++;
      else fails++;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
    },
    done() {
      console.log(`${name}: ${passes} passed, ${fails} failed`);
      return fails;
    },
  };
}

async function launch() {
  return chromium.launch({ args: ARGS });
}

/** Open the game at url in a viewport and wait for the main menu (clicks ENTER when the loading screen offers it). */
async function openMenu(browser, url, vp, opts = {}) {
  const touch = vp.w < 1000;
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: touch, isMobile: touch, storageState: opts.storageState });
  const page = await ctx.newPage();
  if (opts.countDraws) {
    await page.addInitScript(() => {
      window.__draws = 0;
      for (const Ctor of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
        if (!Ctor) continue;
        for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
          const o = Ctor.prototype[fn];
          if (!o) continue;
          Ctor.prototype[fn] = function (...a) {
            window.__draws++;
            return o.apply(this, a);
          };
        }
      }
    });
  }
  const sep = url.includes('?') ? '&' : '?';
  await page.goto(url + (opts.query ? sep + opts.query : '') + (touch && !opts.noTouchFlag ? (url.includes('?') || opts.query ? '&' : '?') + 'touch=1' : ''));
  await waitScreen(page, 'menu');
  await page.waitForTimeout(500);
  return { ctx, page };
}

function waitScreen(page, id, timeout = 40000) {
  return page.waitForFunction(
    (x) => {
      const e = document.querySelector('.enter-btn[data-ready]:not([disabled])');
      if (e && !e.hidden) e.click();
      return window.griplineUi && window.griplineUi.screen() === x;
    },
    id,
    { timeout },
  );
}

/** Draw calls made in `ms` milliseconds. */
async function drawsDuring(page, ms) {
  const a = await page.evaluate(() => window.__draws);
  await page.waitForTimeout(ms);
  const b = await page.evaluate(() => window.__draws);
  return b - a;
}

const rect = (page, sel) =>
  page.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  }, sel);
const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

module.exports = { chromium, launch, openMenu, waitScreen, drawsDuring, rect, overlap, reporter, VIEWPORTS };
