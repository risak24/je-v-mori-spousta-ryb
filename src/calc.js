// Výpočet odhadu. Klasický skript (funguje přes file://), v Node se načte přes require.
(function (g) {
  'use strict';
  const SD = { M: 6.8, F: 6.2 };            // směrodatná odchylka výšky (cm), viz README
  const LIM = [24, 34, 44, 54, 64, 74, 100]; // horní meze věkových skupin z průzkumů
  const FILTRY = ['vyska', 'vzdelani', 'vztah', 'postava', 'koureni'];

  // distribuční funkce normálního rozdělení (Abramowitz–Stegun 7.1.26)
  function cdf(z) {
    const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }
  const clamp = x => Math.min(1, Math.max(0, x));
  const eduSurvey = e => (e === 3 ? 2 : e === 0 ? 0 : 1);

  // Které podmínky uživatel opravdu zadal
  function aktivni(p) {
    return FILTRY.filter(f => ({
      vyska: p.vyskaOd != null || p.vyskaDo != null,
      vzdelani: p.vzdelani > 0,
      vztah: p.jenVolni || p.stavy.some(x => !x),
      postava: p.postava !== 'any',
      koureni: p.nekurak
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
          if (on('vztah')) {
            const f = p.jenVolni ? clamp(D.volny[s][b5][eduSurvey(e)] * (u.vztah || 1)) : 1;
            let r = 0;
            for (let q = 0; q < 3; q++) if (p.stavy[q]) r += ps[q] * f;
            if (p.stavy[3] && !p.jenVolni) r += ps[3];
            w *= r;
          }
          if (on('postava')) {
            const x = u.postava || 1;
            w *= p.postava === 'svaly' ? clamp(D.posiluje[s][b][e] * x) * p.svalyPct / 100
              : p.postava === 'normalni' ? clamp(D.bmiNorm[s][b][e] * x)
                : 1 - clamp(D.obezni[s][b][e] / x);
          }
          if (on('koureni')) w *= 1 - clamp(D.kouri[s][b][e] / (u.koureni || 1));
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
    koureni: [[{ koureni: 0.85 }, { koureni: 1.15 }]]
  };
  function rozmezi(D, p) {
    const akt = aktivni(p), n = pocet(D, p, akt);
    if (!n) return [0, 0];
    // základ: podíly z roku 2021 na populaci 2025; a předpoklad nezávislosti podmínek
    const zaklad = 0.03 ** 2 + 0.08 ** 2 * Math.max(0, akt.length - 1);
    let lo = zaklad, hi = zaklad;
    for (const f of akt) for (const par of NEJISTOTY[f] || []) {
      const d = par.map(u => Math.log(Math.max(pocet(D, p, akt, u), 1e-9) / n));
      lo += Math.min(0, ...d) ** 2; hi += Math.max(0, ...d) ** 2;
    }
    return [n * Math.exp(-Math.sqrt(lo)), n * Math.exp(Math.sqrt(hi))];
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
    add('vek', { vekOd: Math.max(18, p.vekOd - 2), vekDo: Math.min(100, p.vekDo + 2) });
    if (p.vzdelani > 0) add('vzdelani', { vzdelani: p.vzdelani - 1 });
    return out.filter(x => x.pridano >= 0.5).sort((a, b) => b.pridano - a.pridano);
  }

  function obyvatel(D, kraj) { return kraj < 0 ? D.celkem.reduce((a, b) => a + b, 0) : D.celkem[kraj]; }

  g.PartneriCalc = { pocet, rozmezi, trychtyr, cena, ustupky, aktivni, obyvatel, cdf, SD };
  if (typeof module !== 'undefined') module.exports = g.PartneriCalc;
})(globalThis);
