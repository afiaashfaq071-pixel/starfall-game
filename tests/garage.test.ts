import { ok, run, test } from './harness';
import { COINS_KEY, GARAGE_KEY, STARTING_COINS, WELCOME_KEY, initWallet, GARAGE_OPTIONS, Garage, MAX_LEVEL, PAINTS, UPGRADE_IDS, coinsFromQuery, upgradeCost } from '../src/game/garage';
import type { StorageLike } from '../src/save/best-score';

function mem(init: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => void (data[k] = v) };
}

test('five bottom options in the requested order', () => {
  ok(GARAGE_OPTIONS.join(',') === 'speed,acceleration,paint,handling,braking', GARAGE_OPTIONS.join(','));
});

test('four upgrades have 10 levels and every level costs more than the last', () => {
  ok(UPGRADE_IDS.length === 4 && MAX_LEVEL === 10, 'ids/max');
  for (let l = 1; l < MAX_LEVEL; l++) ok(upgradeCost(l) > upgradeCost(l - 1), `cost ${l}`);
  ok(upgradeCost(0) > 0, 'first level is not free');
});

test('raising to the maximum works and level 11 is refused', () => {
  const g = new Garage(mem());
  g.grantCoins(1_000_000);
  for (let i = 0; i < MAX_LEVEL; i++) ok(g.raise('speed').ok, `raise ${i}`);
  const r = g.raise('speed');
  ok(!r.ok && r.reason === 'max', 'max refused');
  ok(g.pendingLevel('speed') === MAX_LEVEL && g.nextCost('speed') === null, 'level/cost');
});

test('pending changes cost nothing until DONE, and DONE deducts exactly the total', () => {
  const s = mem();
  const g = new Garage(s);
  g.grantCoins(1000);
  g.raise('speed');
  g.raise('speed');
  g.raise('braking');
  const expected = upgradeCost(0) + upgradeCost(1) + upgradeCost(0);
  ok(g.coins === 1000 && g.pendingCost() === expected && g.hasPending(), 'still pending');
  const r = g.done();
  ok(r.ok && r.spent === expected, 'done spent');
  ok(g.coins === 1000 - expected && g.level('speed') === 2 && g.level('braking') === 1 && !g.hasPending(), 'state after done');
  ok(s.data[COINS_KEY] === String(1000 - expected), 'coins saved');
});

test('leaving without DONE discards pending changes and spends nothing', () => {
  const g = new Garage(mem());
  g.grantCoins(500);
  g.raise('handling');
  g.setPaint('blue');
  g.discard();
  ok(g.coins === 500 && g.level('handling') === 0 && g.pendingLevel('handling') === 0 && g.pendingPaint === g.paint && !g.hasPending(), 'discarded');
});

test('not enough coins: raise is refused with the shortfall and nothing changes', () => {
  const g = new Garage(mem());
  g.grantCoins(upgradeCost(0) - 1);
  const r = g.raise('acceleration');
  ok(!r.ok && r.reason === 'coins' && r.need === 1, 'refused with need 1');
  ok(g.pendingLevel('acceleration') === 0 && !g.hasPending(), 'unchanged');
  g.grantCoins(0);
  const r2 = g.raise('speed');
  ok(!r2.ok && r2.reason === 'coins', 'zero wallet');
});

test('the whole pending basket must be affordable, not just one level', () => {
  const g = new Garage(mem());
  g.grantCoins(upgradeCost(0) + upgradeCost(0));
  ok(g.raise('speed').ok && g.raise('braking').ok, 'two first levels');
  ok(!g.raise('handling').ok, 'third does not fit');
});

test('lowering a pending level refunds it in the basket and never goes below the saved level', () => {
  const g = new Garage(mem());
  g.grantCoins(1000);
  g.raise('speed');
  ok(g.lower('speed') && g.pendingCost() === 0 && !g.hasPending(), 'lowered');
  ok(!g.lower('speed'), 'cannot go below saved');
});

