// Výpočet odhadu. Klasický skript (funguje přes file://), v Node se načte přes require.
(function (g) {
  'use strict';
  const SD = { M: 6.8, F: 6.2 };            // směrodatná odchylka výšky (cm), viz README
  const LIM = [24, 34, 44, 54, 64, 74, 100]; // horní meze věkových skupin z průzkumů
  const FILTRY = ['vyska', 'vzdelani', 'vztah', 'postava', 'koureni', 'prijem', 'deti'];
  // „Bezdětní 2025“ (VÚPSV, Zpráva o rodině 2026, graf 7.2), věk 25–29, 30–34, 35–39, 40–44; zbytek do 1 neví nebo neodpověděl
  const PLANY = {
    chce: { M: [0.72, 0.69, 0.59, 0.53], F: [0.76, 0.60, 0.51, 0.39] },
    nechce: { M: [0.12, 0.18, 0.21, 0.26], F: [0.13, 0.27, 0.34, 0.52] }
  };

  // distribuční funkce normálního rozdělení (Abramowitz–Stegun 7.1.26)
  function cdf(z) {
    const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }
  const clamp = x => Math.min(1, Math.max(0, x));
  const eduSurvey = e => (e === 3 ? 2 : e === 0 ? 0 : 1);

  // Podíl zaměstnanců se mzdou aspoň `x`: percentily ČSÚ převedené na normální škálu, mezi nimi přímka
  function nadMzdou(D, q, x, zuzeni) {
    const l = q[3] + (Math.log(x) - q[3]) / zuzeni, z = D.mzdaZ;
    let i = 0;
    while (i < z.length - 2 && l > q[i + 1]) i++;
    return 1 - cdf(z[i] + (l - q[i]) / (q[i + 1] - q[i]) * (z[i + 1] - z[i]));
  }
  // Podíl všech lidí (včetně nepracujících) s hrubým příjmem z práce aspoň `x`
  function prijem(D, s, k, age, e, x) {
    if (age >= 75) return 0;
    const v = Math.min(9, Math.max(0, Math.floor(age / 5) - 4)), [posun, zuzeni] = D.mzdaKal[s];
    const nad = j => nadMzdou(D, D.mzdaQ[j], x / (D.mzdaVek[s][v][j] * D.mzdaKraj[s][k] * posun), zuzeni);
    const bc = D.mzdaBc[v];
    return D.prace[s][Math.floor(age / 5) - 3][eduSurvey(e)] * (e < 3 ? nad(e) : bc * nad(3) + (1 - bc) * nad(4));
  }

  // Podíl lidí daného věku, vzdělání a stavu, kteří splní podmínku na děti (u.deti posouvá podíl bezdětných)
  function deti(D, s, age, e, q, volba, u) {
    const bez = clamp(D.bezdeti[s][age - D.vekOd][e][q] * (u.deti || 1));
    if (volba === 'ma') return 1 - bez;
    if (volba === 'nema') return bez;
    if (age > 44) return 0;             // průzkum plánů dál nesahá
    return bez * clamp(PLANY[volba][s][Math.min(3, Math.max(0, Math.floor(age / 5) - 5))] * (u.plan || 1));
  }

  // Nejvyšší věk, pro který jsou k zadaným podmínkám data: plány na děti do 44 let, mzdy do 74
  function vekMax(p) { return ['chce', 'nechce'].includes(p.deti) ? 44 : p.prijemOd > 0 ? 74 : 100; }

  // Které podmínky uživatel opravdu zadal
  function aktivni(p) {
    return FILTRY.filter(f => ({
      vyska: p.vyskaOd != null || p.vyskaDo != null,
      vzdelani: p.vzdelani > 0,
      vztah: p.jenVolni || p.stavy.some(x => !x),
      postava: p.postava !== 'any',
      koureni: p.nekurak,
      prijem: p.prijemOd > 0,
      deti: p.deti !== 'any'
    })[f]);
  }

  // Počet lidí; `jen` = které podmínky použít, `u` = posuny pro odhad rozmezí
  function pocet(D, p, jen, u) {
    jen = jen || aktivni(p); u = u || {};
    // 'X' = muži i ženy, součet obou
    if (p.pohlavi === 'X') return pocet(D, { ...p, pohlavi: 'M' }, jen, u) + pocet(D, { ...p, pohlavi: 'F' }, jen, u);
    const on = f => jen.includes(f), s = p.pohlavi, sd = SD[s] + (u.sd || 0);
    const kraje = p.kraj < 0 ? D.kraje.map((_, i) => i) : [p.kraj];
    let sum = 0;
    for (let age = Math.max(p.vekOd, D.vekOd); age <= Math.min(p.vekDo, 100); age++) {
      const i = age - D.vekOd, b = LIM.findIndex(l => age <= l);
      const b5 = Math.min(14, Math.floor(age / 5) - 3);
      let h = 1;
      if (on('vyska')) {
        // „185 cm“ znamená naměřených 184,5 a víc
        const m = D.vyska[s][i] + (u.vyska || 0);
        h = (p.vyskaDo == null ? 1 : cdf((p.vyskaDo + 0.5 - m) / sd)) - (p.vyskaOd == null ? 0 : cdf((p.vyskaOd - 0.5 - m) / sd));
        h = Math.max(0, h);
      }
      for (const k of kraje) {
        const n = D.pop[s][k][i], pe = D.edu[s][k][i], ps = D.stav[s][k][i];
        for (let e = 0; e < 4; e++) {
          if (on('vzdelani') && e < p.vzdelani) continue;
          let w = n * pe[e] * h;
          if (on('vztah') || on('deti')) {
            // rodinný stav a děti spolu souvisejí, proto se sčítá přes jednotlivé stavy
            const vz = on('vztah'), volni = vz && p.jenVolni;
            const f = volni ? clamp(D.volny[s][b5][eduSurvey(e)] * (u.vztah || 1)) : 1;
            let r = 0;
            for (let q = 0; q < 4; q++) {
              if (vz && !p.stavy[q]) continue;
              const x = q < 3 ? ps[q] * f : ps[3] * (volni ? clamp(D.oddel[s] * (u.vztah || 1)) : 1);
              r += x * (on('deti') ? deti(D, s, age, e, q, p.deti, u) : 1);
            }
            w *= r;
          }
          if (on('postava')) {
            const x = u.postava || 1;
            w *= p.postava === 'svaly' ? clamp(D.posiluje[s][b][e] * x) * p.svalyPct / 100
              : p.postava === 'posiluje' ? clamp(D.posiluje[s][b][e] * x)
              : p.postava === 'normalni' ? clamp(D.bmiNorm[s][b][e] * x)
                : 1 - clamp(D.obezni[s][b][e] / x);
          }
          if (on('koureni')) w *= 1 - clamp(D.kouri[s][b][e] / (u.koureni || 1));
          if (on('prijem')) w *= prijem(D, s, k, age, e, p.prijemOd / (u.prijem || 1));
          sum += w;
        }
      }
    }
    return sum;
  }

  // Rozmezí: každá nejistota zvlášť, odchylky složené jako odmocnina součtu čtverců
  const NEJISTOTY = {
    vyska: [[{ vyska: -0.7 }, { vyska: 0.7 }], [{ sd: -0.4 }, { sd: 0.4 }]],
    vztah: [[{ vztah: 0.88 }, { vztah: 1.05 }]],
    postava: [[{ postava: 0.75 }, { postava: 1.25 }]],
    koureni: [[{ koureni: 0.85 }, { koureni: 1.15 }]],
    prijem: [[{ prijem: 0.93 }, { prijem: 1.07 }]],
    deti: [[{ deti: 0.93 }, { deti: 1.07 }], [{ plan: 0.85 }, { plan: 1.15 }]]
  };
  function rozmezi(D, p) {
    const akt = aktivni(p), n = pocet(D, p, akt);
    if (!n) return [0, 0];
    if (!akt.length) return [n, n];     // jen věk a místo: počet podle ČSÚ, žádný odhad
    // základ: podíly z roku 2021 na populaci 2025; a předpoklad nezávislosti podmínek
    const zaklad = 0.03 ** 2 + 0.08 ** 2 * Math.max(0, akt.length - 1);
    let lo = zaklad, hi = zaklad;
    for (const f of akt) for (const par of NEJISTOTY[f] || []) {
      const d = par.map(u => Math.log(Math.max(pocet(D, p, akt, u), 1e-9) / n));
      lo += Math.min(0, ...d) ** 2; hi += Math.max(0, ...d) ** 2;
    }
    // podíl „svaly jsou vidět“ je můj odhad: posuvník určuje střed, u výchozích 40 % to dá 25–60 %
    if (p.postava === 'svaly') { lo += Math.log(25 / 40) ** 2; hi += Math.log(Math.max(1, Math.min(60 / 40, 100 / p.svalyPct))) ** 2; }
    return [n * Math.exp(-Math.sqrt(lo)), Math.min(pocet(D, p, []), n * Math.exp(Math.sqrt(hi)))];
  }

  function trychtyr(D, p) {
    const akt = aktivni(p), out = [{ krok: 'zaklad', n: pocet(D, p, []) }];
    akt.forEach((f, i) => out.push({ krok: f, n: pocet(D, p, akt.slice(0, i + 1)) }));
    return out;
  }

  // Kolikrát víc lidí by bylo, kdyby podmínka zmizela
  function cena(D, p) {
    const akt = aktivni(p), n = pocet(D, p, akt);
    return akt.map(f => ({ krok: f, n: pocet(D, p, akt.filter(x => x !== f)) }))
      .map(x => ({ ...x, krat: n > 0 ? x.n / n : Infinity })).sort((a, b) => b.n - a.n);
  }

  // Drobné ústupky
  function ustupky(D, p) {
    const n = pocet(D, p), out = [];
    const add = (typ, zmena) => out.push({ typ, zmena, pridano: pocet(D, { ...p, ...zmena }) - n });
    if (p.vyskaOd != null) add('vyskaOd', { vyskaOd: p.vyskaOd - 5 });
    if (p.vyskaDo != null) add('vyskaDo', { vyskaDo: p.vyskaDo + 5 });
    add('vek', { vekOd: Math.max(18, p.vekOd - 2), vekDo: Math.min(vekMax(p), p.vekDo + 2) });
    if (p.prijemOd > 0) add('prijemOd', { prijemOd: Math.max(0, p.prijemOd - 10000) });
    if (p.vzdelani > 0) add('vzdelani', { vzdelani: p.vzdelani - 1 });
    return out.filter(x => x.pridano >= 0.5).sort((a, b) => b.pridano - a.pridano);
  }

  // Počty po jednotlivých letech a po krajích, ostatní podmínky zůstávají
  function podleVeku(D, p, od, po) {
    const out = [];
    for (let a = od; a <= po; a++) out.push({ vek: a, n: pocet(D, { ...p, vekOd: a, vekDo: a }) });
    return out;
  }
  function podleKraju(D, p) { return D.kraje.map((_, k) => { const n = pocet(D, { ...p, kraj: k }); return { kraj: k, n, podil: n / D.celkem[k] }; }); }

  function obyvatel(D, kraj) { return kraj < 0 ? D.celkem.reduce((a, b) => a + b, 0) : D.celkem[kraj]; }

  g.PartneriCalc = { pocet, rozmezi, trychtyr, cena, ustupky, aktivni, vekMax, podleVeku, podleKraju, obyvatel, cdf, prijem, SD };
  if (typeof module !== 'undefined') module.exports = g.PartneriCalc;
})(globalThis);
