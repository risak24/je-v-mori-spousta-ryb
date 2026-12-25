// Zkouší skutečný formulář v partneri.html: Edge na pozadí ho otevře v rámu, vyplní a vrátí texty.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process'), { pathToFileURL } = require('url');
const EDGE = ['ProgramFiles(x86)', 'ProgramFiles'].map(k => path.join(process.env[k] || '', 'Microsoft/Edge/Application/msedge.exe')).find(f => fs.existsSync(f));
const app = path.join(__dirname, '..', 'partneri.html');

// běží v prohlížeči
async function scenare(url) {
  const x = document.querySelector('iframe'), out = {}, chyby = [];
  await new Promise(r => { x.onload = r; x.src = url; });
  const d = x.contentDocument, w = x.contentWindow, f = d.getElementById('f'), E = f.elements, g = i => d.getElementById(i).textContent;
  w.addEventListener('error', e => chyby.push(e.message));
  const zmena = () => f.dispatchEvent(new w.Event('input', { bubbles: true }));
  const set = o => { for (const k in o) { if (E[k].type === 'checkbox') E[k].checked = o[k]; else E[k].value = o[k]; } zmena(); };
  const klik = i => d.getElementById(i).click(), rezim = v => f.querySelector(`[value=${v}]`).click();
  const stav = () => ({ n: g('n'), roz: g('roz'), vek: g('vekInfo'), vyska: g('vyskaInfo'), funnel: g('funnel') });
  const s = (nazev, o) => { klik('bReset'); set(o); out[nazev] = stav(); };
  s('vychozi', {});
  klik('bReset'); set({ vekDo: '' }); rezim('stred'); out.prepnuti = { ...stav(), pole: [E.vek.value, E.tol.value] };
  klik('bReset'); set({ vekOd: 30, vekDo: 34 }); rezim('stred'); rezim('rozsah'); out.tamZpet = [E.vekOd.value, E.vekDo.value];
  s('vyskaObracena', { vyskaOd: '185.5', vyskaDo: 185 });
  s('vyskaMetry', { vyskaOd: '1.85' });
  s('planyPres44', { vekOd: 40, vekDo: 60, deti: 'chce' });
  s('planyBezDat', { vekOd: 50, vekDo: 60, deti: 'nechce' });
  s('prijemBezDat', { vekOd: 80, vekDo: 81, prijemOd: 20000 });
  s('sto', { vekOd: 100, vekDo: 100, vyskaOd: '', postava: 'any', vzdelani: 0 });
  s('posiluje', { postava: 'posiluje' });
  s('nikdo', { vyskaOd: 229 });
  klik('bUloz'); set({ vyskaOd: 230 }); out.dveNuly = g('porText');
  klik('bReset'); klik('bUloz'); set({ vyskaOd: 180 }); out.porovnani = g('porText') + g('porTab');
  klik('bProhod'); out.prohozeno = [g('porText'), E.vyskaOd.value];
  set({ vekOd: 80, vekDo: 81, prijemOd: 20000 }); out.porBezDat = g('porText');
  klik('bZrus');
  const oranzove = () => [...d.querySelectorAll('.more .t')], skryte = () => ['sMore', 'sVek', 'sMapa'].map(i => d.getElementById(i).hidden);
  klik('bReset'); const pred = oranzove();
  set({ jenVolni: true }); const po = oranzove();
  out.more = { pred: pred.length, po: po.length, stejne: po.every(x => pred.includes(x)), text: g('moreText'), skryte: skryte() };
  set({ vyskaOd: 205 }); out.vzacne = [oranzove().length, g('moreText')];
  set({ vyskaOd: 230 }); out.skryteNula = skryte();
  s('konec', { vekOd: 90, vekDo: 100, vyskaOd: '', postava: 'any', vzdelani: 0 }); out.sloupce = d.querySelectorAll('#vekGraf path').length;
  klik('bReset'); const jizni = d.querySelectorAll('#mapaTab tr').length - 1, kraj = [...d.querySelectorAll('.mapa path')][3];
  kraj.dispatchEvent(new w.Event('click')); out.mapa = [jizni, E.kraj.selectedOptions[0].text, g('mapaText'), g('n')];
  kraj.dispatchEvent(new w.Event('click')); out.mapaZpet = E.kraj.value;
  const graf = d.getElementById('vekGraf'), b = graf.getBoundingClientRect(), posun = (typ, x) => graf.dispatchEvent(new w.PointerEvent(typ, { clientX: x, clientY: b.top + 50, pointerType: 'mouse' }));
  posun('pointermove', b.right - 3); out.cteni = [g('vekText'), d.querySelector('#vekTab tr:last-child').textContent, d.querySelectorAll('.na').length];
  posun('pointermove', b.left + 5); out.cteniOsa = g('vekText'); posun('pointerleave', 0);
  const t0 = w.performance.now(); set({ vekOd: 18, vekDo: 100, pohlavi: 'X', jenVolni: true, prijemOd: 30000 }); out.ms = w.performance.now() - t0;
  // žádná kombinace nesmí vypsat nesmysl
  out.nesmysly = [];
  for (const po of ['M', 'F', 'X']) for (const ko of E.kraj.options) for (const te of E.postava.options) for (const de of E.deti.options) {
    klik('bReset'); E.pohlavi.value = po; set({ kraj: ko.value, postava: te.value, deti: de.value, jenVolni: true, prijemOd: 40000, vekOd: 40, vekDo: 50 });
    if (/NaN|undefined|Infinity|null/.test(d.querySelector('main').textContent + [...d.querySelectorAll('.graf *, .mapa path')].map(e => (e.getAttribute('d') || '').slice(0, 80) + (e.getAttribute('style') || '') + (e.getAttribute('y1') || '')).join())) out.nesmysly.push([po, ko.text, te.value, de.value]);
  }
  out.chyby = chyby;
  document.getElementById('o').textContent = encodeURIComponent(JSON.stringify(out));
}