test('old saved paints still load, an unknown one falls back to black, and the new paints persist', () => {
  for (const id of ['black', 'brown', 'white', 'green']) ok(new Garage(mem({ [GARAGE_KEY]: JSON.stringify({ levels: {}, paint: id }) })).paint === id, `old ${id}`);
  for (const id of ['racing-red', 'silver', 'blue', 'yellow']) ok(new Garage(mem({ [GARAGE_KEY]: JSON.stringify({ levels: {}, paint: id }) })).paint === id, `new ${id}`);
  ok(new Garage(mem({ [GARAGE_KEY]: JSON.stringify({ levels: {}, paint: 'purple' }) })).paint === 'black', 'unknown falls back');
  ok(PAINTS.map((p) => p.name).join(',') === 'Black,Dark Brown,White,Dark Green,Racing Red,Metallic Silver,Deep Blue,Yellow', 'names');
});

test('paint is free, pending until DONE, and persists', () => {
  const s = mem();
  const g = new Garage(s);
  ok(g.setPaint('white') && g.hasPending() && g.pendingCost() === 0 && g.paint === 'black', 'pending paint');
  ok(!g.setPaint('nope'), 'unknown paint refused');
  ok(g.done().ok && g.paint === 'white', 'paint confirmed');
  const g2 = new Garage(s);
  ok(g2.paint === 'white' && g2.pendingPaint === 'white', 'paint persisted');
  ok(PAINTS.length === 8, 'exactly eight paints');
  ok(PAINTS.map((p) => p.id).join(',') === 'black,brown,white,green,racing-red,silver,blue,yellow', 'paint order');
  ok(new Set(PAINTS.map((p) => p.hex)).size === 8, 'distinct colours');
});

test('confirmed upgrades and coins persist across a new Garage', () => {
  const s = mem();
  const g = new Garage(s);
  g.grantCoins(900);
  g.raise('handling');
  g.raise('handling');
  g.done();
  const g2 = new Garage(s);
  ok(g2.level('handling') === 2 && g2.coins === 900 - upgradeCost(0) - upgradeCost(1), 'reloaded');
});

test('DONE with nothing pending changes nothing', () => {
  const g = new Garage(mem());
  const r = g.done();
  ok(!r.ok && r.reason === 'nothing', 'nothing');
});

test('DONE that cannot be saved spends nothing', () => {
  const s = mem();
  const g = new Garage(s);
  g.grantCoins(500);
  g.raise('speed');
  s.setItem = () => {
    throw new Error('quota');
  };
  const r = g.done();
  ok(!r.ok && r.reason === 'save' && g.coins === 500 && g.level('speed') === 0, 'rolled back');
});

test('corrupt or hostile saved data falls back to safe values', () => {
  const g = new Garage(mem({ [GARAGE_KEY]: '{"levels":{"speed":99,"braking":-3,"handling":"x"},"paint":"zzz"}', [COINS_KEY]: '-5' }));
  ok(g.level('speed') === MAX_LEVEL && g.level('braking') === 0 && g.level('handling') === 0 && g.paint === 'black' && g.coins === 0, 'sanitised');
  const g2 = new Garage(mem({ [GARAGE_KEY]: 'not json' }));
  ok(g2.level('speed') === 0, 'bad json');
  const g3 = new Garage(null);
  g3.grantCoins(300);
  g3.raise('speed');
  ok(g3.done().ok && g3.level('speed') === 1, 'works without storage');
});

test('?coins=N link parsing', () => {
  ok(coinsFromQuery('?coins=500', true) === 500, '500 in a development build');
  ok(coinsFromQuery('', true) === null && coinsFromQuery('?coins=abc', true) === null && coinsFromQuery('?coins=-4', true) === null, 'invalid');
  ok(coinsFromQuery('?coins=500', false) === null && coinsFromQuery('?coins=1&coins=2', false) === null && coinsFromQuery('?x=1&coins=999999999', false) === null, 'ignored completely in a production build');
});

test('new player: first entry gives exactly 10,000 coins, saved in gripline.coins', () => {
  const s = mem();
  const g = new Garage(s);
  ok(STARTING_COINS === 10000 && g.coins === 10000, `coins ${g.coins}`);
  ok(s.data[COINS_KEY] === '10000' && s.data[WELCOME_KEY] === 'granted', 'wallet and marker saved');
});

