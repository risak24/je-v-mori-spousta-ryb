"""Z veřejných tabulek sestaví malý agregát src/data.js pro appku.

Použití: python -X utf8 tools/pripravit_data.py <složka_se_staženými_daty>
Co a odkud stáhnout, je v README (sekce Data). Surová data (přes 2 GB) do repa nepatří.
"""
import csv, itertools, json, math, sys
from collections import defaultdict
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "src" / "data.js"
AGES = range(18, 101)          # 100 = 100 a více
SEXES = {"1": "M", "2": "F"}
# vzdělání: 0 základní, 1 vyučení bez maturity, 2 maturita (vč. VOŠ), 3 VŠ
EDU = {"001": 0, "002": 0, "003": 0, "105": 1, "008": 2, "121": 2, "202": 2, "203": 2,
       "011": 2, "015": 2, "012": 3, "013": 3, "014": 3}
# stav: 0 svobodný, 1 rozvedený, 2 vdovec, 3 v manželství / reg. partnerství
STAV = {"1": 0, "2": 3, "3": 1, "4": 2, "5": 3, "7": 1, "8": 2}
KRAJ_FIX = {"Hlavní město Praha": "Praha"}


def rows(name):
    with open(SRC / name, encoding="utf-8-sig", newline="") as h:
        yield from csv.DictReader(h)


def census(name, col, mapping, n):
    """{(pohlaví, kraj, věk): [počty]} jen pro kraje, bez 'nezjištěno'."""
    out = defaultdict(lambda: [0] * n)
    for r in rows(name):
        if r["uzemi_cis"] != "100" or r["pohlavi_kod"] not in SEXES or r[col] not in mapping:
            continue
        age = min(int(r["vek_txt"].split()[0]), 100)
        out[SEXES[r["pohlavi_kod"]], r["uzemi_txt"], age][mapping[r[col]]] += int(r["hodnota"])
    return out


def eurostat(name):
    d = json.loads((SRC / name).read_text(encoding="utf-8"))
    ids = d["id"]
    cats = []
    for k in ids:
        ix = d["dimension"][k]["category"]["index"]
        cats.append(sorted(ix, key=ix.get))
    for i, combo in enumerate(itertools.product(*cats)):
        v = d["value"].get(str(i))
        if v is not None:
            yield dict(zip(ids, combo)), v


def share(v, digits=4):
    s = sum(v)
    return [round(x / s, digits) for x in v]


# --- populace k 31. 12. 2025 ---
pop, total = defaultdict(int), defaultdict(int)
with open(SRC / "oby25.csv", encoding="utf-8", newline="") as h:
    for ind, _, _, sex, vek, vekc, uz, uzk, *_, hod in csv.reader(h):
        if "31. 12." not in ind:
            continue
        if vekc == "VEKC":
            if sex == "0":
                total[uz] = int(hod)
            continue
        if sex in SEXES and uz != "Česko":
            pop[SEXES[sex], uz, min(int(vek.split()[0]), 100)] += int(hod)
kraje = sorted(k for k in total if k != "Česko")

edu = census("vzd_vek.csv", "vzdelani_kod", EDU, 4)
stav = census("stav_vek1.csv", "stav_kod", STAV, 4)


def cr(table, s, a):
    return [sum(x) for x in zip(*(table[s, k, a] for k in kraje))]


def edu_age(a):
    """Vzdělání ze sčítání 2021 posunuté na rok 2025: po 30 se už skoro nemění, jde s ročníkem."""
    return a if a <= 30 else max(30, a - 5)


def local(table, s, k, a):
    v = table[s, k, a]
    return v if sum(v) >= 200 else cr(table, s, a)


D = {"kraje": [KRAJ_FIX.get(k, k) for k in kraje], "celkem": [total[k] for k in kraje],
     "vekOd": 18, "pop": {}, "edu": {}, "stav": {}}
for s in "MF":
    D["pop"][s] = [[pop[s, k, a] for a in AGES] for k in kraje]
    D["edu"][s] = [[share(local(edu, s, k, edu_age(a))) for a in AGES] for k in kraje]
    D["stav"][s] = [[share(local(stav, s, k, a)) for a in AGES] for k in kraje]