test('formulář', { skip: !EDGE && 'Edge není nainstalovaný' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partneri-'));
  let r;
  try {
    const page = path.join(dir, 'test.html');
    fs.writeFileSync(page, `<!DOCTYPE html><meta charset="utf-8"><iframe width="1000" height="900"></iframe><pre id="o"></pre><script>${scenare}\nscenare(${JSON.stringify(pathToFileURL(app).href)});</script>`);
    const dom = execFileSync(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--allow-file-access-from-files', `--user-data-dir=${path.join(dir, 'profil')}`,
      '--virtual-time-budget=20000', '--dump-dom', pathToFileURL(page).href], { encoding: 'utf8', timeout: 50000, stdio: ['ignore', 'pipe', 'ignore'] });
    r = JSON.parse(decodeURIComponent(dom.match(/<pre id="o">([^<]+)</)[1]));
  } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Edge může profil chvíli držet */ } }

  await t.test('výchozí zadání', () => { assert.match(r.vychozi.n, /mužů$/); assert.match(r.vychozi.roz, /^Podle předpokladů/); assert.match(r.vychozi.funnel, /hrubý odhad/); });
  await t.test('přepnutí věku s prázdným „do“ zachová rozsah', () => { assert.deepEqual(r.prepnuti.pole, ['65', '35']); assert.deepEqual(r.tamZpet, ['30', '34']); });
  await t.test('výška: obrácený rozsah a metry', () => {
    assert.match(r.vyskaObracena.n, /^0 /); assert.match(r.vyskaObracena.roz, /větší než/); assert.match(r.vyskaObracena.vyska, /větší než/);
    assert.equal(r.vyskaMetry.n, r.vychozi.n); assert.match(r.vyskaMetry.vyska, /185 cm/);
  });
  await t.test('chybějící data se přiznají', () => {
    assert.match(r.planyPres44.vek, /40–44 let.*nemám data o plánech/);
    assert.equal(r.planyBezDat.n, 'Bez dat'); assert.match(r.planyBezDat.roz, /44 let/);
    assert.equal(r.prijemBezDat.n, 'Bez dat'); assert.match(r.prijemBezDat.roz, /74 let/);
  });
  await t.test('věk 100 znamená 100 a více', () => assert.match(r.sto.vek, /100 a více let/));
  await t.test('posiluje je průzkum, ne odhad', () => { assert.match(r.posiluje.funnel, /průzkum/); assert.doesNotMatch(r.posiluje.funnel, /hrubý odhad/); });
  await t.test('porovnání', () => {
    assert.match(r.nikdo.roz, /méně než jeden/);
    assert.match(r.porovnani, /Současné zadání má .*× víc.*od 185 cm.*od 180 cm/s);
    assert.match(r.prohozeno[0], /Uložené zadání má/); assert.equal(r.prohozeno[1], '185');
    assert.match(r.porBezDat, /nemám data/);
  });
  await t.test('moře: ryb je tolik, kolik má být, a přísnější podmínka je jen zhasíná', () => {
    assert.equal(r.more.pred, 15); assert.ok(r.more.po > 0 && r.more.po < 15 && r.more.stejne); assert.match(r.more.text, /1\s000 ryb.*31–35 let/);
    assert.equal(r.vzacne[0], 0); assert.match(r.vzacne[1], /takov/);
    assert.deepEqual(r.more.skryte, [false, false, false]); assert.deepEqual(r.skryteNula.slice(1), [false, false]);
  });
  await t.test('graf věku nepřeteče přes 100 let', () => assert.equal(r.sloupce, 21));
  await t.test('graf věku ukáže hodnotu pod prstem stejnou jako tabulka', () => {
    assert.match(r.cteni[0], /^45 let: .*mimo tvůj věk/); assert.ok(r.cteni[0].replace(': ', '').startsWith(r.cteni[1])); assert.equal(r.cteni[2], 1);
    assert.match(r.cteniOsa, /^V tvém věku/); assert.ok(r.ms < 1000, `překreslení ${r.ms} ms`);
  });
  await t.test('mapa vybírá kraj a druhé klepnutí ho zruší', () => {
    assert.equal(r.mapa[0], 14); assert.ok(r.mapa[2].startsWith(r.mapa[1] + ': ' + r.mapa[3]), r.mapa.join(' | ')); assert.equal(r.mapaZpet, '-1');
  });
  await t.test('žádná kombinace nevypíše nesmysl ani chybu', () => { assert.deepEqual(r.nesmysly, []); assert.deepEqual(r.chyby, []); });
});
test('partneri.html je sestavený z aktuálních zdrojů', () => {
  const nl = x => x.replace(/\r\n/g, '\n'), cti = f => nl(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'));
  assert.equal(nl(fs.readFileSync(app, 'utf8')), cti('index.html').replace(/<script src="([\w.]+)"><\/script>/g, (_, f) => '<script>\n' + cti(f) + '</script>'));
});
