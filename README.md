# Je v moři spousta ryb?

Zadáš, jakého partnera nebo partnerku hledáš, a appka odhadne, kolik takových lidí v ČR žije.

**Spuštění:** otevři `partneri.html` v prohlížeči. Nic se neinstaluje a zadané údaje nikam neodcházejí. Zadání se ukládá do adresy stránky, takže ho vrátí záložka nebo zkopírovaný odkaz.

## Vývoj
- `src/` – stránka, výpočet (`calc.js`) a data (`data.js`, generovaná)
- `node tools/sestavit.js` – složí `src/` do `partneri.html`
- `node --test "tests/*.test.js"` – testy výpočtu a formuláře (formulář se zkouší v Edge na pozadí, bez Edge se přeskočí)

## Data
Všechny zdroje jsou veřejné. Obnova: stáhni soubory do jedné složky pod uvedenými názvy a spusť
`python -X utf8 tools/pripravit_data.py <složka>`, pak `node tools/sestavit.js`.

| Soubor | Zdroj |
|---|---|
| `oby25.csv` | [ČSÚ OBY02B](https://data.csu.gov.cz/opendata/sady/OBY02B/distribuce/csv) (690 MB), jen řádky roku 2025 pro ČR a kraje, bez hlavičky: `grep '"2025","2025"' OBY02B.csv \| grep -E '"CZ0[0-9]{2}"\|"CZ"'` |
| `vzd_vek.csv` | [Sčítání 2021](https://csu.gov.cz/produkty/vysledky-scitani-2021-otevrena-data), `sldb2021_vzdelani_vek_pohlavi.csv` |
| `stav_vek1.csv` | totéž, `sldb2021_stav_vek1_pohlavi.csv` |
| `mar.json` | Eurostat API `demo_pjanmarsta`, `geo=CZ&sinceTimePeriod=2024`: rodinný stav k 1. 1. 2025 (kraje mají profil ze sčítání) |
| `fe.json`, `mh.json` | Eurostat API (`…/statistics/1.0/data/<kód>?geo=CZ&lang=EN`), `cens_21fe_r2` a `cens_21mh` |
| `es_hlth_ehis_pe9e.json`, `…_bm1e.json`, `…_sk1e.json` | Eurostat API, EHIS 2019: posilování, BMI, kouření |
| `h1.csv` | [Výška podle ročníku, NCD-RisC](https://ourworldindata.org/grapher/average-height-by-year-of-birth) (OWID, `.csv?csvType=filtered&country=~CZE`) |
| `zeny_deti.csv` | Sčítání 2021, `sldb2021_zeny_stav_vzdelani_vek_deti.csv` (stačí řádky za celou ČR) |
| `mzdy/11002626*.xlsx` | [Struktura mezd zaměstnanců 2025](https://csu.gov.cz/produkty/struktura-mezd-zamestnancu-2025), rozbalený ZIP (skript potřebuje `openpyxl`) |
| `kraje_ne.json` | [Natural Earth](https://www.naturalearthdata.com/) 1 : 10 mil., `admin_1_states_provinces` (volné dílo), jen české kraje jako seznam `{name, iso, geometry}` |
| `er.json` | Eurostat API `lfsa_ergaed`, `geo=CZ&time=2025`: zaměstnanost podle vzdělání |
| v kódu | [Zpráva o rodině 2026](https://mpsv.gov.cz/cms/documents/6cfcfeb9-c2bf-cf3b-74d4-8e1ef5afb8d7/Zpr%C3%A1va%20o%20rodin%C4%9B%202026.pdf), graf 7.2: plány bezdětných 25–44 let |
| v kódu | [NAUTA 2025, SZÚ](https://szu.gov.cz/wp-content/uploads/2026/05/Nauta-2025.pdf): kouření podle pohlaví a vzdělání |

## Jak to počítá
Sčítá přes věk (po roce) × kraj × vzdělání: počet lidí × podíly ostatních podmínek pro danou skupinu.

- **Vzdělání** po 30. roce věku jde s ročníkem (sčítání 2021 posunuté o 5 let).
- **Výška:** normální rozdělení. Odchylka 6,8 cm u mužů vychází z [měření vojáků 2000–2001](https://mmsl.cz/pdfs/mms/2003/05/05.pdf) (6,5–7,1), 6,2 cm u žen je předpoklad. „185 cm“ znamená 184,5 a víc. Ročníky po 1996 mají průměr ročníku 1996.
- **Nežije s partnerem** je dopočtené tak, aby se nebilo s rodinným stavem. Kdo má partnera, ale nebydlí s ním, se počítá jako bez partnera. Patří sem i manželé žijící mimo rodinu (4,9 % ženatých, 2,9 % vdaných, stejně pro každý věk).
- **Příjem** = zaměstnanost × rozdělení mezd podle vzdělání, posunuté podle věku, pohlaví a kraje a zkalibrované na pásma mezd podle pohlaví (tabulka A11). Ověřeno na tabulkách A14 a A15. Mzdy jsou jen za úvazky od 30 hodin, podnikatelé se berou jako zaměstnanci, nepracující mají nulu, lidé od 75 let se nepočítají.
- **Děti:** ženy podle věku, stavu a vzdělání ze sčítání. Muži jsou odhad z žen o 3 roky mladších, u mužů bez maturity zvýšený podle studie Nývlt 2019 ([VÚPSV](https://katalog.vupsv.cz/fulltext/vz_487.pdf), s. 19). Plány znají jen bezdětné 25–44 let; mladší se berou jako 25–29, starší se nepočítají.
- **Svaly:** posiluje aspoň 2× týdně × podíl, na kterém jsou vidět. Výchozích 40 % je odhad autora bez zdroje, do rozmezí vstupuje jako 25–60 %; při posunutí se rozmezí posune ve stejném poměru. Volba „posiluje“ je jen z průzkumu, bez tohoto odhadu.
- **Průzkumy** (posilování, BMI, kouření) neznají kraj. EHIS nerozlišuje vyučené a maturanty. Malé buňky věk × vzdělání se nepoužívají přímo, dělí se podle celkového poměru vzdělání.
- **Rozmezí** je hrubý odhad nejistoty, ne interval spolehlivosti.