# --- výška: průměr ročníku (NCD-RisC), po 1996 konstantní ---
H = {}
for r in rows("h1.csv"):
    H[int(r["Year"])] = (float(r["Men"]), float(r["Women"]))
D["vyska"] = {s: [round(H[min(max(2025 - a, 1896), 1996)][i], 2) for a in AGES] for i, s in enumerate("MF")}

# --- život v páru (sčítání 2021, Eurostat cens_21fe_r2 + cens_21mh) ---
E3 = {"ED0": 0, "ED1": 0, "ED2": 0, "ED3": 1, "ED4": 1, "ED5": 2, "ED6": 2, "ED7": 2, "ED8": 2}
BANDS5 = [(15, 19), *((x, x + 4) for x in range(20, 85, 5))]
fe = defaultdict(lambda: [0, 0])   # [v páru, známý stav]
for r, v in eurostat("fe.json"):
    if r["sex"] in "MF" and r["isced11"] in E3 and r["hhstatus"] in ("CPL", "PAR1", "CH_PAR", "NAP"):
        c = fe[r["sex"], r["age"], E3[r["isced11"]]]
        c[1] += v
        c[0] += v if r["hhstatus"] == "CPL" else 0
mh = {(r["sex"], r["marsta"], r["hhstatus"]): v for r, v in eurostat("mh.json")}
D["volny"], delta = {}, {}
for s in "MF":
    delta[s] = mh[s, "MAR_REP", "NFAM"] / mh[s, "MAR_REP", "PRV"]
    out = []
    for lo, hi in BANDS5 + [(85, 100)]:
        key = "Y_GE85" if lo == 85 else f"Y{lo}-{hi}"
        st = [sum(x) for x in zip(*(cr(stav, s, a) for a in range(max(lo, 18), hi + 1)))]
        m = st[3] / sum(st)
        line = []
        for e in range(3):
            cpl, n = fe[s, key, e]
            line.append(round(min(1, max(0, (1 - cpl / n - m * delta[s]) / (1 - m))), 4))
        out.append(line)
    D["volny"][s] = out
D["oddel"] = {s: round(delta[s], 4) for s in "MF"}  # manželé, kteří nežijí v rodině; podle věku se to neví

# --- rodinný stav k 1. 1. 2025: krajský profil ze sčítání posunutý na celostátní podíly z evidence ---
# („volny“ výše je podíl uvnitř nesezdaných v roce 2021, proto se počítá ještě z původních dat)
MAR = {"SIN": 0, "DIV": 1, "DISLUN": 1, "WID": 2, "DTHLUN": 2, "MAR": 3, "REP": 3}
nat = defaultdict(lambda: [0] * 4)
for r, v in eurostat("mar.json"):
    if r["time"] == "2025" and r["sex"] in "MF" and r["marsta"] in MAR and r["age"][1:].isdigit():
        nat[r["sex"], int(r["age"][1:])][MAR[r["marsta"]]] += v
for s in "MF":
    for i, a in enumerate(AGES):
        cil = nat[s, a]
        if sum(cil) < 1000:
            continue
        cil = share(cil, 6)
        w = [D["pop"][s][k][i] for k in range(len(kraje))]
        tab = [D["stav"][s][k][i] for k in range(len(kraje))]
        # iterace: řádky dají 1, vážený průměr krajů dá celostátní podíl
        for _ in range(8):
            now = [sum(x * t[q] for x, t in zip(w, tab)) / sum(w) for q in range(4)]
            tab = [share([t[q] * cil[q] / now[q] if now[q] else 0 for q in range(4)], 6) for t in tab]
        for k, t in enumerate(tab):
            D["stav"][s][k][i] = [round(x, 4) for x in t]