test('reload / repeated start-up never awards the welcome balance again', () => {
  const s = mem();
  new Garage(s);
  const again = new Garage(s);
  const third = new Garage(s);
  ok(again.coins === 10000 && third.coins === 10000 && s.data[COINS_KEY] === '10000', 'still exactly 10,000, not 20,000');
  ok(initWallet(s) === 10000 && initWallet(s) === 10000, 'calling initialisation twice is harmless');
});

test('existing balance of 5,000 stays 5,000', () => {
  const g = new Garage(mem({ [COINS_KEY]: '5000' }));
  ok(g.coins === 5000, `${g.coins}`);
});

test('an old wallet of 0 with no upgrade ever bought gets the welcome balance once (they never owned coins)', () => {
  const s = mem({ [COINS_KEY]: '0', [WELCOME_KEY]: '1' }); // exactly what the earlier build left behind
  const g = new Garage(s);
  ok(g.coins === 10000 && s.data[COINS_KEY] === '10000' && s.data[WELCOME_KEY] === 'granted', `coins ${g.coins}`);
  ok(new Garage(s).coins === 10000, 'not awarded twice');
});

test('a wallet of 0 after real spending (upgrades bought) stays 0', () => {
  const s = mem({ [COINS_KEY]: '0', [GARAGE_KEY]: JSON.stringify({ levels: { speed: 3 }, paint: 'red' }) });
  ok(new Garage(s).coins === 0 && new Garage(s).coins === 0, 'spent coins are not refunded');
});

test('a player who spent coins keeps the remainder after reload', () => {
  const s = mem();
  const g = new Garage(s);
  g.raise('speed');
  g.raise('speed');
  const spent = upgradeCost(0) + upgradeCost(1);
  ok(g.done().ok && g.coins === 10000 - spent, 'deducted');
  ok(new Garage(s).coins === 10000 - spent, `remaining ${10000 - spent} kept, no new welcome balance`);
});

test('damaged saved wallet is repaired safely and awarded at most once', () => {
  const s = mem({ [COINS_KEY]: 'garbage' });
  const g = new Garage(s);
  ok(g.coins === 10000 && s.data[COINS_KEY] === '10000', 'no usable wallet: welcome balance once');
  ok(new Garage(s).coins === 10000, 'stays 10,000 on the next start');
  ok(new Garage(mem({ [COINS_KEY]: '-50', [GARAGE_KEY]: JSON.stringify({ levels: { speed: 1 } }) })).coins === 0, 'negative with upgrades: 0, no award');
});

test('after the welcome balance was granted it is never given again, even at 0', () => {
  const s = mem({ [WELCOME_KEY]: 'granted', [COINS_KEY]: '0' });
  ok(new Garage(s).coins === 0, 'granted marker blocks any second award');
  ok(new Garage(mem({ [WELCOME_KEY]: 'granted' })).coins === 0, 'also with the wallet key missing');
});

test('storage failures: write failure still gives a session balance; read failure never loops', () => {
  const bad: StorageLike = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  ok(new Garage(bad).coins === 10000, 'session balance when nothing can be saved');
  const unreadable: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined };
  ok(new Garage(unreadable).coins === 10000, 'unreadable storage');
  ok(new Garage(null).coins === 10000, 'no storage at all');
});

test('purchases from the welcome balance deduct correctly and refuse when short', () => {
  const g = new Garage(mem());
  for (let i = 0; i < MAX_LEVEL; i++) g.raise('speed');
  ok(g.pendingLevel('speed') === MAX_LEVEL, 'whole speed line affordable from 10,000');
  let total = 0;
  for (let l = 0; l < MAX_LEVEL; l++) total += upgradeCost(l);
  ok(g.pendingCost() === total && total < 10000, `speed line costs ${total}`);
  ok(g.done().ok && g.coins === 10000 - total, 'deducted exactly');
  const poor = new Garage(mem({ [COINS_KEY]: '50' }));
  const r = poor.raise('speed');
  ok(!r.ok && r.reason === 'coins' && poor.coins === 50, 'insufficient balance prevents purchase');
});

test('a hand-set development wallet is never topped up with the welcome balance', () => {
  const s = mem();
  const g = new Garage(s);
  g.grantCoins(0);
  ok(new Garage(s).coins === 0, 'zero set by hand stays zero');
});

void run();
