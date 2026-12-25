const test = require('node:test'), assert = require('node:assert/strict');
const D = require('../src/data.js'), C = require('../src/calc.js');
const P = o => ({ pohlavi: 'M', vekOd: 31, vekDo: 35, kraj: -1, vyskaOd: null, vyskaDo: null, vzdelani: 0,
  stavy: [true, true, true, true], jenVolni: false, postava: 'any', svalyPct: 100, nekurak: false, prijemOd: 0, deti: 'any', ...o });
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
// cens_21mh: mimo rodinu žije 4,9 % ženatých a 2,9 % vdaných
test('manželé žijící odděleně se počítají jako bez partnera', () => {
  for (const [pohlavi, c] of [['M', 0.049], ['F', 0.029]]) {
    const p = P({ pohlavi, stavy: [false, false, false, true] });
    near(C.pocet(D, { ...p, jenVolni: true }) / C.pocet(D, p), c, 0.02);
  }
});
test('posiluje = viditelné svaly na 100 %', () =>
  near(C.pocet(D, P({ postava: 'posiluje' })), C.pocet(D, P({ postava: 'svaly', svalyPct: 100 })), 1e-12));
test('plány na děti se nepočítají za hranicí průzkumu (44 let)', () => {
  for (const pohlavi of ['M', 'F']) for (const deti of ['chce', 'nechce']) {
    assert.equal(C.pocet(D, P({ pohlavi, deti, vekOd: 45, vekDo: 100 })), 0);
    assert.ok(C.pocet(D, P({ pohlavi, deti, vekOd: 44, vekDo: 44 })) > 0);
  }
  assert.equal(C.vekMax(P({ deti: 'chce', prijemOd: 1 })), 44); assert.equal(C.vekMax(P({ prijemOd: 1 })), 74);
});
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
// Model složený ze vzdělání, věku a kraje musí vrátit celkové rozdělení mezd ČSÚ 2025 (tabulka A11)
test('příjem: podíl zaměstnanců nad 50 000 a 100 000 Kč odpovídá ČSÚ', () => {
  const vek = { vekOd: 20, vekDo: 74 };
  for (const [s, x, cil, tol] of [['M', 50000, 0.454, 0.03], ['F', 50000, 0.304, 0.03], ['M', 100000, 0.082, 0.02], ['F', 100000, 0.032, 0.015], ['M', 30000, 0.855, 0.03], ['F', 30000, 0.797, 0.03]]) {
    const p = P({ pohlavi: s, ...vek }), r = C.pocet(D, { ...p, prijemOd: x }) / C.pocet(D, { ...p, prijemOd: 1 });
    assert.ok(Math.abs(r - cil) < tol, `${s} ${x}: ${r} vs ${cil}`);
  }
});
// Tabulky A14 a A15 se ke kalibraci nepoužily
test('příjem nad 60 000 Kč podle věku a vzdělání odpovídá ČSÚ', () => {
  const nad = o => ['M', 'F'].reduce((a, s) => a + C.pocet(D, P({ ...o, pohlavi: s })), 0);
  const podil = (od, d) => nad({ vekOd: od, vekDo: d, prijemOd: 60000 }) / nad({ vekOd: od, vekDo: d, prijemOd: 1 });
  for (const [od, d, cil] of [[25, 29, 1.3 / 7.5], [30, 34, 2.5 / 9.6], [35, 39, 3.2 / 11.2], [45, 49, 4.3 / 16], [55, 59, 2.5 / 11.7]])
    assert.ok(Math.abs(podil(od, d) - cil) < 0.05, `věk ${od}: ${podil(od, d)} vs ${cil}`);
  const vek = { vekOd: 20, vekDo: 74 }, vs = nad({ ...vek, vzdelani: 3, prijemOd: 60000 }) / nad({ ...vek, vzdelani: 3, prijemOd: 1 });
  assert.ok(vs > 0.42 && vs < 0.54, `VŠ ${vs}`); // Mgr. 51,5 %, spolu s Bc. a VOŠ 47 %
});
test('příjem: vyšší požadavek nikdy nepřidá lidi, senioři 75+ mají nulu', () => {
  let last = Infinity;
  for (let x = 10000; x <= 400000; x += 10000) { const n = C.pocet(D, { ...CHAT, prijemOd: x }); assert.ok(n <= last && n >= 0); last = n; }
  assert.equal(C.pocet(D, P({ vekOd: 80, vekDo: 90, prijemOd: 20000 })), 0);
});
test('děti: bezdětné ženy podle věku odpovídají sčítání 2021', () => {
  const cil = [[25, 29, 0.622], [30, 34, 0.342], [35, 39, 0.186], [40, 44, 0.121], [45, 49, 0.088]];
  for (const [od, d, c] of cil) {
    const p = P({ pohlavi: 'F', vekOd: od, vekDo: d }), r = C.pocet(D, { ...p, deti: 'nema' }) / C.pocet(D, p);
    assert.ok(Math.abs(r - c) < 0.05, `${od}: ${r} vs ${c}`);
  }
});
test('děti: muži 40–64 bez maturity jsou bezdětní častěji než s maturitou (studie: 19 %)', () => {
  const p = P({ vekOd: 40, vekDo: 64 }), n = o => C.pocet(D, { ...p, ...o });
  const nizke = (n({ deti: 'nema' }) - n({ deti: 'nema', vzdelani: 2 })) / (n({}) - n({ vzdelani: 2 }));
  assert.ok(nizke > 0.14 && nizke < 0.2 && nizke > n({ deti: 'nema', vzdelani: 2 }) / n({ vzdelani: 2 }), String(nizke));
});
test('děti: má + nemá = všichni, chce + nechce je méně než nemá', () => {
  for (const pohlavi of ['M', 'F', 'X']) {
    const p = { ...CHAT, pohlavi, jenVolni: true }, n = deti => C.pocet(D, { ...p, deti });
    near(n('ma') + n('nema'), C.pocet(D, p), 1e-9);
    assert.ok(n('chce') + n('nechce') < n('nema'));
  }
});
test('děti: vztah a děti dají totéž bez ohledu na pořadí v trychtýři', () => {
  const p = { ...CHAT, jenVolni: true, deti: 'chce', prijemOd: 40000 }, t = C.trychtyr(D, p).map(x => x.n);
  near(t.at(-1), C.pocet(D, p), 1e-12);
  t.slice(1).forEach((n, i) => assert.ok(n <= t[i]));
});
// Eurostat demo_pjanmarsta, ČR k 1. 1. 2025, podíl svobodných
test('rodinný stav odpovídá evidenci k 1. 1. 2025', () => {
  for (const [pohlavi, vekOd, vekDo, c] of [['M', 30, 34, 0.645], ['M', 40, 44, 0.422], ['M', 50, 54, 0.208], ['F', 30, 34, 0.498], ['F', 40, 44, 0.293]]) {
    const p = P({ pohlavi, vekOd, vekDo }), r = C.pocet(D, { ...p, stavy: [true, false, false, false] }) / C.pocet(D, p);
    assert.ok(Math.abs(r - c) < 0.012, `${pohlavi} ${vekOd}: ${r} vs ${c}`);
  }
});
test('součet po letech i po krajích dá celek', () => {
  const p = { ...CHAT, jenVolni: true, prijemOd: 40000 }, n = C.pocet(D, p), soucet = r => r.reduce((a, x) => a + x.n, 0);
  near(soucet(C.podleVeku(D, p, p.vekOd, p.vekDo)), n, 1e-12); near(soucet(C.podleKraju(D, p)), n, 1e-12);
});
test('mapa má obrys pro každý kraj a drží v rámu', () => {
  assert.equal(D.mapa.d.length, D.kraje.length);
  D.mapa.d.forEach((d, k) => {
    const b = [...d.matchAll(/([\d.]+) ([\d.]+)/g)].map(m => [+m[1], +m[2]]);
    assert.ok(b.length > 10 && b.every(([x, y]) => x >= 0 && x <= D.mapa.box[0] && y >= 0 && y <= D.mapa.box[1] + 1), D.kraje[k]);
  });
});
test('rozmezí nikdy nepřesáhne počet lidí daného věku a místa', () => {
  const p = P({ pohlavi: 'F', vyskaOd: 150, vyskaDo: 200, vzdelani: 1 });
  assert.ok(C.rozmezi(D, p)[1] <= C.pocet(D, p, []));
  const n = C.pocet(D, P()); assert.deepEqual(C.rozmezi(D, P()), [n, n]);
});
test('rozmezí obklopuje odhad, prázdný výběr nespadne', () => {
  const [lo, hi] = C.rozmezi(D, CHAT), n = C.pocet(D, CHAT);
  assert.ok(lo < n && n < hi);
  assert.deepEqual(C.rozmezi(D, P({ stavy: [false, false, false, false] })), [0, 0]);
  assert.equal(C.pocet(D, P({ vyskaOd: 200, vyskaDo: 180 })), 0);
});
