const test = require('node:test'), assert = require('node:assert/strict');
const D = require('../src/data.js'), C = require('../src/calc.js');
const P = o => ({ pohlavi: 'M', vekOd: 31, vekDo: 35, kraj: -1, vyskaOd: null, vyskaDo: null, vzdelani: 0,
  stavy: [true, true, true, true], jenVolni: false, postava: 'any', svalyPct: 100, nekurak: false, ...o });
const CHAT = P({ vyskaOd: 185, vzdelani: 2, postava: 'svaly' });
const near = (a, b, rel) => assert.ok(Math.abs(a / b - 1) < rel, `${a} vs ${b}`);

test('populace: součet krajů sedí na ČSÚ k 31. 12. 2025', () => assert.equal(C.obyvatel(D, -1), 10915839));
test('podíly vzdělání a stavu dávají 1', () => {
  for (const t of ['edu', 'stav']) for (const s of 'MF') for (const k of D[t][s]) for (const v of k)
    assert.ok(Math.abs(v.reduce((a, b) => a + b) - 1) < 0.0003);
});
test('všechny pravděpodobnosti jsou v intervalu 0–1', () => {
  for (const t of ['volny', 'posiluje', 'bmiNorm', 'obezni', 'kouri']) for (const s of 'MF')
    for (const v of D[t][s].flat()) assert.ok(v >= 0 && v <= 1, `${t} ${v}`);
});
test('obojí je součet mužů a žen, rozmezí ho obklopuje', () => {
  const p = { ...CHAT, jenVolni: true, nekurak: true }, x = { ...p, pohlavi: 'X' };
  near(C.pocet(D, x), C.pocet(D, p) + C.pocet(D, { ...p, pohlavi: 'F' }), 1e-12);
  const [lo, hi] = C.rozmezi(D, x), n = C.pocet(D, x);
  assert.ok(lo < n && n < hi);
});
test('distribuční funkce', () => {
  near(C.cdf(0), 0.5, 1e-6); near(C.cdf(1.96), 0.9750021, 1e-5); near(C.cdf(-1), 0.1586553, 1e-5);
});
test('bez podmínek vyjde celá populace daného věku', () => {
  const n = D.pop.M.reduce((a, k) => a + k.slice(13, 18).reduce((x, y) => x + y), 0);
  near(C.pocet(D, P()), n, 1e-3);
});
test('kraje se sečtou na celou ČR', () => {
  const sum = D.kraje.reduce((a, _, k) => a + C.pocet(D, { ...CHAT, kraj: k }), 0);
  near(sum, C.pocet(D, CHAT), 1e-9);
});
test('přísnější podmínka nikdy nepřidá lidi', () => {
  let last = Infinity;
  for (let h = 150; h <= 215; h += 5) { const n = C.pocet(D, { ...CHAT, vyskaOd: h }); assert.ok(n <= last); last = n; }
  const t = C.trychtyr(D, { ...CHAT, jenVolni: true, nekurak: true }).map(x => x.n);
  t.slice(1).forEach((n, i) => assert.ok(n <= t[i]));
});
test('ženatý a zároveň nežijící v páru se vylučuje', () =>
  assert.equal(C.pocet(D, P({ stavy: [false, false, false, true], jenVolni: true })), 0));
test('nežije v páru: muži 30–34 odpovídají sčítání (cca 48–52 %)', () => {
  const p = P({ vekOd: 30, vekDo: 34 }), r = C.pocet(D, { ...p, jenVolni: true }) / C.pocet(D, p);
  assert.ok(r > 0.42 && r < 0.54, String(r));
});
test('kouření odpovídá NAUTA 2025 (muži 25,7 %, ženy 18,6 %)', () => {
  for (const [s, v] of [['M', 0.257], ['F', 0.186]]) {
    const p = P({ pohlavi: s, vekOd: 18, vekDo: 100 });
    near(1 - C.pocet(D, { ...p, nekurak: true }) / C.pocet(D, p), v, 0.03);
  }
});
test('rozmezí obklopuje odhad, prázdný výběr nespadne', () => {
  const [lo, hi] = C.rozmezi(D, CHAT), n = C.pocet(D, CHAT);
  assert.ok(lo < n && n < hi);
  assert.deepEqual(C.rozmezi(D, P({ stavy: [false, false, false, false] })), [0, 0]);
  assert.equal(C.pocet(D, P({ vyskaOd: 200, vyskaDo: 180 })), 0);
});
