"""Z veřejných tabulek sestaví malý agregát src/data.js pro appku.

Použití: python -X utf8 tools/pripravit_data.py <složka_se_staženými_daty>
Co a odkud stáhnout, je v README (sekce Data). Surová data (přes 2 GB) do repa nepatří.
"""
import csv, itertools, json, sys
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