# --- EHIS 2019 (posilování, BMI, kouření) + NAUTA 2025 ---
BANDS = ["Y18-24", "Y25-34", "Y35-44", "Y45-54", "Y55-64", "Y65-74", "Y_GE75"]
LIM = [(18, 24), (25, 34), (35, 44), (45, 54), (55, 64), (65, 74), (75, 100)]


def ehis(name, dim, val):
    return {(r["sex"], r["age"], r["isced11"]): v for r, v in eurostat(name)
            if r["time"] == "2019" and r["unit"] == "PC" and r[dim] == val}


def edu_weights(s, lim):
    w = [0.0] * 4
    for i, a in enumerate(AGES):
        if lim[0] <= a <= lim[1]:
            for ki in range(len(kraje)):
                for e in range(4):
                    w[e] += D["pop"][s][ki][i] * D["edu"][s][ki][i][e]
    return [x / sum(w) for x in w]


def spread(marginal, ratio, s):
    """Rozdělí hodnotu věkové skupiny podle vzdělání tak, aby průměr skupiny zůstal zachován."""
    out = []
    for p, lim in zip(marginal, LIM):
        w = edu_weights(s, lim)
        mean = sum(a * b for a, b in zip(w, ratio))
        out.append([round(min(0.98, p * r / mean), 4) for r in ratio])
    return out


def from_ehis(name, dim, val):
    t, out = ehis(name, dim, val), {}
    for s in "MF":
        r = [t[s, "Y_GE18", e] for e in ("ED0-2", "ED3_4", "ED3_4", "ED5-8")]
        out[s] = spread([t[s, b, "TOTAL"] / 100 for b in BANDS], r, s)
        print(val, s, "poměr dle vzdělání", r)
    return out


D["posiluje"] = from_ehis("es_hlth_ehis_pe9e.json", "physact", "MV_MSC")
D["bmiNorm"] = from_ehis("es_hlth_ehis_bm1e.json", "bmi", "BMI18P5-24")
D["obezni"] = from_ehis("es_hlth_ehis_bm1e.json", "bmi", "BMI_GE30")

NAUTA_SEX, NAUTA_EDU = {"M": .257, "F": .186}, [30.5, 30.5, 18.6, 13.8]
sm = ehis("es_hlth_ehis_sk1e.json", "smoking", "SM_CUR")
D["kouri"] = {}
for s in "MF":
    n = [sum(D["pop"][s][k][i] for k in range(len(kraje)) for i, a in enumerate(AGES) if lo <= a <= hi) for lo, hi in LIM]
    base = [sm[s, b, "TOTAL"] for b in BANDS]
    avg = sum(a * b for a, b in zip(n, base)) / sum(n)
    D["kouri"][s] = spread([x / avg * NAUTA_SEX[s] for x in base], NAUTA_EDU, s)

# --- děti: podíl bezdětných podle stavu a vzdělání (ženy, sčítání 2021) ---
EDU_D = {"001": 0, "117": 0, "105": 1, "132": 2, "130": 2, "109": 3}
det = defaultdict(lambda: [0, 0])
for r in rows("zeny_deti.csv"):
    if r["uzemi_cis"] == "97" and r["stav_kod"] in STAV and r["vzdelani_kod"] in EDU_D and r["pocet_deti_kod"] not in ("", "99") and r["pocet_deti_txt"] != "Nezjištěno":
        lo = int(r["vek_txt"].split()[0])
        for e in (EDU_D[r["vzdelani_kod"]], "vše"):
            c = det[lo, STAV[r["stav_kod"]], e]
            c[1] += int(r["hodnota"])
            c[0] += int(r["hodnota"]) if r["pocet_deti_txt"].strip() == "0" else 0


