// New-player wallet (10,000 one-time coins) in a real browser, plus production URL-parameter safety.
// Usage: DEV_URL=... PROD_URL=... node tests/browser/wallet.browser.cjs
const { launch, openMenu, waitScreen, reporter } = require('./helpers.cjs');
const DEV = process.env.DEV_URL;
const PROD = process.env.PROD_URL || DEV;
if (!DEV) {
  console.log('Set DEV_URL and PROD_URL.');
  process.exit(2);
}
const t = reporter('wallet.browser');
const coins = (page) => page.evaluate(() => Number(document.querySelector('.menu__top .ui-chip span').textContent));

(async () => {
  const browser = await launch();
  const vp = { w: 915, h: 412 };
  // first entry in production = 10,000; reload does not award again
  let { ctx, page } = await openMenu(browser, PROD, vp);
  t.check((await coins(page)) === 10000, 'production first entry: exactly 10,000 coins');
  await page.reload();
  await waitScreen(page, 'menu');
  t.check((await coins(page)) === 10000, 'reload: still 10,000 (not awarded again)');
  // spend: Garage purchase deducts, wallet updates at once, survives reload
  await page.click('.menu__garage');
  await waitScreen(page, 'garage');
  await page.click('.garage [data-garage=raise]');
  await page.click('.garage [data-garage=done]');
  await page.waitForTimeout(500);
  const afterBuy = Number(await page.textContent('.garage__coins'));
  t.check(afterBuy === 9900, `purchase deducts the first upgrade (100): ${afterBuy}`);
  await page.click('.garage .screen-head >> text=Back');
  await waitScreen(page, 'menu');
  await page.reload();
  await waitScreen(page, 'menu');
  t.check((await coins(page)) === 9900, 'remaining balance kept after reload (no new welcome coins)');
  await ctx.close();

  // production ignores ?coins=N
  ({ ctx, page } = await openMenu(browser, PROD, vp, { query: 'coins=777777' }));
  t.check((await coins(page)) === 10000, 'production ignores ?coins=777777 (wallet 10,000)');
  await ctx.close();

  // existing balances are never reset or topped up
  for (const [saved, label] of [['5000', 'existing 5,000']]) {
    const c2 = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
    await c2.addInitScript((v) => {
      if (!localStorage.getItem('gripline.coins')) localStorage.setItem('gripline.coins', v);
    }, saved);
    const p2 = await c2.newPage();
    await p2.goto(PROD);
    await waitScreen(p2, 'menu');
    await p2.waitForTimeout(400);
    t.check((await coins(p2)) === Number(saved), `${label} stays ${saved}`);
    await c2.close();
  }

  // an old wallet of 0 left by the earlier build (marker '1', no upgrades bought) gets the welcome coins once; spent-out players keep 0
  {
    const c3 = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
    await c3.addInitScript(() => {
      if (!localStorage.getItem('gripline.coins')) {
        localStorage.setItem('gripline.coins', '0');
        localStorage.setItem('gripline.welcome', '1');
      }
    });
    const p3 = await c3.newPage();
    await p3.goto(PROD);
    await waitScreen(p3, 'menu');
    t.check((await coins(p3)) === 10000, 'old zero wallet with no purchases: receives 10,000 once');
    await p3.reload();
    await waitScreen(p3, 'menu');
    t.check((await coins(p3)) === 10000, 'old zero wallet: not awarded again after reload');
    await c3.close();
  }
  // dev build: ?coins=N still sets the wallet (development only)
  ({ ctx, page } = await openMenu(browser, DEV, vp, { query: 'coins=2500' }));
  t.check((await coins(page)) === 2500, 'development build honours ?coins=2500');
  await ctx.close();
  await browser.close();
  process.exit(t.done() ? 1 : 0);
})().catch((e) => {
  console.log('SCRIPT ERROR', e);
  process.exit(2);
});