def bezdetna(a, q, e):
    """Podíl bezdětných žen ve věku a; mezi středy pětiletých skupin lineárně."""
    def band(lo):
        c = det[lo, q, e]
        c = c if c[1] >= 100 else det[lo, q, "vše"]
        return c[0] / c[1] if c[1] else 1.0
    x = min(max(a, 17), 82) - 2
    lo = min(75, x // 5 * 5)
    t = min(1, (x - lo) / 5)
    return band(lo) * (1 - t) + band(lo + 5) * t


D["bezdeti"] = {}
for s in "MF":
    # muži: stejný podíl jako u žen téhož stavu a vzdělání o 3 roky mladších (průměrný věkový rozdíl rodičů)
    # muži bez maturity: podle studie Nývlt 2019 je jich ve 40–64 letech bezdětných 19 % (u žen tatáž studie
    # 11 %, sčítání 8 %), samotný převod ze žen dává jen 9,5 %; podíl otců proto snižuje koeficient 0,92
    otcu = lambda e: 0.92 if s == "M" and e <= 1 else 1
    D["bezdeti"][s] = [[[round(1 - otcu(e) * (1 - bezdetna((a if a <= 45 else max(45, a - 5)) - (3 if s == "M" else 0), q, e)), 3)
                         for q in range(4)] for e in range(4)] for a in AGES]

# --- příjem: mzdy zaměstnanců 2025 (ČSÚ 110026-26) × míra zaměstnanosti 2025 (Eurostat) ---
def sheet(n):
    import openpyxl
    ws = openpyxl.load_workbook(SRC / "mzdy" / f"11002626{n}.xlsx", data_only=True).worksheets[0]
    return [[x for x in r if x is not None] for r in ws.iter_rows(values_only=True)]


def pick(table, start):
    return next(r for r in table if r and str(r[0]).strip().lower().startswith(start))


a03, a04, a18, a23, b01 = (sheet(x) for x in ("a03", "a04", "a18", "a23", "b01"))
# pět skupin mezd: základní, vyučení, maturita, VOŠ+Bc., Mgr. a výš
MZ = ["základní", "střední bez", "střední s", "vyšší odb", "vysokoškol"]
VEKM = ["od 20 do", "od 25 do", "od 30 do", "od 35 do", "od 40 do", "od 45 do", "od 50 do", "od 55 do", "od 60 do", "od 65 a"]
Z = [-1.644854, -1.281552, -0.674490, 0, 0.674490, 1.281552, 1.644854]
D["mzdaZ"] = Z
D["mzdaQ"] = [[round(math.log(x), 4) for x in pick(a18, m)[2:9]] for m in MZ]
# mediány: sloupce 10-12 = celkem, muži, ženy
med3 = lambda r: dict(zip("TMF", r[10:13]))
allm = med3(pick(a03, "c e l k"))
cnt, avg = {}, {}
for i, r in enumerate(a23):
    if r and any(str(r[0]).startswith(v) for v in VEKM):
        v = next(v for v in VEKM if str(r[0]).startswith(v))
        cnt[v], avg[v] = r[3:8], [x for x in a23[i + 1] if isinstance(x, (int, float))][1:6]
tot_avg = [x for x in a23[a23.index(pick(a23, "c e l k")) + 1] if isinstance(x, (int, float))][1:6]
D["mzdaVek"], D["mzdaBc"], D["mzdaKraj"], D["prace"] = {}, [], {}, {}
for v in VEKM:
    D["mzdaBc"].append(round(cnt[v][3] / (cnt[v][3] + cnt[v][4]), 4))
for s in "MF":
    D["mzdaVek"][s] = []
    for v in VEKM:
        m = med3(pick(a03, v))
        sex = (m[s] / m["T"]) / (allm[s] / allm["T"])
        row = []
        for j, name in enumerate(MZ):
            e = med3(pick(a04, name))
            row.append(round(e[s] / e["T"] * avg[v][j] / tot_avg[j] * sex, 4))
        D["mzdaVek"][s].append(row)
    # krajský rozdíl očištěný o to, že třeba v Praze je víc vysokoškoláků
    med_e = [med3(pick(a04, MZ[j]))[s] for j in (0, 1, 2, 4)]

    def skladba(ks):
        w = [sum(D["pop"][s][k][i] * D["edu"][s][k][i][e] for k in ks for i in range(7, 47)) for e in range(4)]
        return sum(a * b for a, b in zip(w, med_e)) / sum(w)
    cr_s, out = skladba(range(len(kraje))), []
    for ki, k in enumerate(kraje):
        r = pick(b01, "hl. m. praha" if k == "Hlavní město Praha" else k.lower())
        out.append(round(r[11 + "MF".index(s) + 1] / allm[s] / (skladba([ki]) / cr_s), 4))
    D["mzdaKraj"][s] = out
er = {(r["sex"], r["age"], r["isced11"]): v / 100 for r, v in eurostat("er.json")}
for s in "MF":
    D["prace"][s] = []
    for lo in range(15, 75, 5):
        b = f"Y{lo}-{lo + 4}"
        D["prace"][s].append([round(er.get((s, b, e), er.get((s, b, "TOTAL"), 0)), 3) for e in ("ED0-2", "ED3_4", "ED5-8")])
    print("zaměstnanost", s, D["prace"][s], "\nkraj", D["mzdaKraj"][s])

# Kalibrace: rozdíly podle věku, vzdělání a kraje se v percentilech částečně počítají dvakrát.
# Posun a zúžení rozdělení se proto nastaví tak, aby celek seděl na tabulku A11 (pásma mezd podle pohlaví).
def band_shares(col):
    out, cum = [], 0.0
    for r in sheet("a11"):
        lab = str(r[0]).replace(" ", "") if r else ""
        if lab.startswith("do16000"):
            cum += r[col]
            out.append((16000, 1 - cum / 100))
        elif "-" in lab and lab.split("-")[0].isdigit():
            cum += r[col]
            out.append((int(lab.split("-")[1]), 1 - cum / 100))
    return [x for x in out if x[0] in (24000, 30000, 36000, 42000, 50000, 60000, 70000, 80000, 90000, 100000)]


def tail(q, l, c):
    l = q[3] + (l - q[3]) / c
    i = 0
    while i < 5 and l > q[i + 1]:
        i += 1
    z = Z[i] + (l - q[i]) / (q[i + 1] - q[i]) * (Z[i + 1] - Z[i])
    return 0.5 * math.erfc(z / math.sqrt(2))


D["mzdaKal"] = {}
for s in "MF":
    groups = defaultdict(float)
    for ki in range(len(kraje)):
        for i, a in enumerate(AGES):
            if not 20 <= a <= 74:
                continue
            v = min(9, a // 5 - 4)
            for e in range(4):
                w = D["pop"][s][ki][i] * D["edu"][s][ki][i][e] * D["prace"][s][a // 5 - 3][[0, 1, 1, 2][e]]
                for j, part in ([(e, 1)] if e < 3 else [(3, D["mzdaBc"][v]), (4, 1 - D["mzdaBc"][v])]):
                    groups[j, round(math.log(D["mzdaVek"][s][v][j] * D["mzdaKraj"][s][ki]), 2)] += w * part
    tot, target = sum(groups.values()), band_shares("MF".index(s) + 2)

    def err(sc, c):
        return sum((sum(w * tail(D["mzdaQ"][j], math.log(x) - f - math.log(sc), c) for (j, f), w in groups.items()) / tot - y) ** 2 for x, y in target)
    best = min((err(sc / 100, c / 100), sc / 100, c / 100) for sc in range(88, 106) for c in range(80, 106, 2))
    D["mzdaKal"][s] = best[1:]
    print("kalibrace mezd", s, best[1:], "střední odchylka", round(math.sqrt(best[0] / len(target)), 4))

# --- obrysy krajů (Natural Earth, volné dílo), zjednodušené po společných hranicích, aby mezi kraji nevznikly mezery ---
def zjednodus(b, tol):
    (x0, y0), (x1, y1) = b[0], b[-1]
    dl = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
    d = [abs((x1 - x0) * (y0 - y) - (x0 - x) * (y1 - y0)) / dl if dl else ((x - x0) ** 2 + (y - y0) ** 2) ** 0.5 for x, y in b[1:-1]]
    if not d or max(d) <= tol:
        return [b[0], b[-1]]
    i = d.index(max(d)) + 1
    return zjednodus(b[:i + 1], tol)[:-1] + zjednodus(b[i:], tol)

ISO = {"PR": "Praha", "JM": "Jihomoravský kraj", "JC": "Jihočeský kraj", "KA": "Karlovarský kraj", "VY": "Kraj Vysočina", "KR": "Královéhradecký kraj", "LI": "Liberecký kraj",
       "MO": "Moravskoslezský kraj", "OL": "Olomoucký kraj", "PA": "Pardubický kraj", "PL": "Plzeňský kraj", "ST": "Středočeský kraj", "ZL": "Zlínský kraj", "US": "Ústecký kraj"}
geo = {ISO[f["iso"][-2:]]: [[tuple(b) for b in r[:-1]] for r in f["geometry"]["coordinates"]] for f in json.loads((SRC / "kraje_ne.json").read_text(encoding="utf-8"))}
SIR = 0.6448  # cos 49,85°, aby kilometr na šířku i na výšku byl stejně dlouhý
xs, ys = zip(*(b for rs in geo.values() for r in rs for b in r))
mer = 600 / ((max(xs) - min(xs)) * SIR)
kde = defaultdict(set)
for k, rs in geo.items():
    for r in rs:
        for b in r:
            kde[b].add(k)
D["mapa"] = {"box": [600, round((max(ys) - min(ys)) * mer)], "d": []}
for k in D["kraje"]:
    cesta = ""
    for r in geo[k]:
        n = len(r)
        # uzel = bod, kde se mění dvojice sousedů; tam se hranice dělí stejně z obou stran
        uzly = [i for i in range(n) if kde[r[i]] != kde[r[i - 1]] and len(kde[r[i]]) > len(kde[r[i - 1]]) or kde[r[i]] != kde[r[(i + 1) % n]] and len(kde[r[i]]) > len(kde[r[(i + 1) % n]])]
        if len(uzly) < 2:
            uzly = sorted([r.index(min(r)), r.index(max(r))])
        body = []
        for a, b in zip(uzly, uzly[1:] + [uzly[0] + n]):
            usek = [r[i % n] for i in range(a, b + 1)]
            obr = usek[0] > usek[-1]
            usek = [((x - min(xs)) * SIR * mer, (max(ys) - y) * mer) for x, y in (usek[::-1] if obr else usek)]
            usek = zjednodus(usek, 0.7)
            body += (usek[::-1] if obr else usek)[:-1]
        cesta += "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in body) + "Z"
    D["mapa"]["d"].append(cesta)

# zaokrouhlené podíly musí dát přesně 1, jinak by podmínka mohla lidi „přidat“
for tab in ("edu", "stav"):
    for s in "MF":
        for kraj in D[tab][s]:
            for v in kraj:
                j = v.index(max(v))
                v[j] = round(1 - sum(x for i, x in enumerate(v) if i != j), 4)

OUT.write_text("// Vygenerováno: tools/pripravit_data.py – neupravovat ručně\n(function (g) {\n  g.PARTNERI_DATA = "
               + json.dumps(D, ensure_ascii=False, separators=(",", ":"))
               + ";\n  if (typeof module !== 'undefined') module.exports = g.PARTNERI_DATA;\n})(globalThis);\n", encoding="utf-8")

# --- kontroly ---
allpop = sum(pop.values())
print("kraje", len(kraje), D["kraje"])
print("součet krajů", allpop, "ČR celkem", total["Česko"], "součet celkem", sum(D["celkem"]))
assert allpop == total["Česko"] == sum(D["celkem"])
print("sčítání 15+ se známým vzděláním", sum(map(sum, edu.values())), "stav", sum(map(sum, stav.values())))
for s in "MF":
    print(s, "33 let vzdělání ČR", share(cr(edu, s, 30)), "stav", share(cr(stav, s, 33)), "delta", round(delta[s], 3))
    print("  volný", D["volny"][s][2:6], "\n  posiluje", D["posiluje"][s][1], "kouří", D["kouri"][s][1], "výška", D["vyska"][s][15])
print("data.js", OUT.stat().st_size)
