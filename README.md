# FileSure – CIN & LLPIN Intelligence Checker

A production-ready, zero-backend web application for validating, decoding, and inspecting Indian **Corporate Identification Numbers (CIN)** and **Limited Liability Partnership Identification Numbers (LLPIN)**.

Built for Chartered Accountants, lawyers, company secretaries, business owners, and compliance professionals. Runs **100% locally in the browser** — no identifier leaves the user's device.

> **Important Scope Notice:** This tool performs **syntax validation and documented reference-data lookup only**. It does **not** connect to the Ministry of Corporate Affairs (MCA) portal and cannot verify whether an identifier is actually registered, active, struck off, amalgamated, or currently listed on a stock exchange. Always verify live records on [mca.gov.in](https://www.mca.gov.in/).

---

## Features

- **Bulk CIN & LLPIN Validation:** Paste one identifier per line (or import `.txt` / `.csv`). Handles blank lines, leading/trailing whitespace, lowercase/mixed case, Windows/Unix line endings, and duplicates.
- **Strict Format vs. Reference-Data Warnings:** Three-state outcome model:
  - `VALID_SYNTAX` — matches structure and all coded segments appear cleanly in documented reference data.
  - `VALID_SYNTAX_WITH_WARNINGS` — structurally valid, with reference-data warnings or anomaly advisories (e.g., unrecognized 2-letter state code, unfamiliar 3-letter classification, low-confidence secondary code, Tier 3 legacy class, questionable year, or pre-2014 `OPC`).
  - `INVALID_SYNTAX` — actual structural defect (wrong length, invalid character class, non-`L`/`U` listing flag, missing hyphen, Unicode dash, internal whitespace, or zero-width characters).
- **Multi-Segment CIN Diagnostics:** Independently validates all 6 CIN segments so users see *every* defect in one pass, with an expandable anatomy breakdown.
- **Honest LLPIN Handling:** Enforces strict `AAA-0001` syntax (8 characters including ASCII hyphen `-`), detects missing hyphens and Unicode lookalike dashes (`–`, `—`, `‑`), notes FLLPIN overlap, and explicitly displays `"Not encoded in LLPIN"` for state, year, listing, and industry attributes.
- **Large-List Performance:** Chunks batches > 2,000 lines using `requestAnimationFrame` with a progress bar and paginates the DOM (`25 / 50 / 100 / 250` rows per page).
- **Safe Client-Side Exports:** Copy unique valid-syntax identifiers, export CSV (with spreadsheet formula-injection neutralization and preserved leading zeros), or download structured JSON.
- **Responsive & Accessible:** Desktop table + mobile stacked cards, semantic HTML5, keyboard shortcuts (`Ctrl/Cmd + Enter`, `Escape`), WCAG-conscious contrast, and `textContent`-only rendering (no unsafe `innerHTML` interpolation).
- **In-App Format & Methodology Modal:** Generated directly from `js/validator.js` so reference tables and validation logic stay in sync.

---

## Project Structure

```text
├── index.html          # Semantic HTML5 shell, accessible landmarks, modal & footer
├── css/
│   └── styles.css      # Design tokens (navy/white/emerald/gold), responsive UI
├── js/
│   ├── validator.js    # Pure validation & decoding engine (zero DOM/network access)
│   └── app.js          # UI controller, chunked processing, filters, exports
├── assets/
│   └── favicon.svg     # FileSure shield mark
└── README.md           # Specification, source matrix, test results & deployment
```

`js/validator.js` contains zero DOM references and can be tested directly in Node.js or any ES-module-compatible browser environment.

---

## Research Documentation & Source Matrix

### Sources Referenced

| Source | URL | What It Actually Establishes |
|---|---|---|
| Ministry of Corporate Affairs (MCA) Portal | [https://www.mca.gov.in/](https://www.mca.gov.in/) | Official regulator portal for Company/LLP Master Data lookup and live verification of registration, compliance, and active/struck-off status. |
| org-id.guide (`IN-MCA`) | [https://org-id.guide/list/IN-MCA](https://org-id.guide/list/IN-MCA) | Standardized international registry summary for `IN-MCA`, describing the 21-character CIN format and sample identifier pattern. |
| Wikipedia — Corporate Identification Number | [https://en.wikipedia.org/wiki/Corporate_Identification_Number](https://en.wikipedia.org/wiki/Corporate_Identification_Number) | Secondary summary of the 6-segment 21-character CIN structure and commonly documented entity codes. |
| Dept. of Agriculture & Farmers Welfare (`da.gov.in`) | [https://www.da.gov.in/](https://www.da.gov.in/) | General Indian government state/UT abbreviation table (includes `CG`, `UK`, `DH`). **Does not conclusively prove** MCA CIN usage on its own. |
| DDVAT / Tax State-Code Table (`ddvat.gov.in`) | [https://www.ddvat.gov.in/](https://www.ddvat.gov.in/) | General Indian tax/VAT state/UT abbreviation table (includes `CT`, `UT`, `DN`, `DD`, `BH`, `UA`). **Does not conclusively prove** MCA CIN usage on its own. |
| Public MCA-Derived Records (`zaubacorp.com`) | [https://www.zaubacorp.com/](https://www.zaubacorp.com/) | Secondary aggregator mirroring MCA records; shows observed state codes (`CT`, `UR`, `UT`, `OR`, `OD`, `TG`, `TS`), classifications, and LLPIN sequences. Not an official MCA source. |
| MoSPI — National Industrial Classification | [https://www.mospi.gov.in/](https://www.mospi.gov.in/) | Official publisher of NIC-2004, NIC-2008 (5-digit sub-class), and NIC-2025 (6-digit structure). |

### Rule-by-Rule Documentation

| Rule | Validator Behavior | Source(s) | Official / Inferred | Uncertainty / Caveat |
|---|---|---|---|---|
| CIN length = 21 characters | Non-21-char strings (unless LLPIN-shaped) → `INVALID_SYNTAX` | `org-id.guide`, Wikipedia CIN | Documented structural rule | Pre-CIN historical registration numbers exist outside CIN format. |
| Pos 1: Listing flag (`L` or `U`) | Other characters → `INVALID_SYNTAX`. Labeled as *CIN-encoded only* | `org-id.guide`, Wikipedia CIN | Documented structural rule | Does **not** verify current NSE/BSE listing status offline. |
| Pos 2–6: 5-digit NIC code | Non-digits → `INVALID_SYNTAX`. Raw digits preserved; no description guessed | MoSPI, Wikipedia CIN | Documented structural rule | NIC meaning depends on the NIC revision active at incorporation (e.g., NIC-2004 vs. NIC-2008). |
| Pos 7–8: 2-letter State / UT code | Non-letters → `INVALID_SYNTAX`. Unrecognized `[A-Z]{2}` → `VALID_SYNTAX_WITH_WARNINGS` | `da.gov.in`, `ddvat.gov.in`, `zaubacorp.com`, `org-id.guide`, Wikipedia CIN | Partially documented; cross-table discrepancies exist | General govt. abbreviation tables do not conclusively prove CIN usage. `CG`, `UK`, and `DH` are accepted with provenance notes alongside `CT`, `UR`, `UT`, `DN`, `DD`. No unverified transition dates are invented. |
| Pos 9–12: 4-digit Year | Non-digits → `INVALID_SYNTAX`. No arbitrary min year; `0000`, `9999`, `<1850`, or `>currentYear` warn | CIN structure refs | Structure documented; anomaly warnings **inferred** | Some legacy MCA-derived mirrors contain anomalous placeholder years (e.g., `9999`). |
| Pos 13–15: 3-letter Classification | Non-letters → `INVALID_SYNTAX`. Tier 1/2 accepted; Tier 3 (`ULC`) & unfamiliar `[A-Z]{3}` → `VALID_SYNTAX_WITH_WARNINGS` | `org-id.guide`, Wikipedia CIN, `zaubacorp.com` | Core codes documented; exhaustive list not confirmed offline | Unfamiliar codes are **not** declared nonexistent — flagged as *"not recognized in our documented reference data."* |
| `OPC` paired with year `< 2014` | Emits verification warning (`VALID_SYNTAX_WITH_WARNINGS`) | Companies Act, 2013 / Companies (Incorporation) Rules, 2014 | **Inferred** cross-field advisory | OPCs were introduced under the 2013 Act (effective April 1, 2014); verify anomalies directly on MCA. |
| Pos 16–21: 6-digit ROC No. | Non-digits → `INVALID_SYNTAX`. Leading zeros preserved; `000000` allowed with neutral info note | `org-id.guide`, Wikipedia CIN | Structure documented; `000000` note **inferred** | No authoritative rule forbidding `000000` was retrieved. Does not resolve specific ROC branch in multi-ROC states. |
| LLPIN: `^[A-Z]{3}-[0-9]{4}$` | Strict 8-char check; missing hyphen & Unicode dashes → `INVALID_SYNTAX`; `0000` allowed with info note | MCA portal refs, `zaubacorp.com` | Structure widely documented | Syntax cannot distinguish domestic LLPIN from Foreign LLPIN (FLLPIN). No upper prefix ceiling assumed. |
| Verification Status | Always `NOT_VERIFIED_AGAINST_MCA` | Client-side architecture | Architectural fact | Live verification requires [mca.gov.in](https://www.mca.gov.in/). |

### Classification Tiers

- **Tier 1 — Documented / Core:** `PTC`, `PLC`, `OPC`, `NPL`, `GOI`, `SGC`, `FTC`
- **Tier 2 — Secondary-source supported / MCA-derived records:** `FLC`, `GAP`, `GAT`, `ULL`, `ULT`
- **Tier 3 — Uncertain / legacy / variant (warning):** `ULC`
- **Unfamiliar `[A-Z]{3}` codes:** Receive `VALID_SYNTAX_WITH_WARNINGS` (contextual hints provided for commonly confused strings like `NGO`, `NPO`, `LLP`, `PVT`, `LTD`).

---

## Automated Verification Results (Synthetic Test Data Only)

Executed locally with Node.js (`v26.15.1`):

- **Syntax check:** `node --check js/validator.js` and `node --check js/app.js` — passed (exit code `0`).
- **Unit & stress tests (26 tests, all synthetic format strings):** `26 passed, 0 failed`.
  - Covers Tier 1/2/3 classifications, `CG`/`CT`/`UK`/`UR`/`UT`/`DH`/`DN`/`DD`/`OR`/`OD`/`TG`/`TS`/`LA`, low-confidence `SI`/`BH`/`UA`, unknown 2-letter state code `ZZ` (`VALID_SYNTAX_WITH_WARNINGS` with exact disclaimer text), invalid character in state segment (`INVALID_SYNTAX`), unfamiliar classifications (`XYZ`, `NGO`, `NPO`, `LLP`), `000000` ROC number and `0000` LLPIN suffix, anomalous years (`0000`, `1800`, `2099`, `9999`), pre-2014 `OPC`, missing hyphen, Unicode dashes (`U+2013`, `U+2014`, `U+2011`), wrong separators, incorrect lengths, multi-error CIN reporting, lowercase/outer whitespace, internal whitespace, zero-width characters, XSS-like strings, blank lines, exact/normalized duplicates, and **25,000-line batch benchmark (99 ms)**.
- **Static QA audit:**
  - `js/app.js` contains zero `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write` / `eval` / `new Function` calls.
  - All `41` `getElementById(...)` references in `js/app.js` match IDs in `index.html` (`0` missing).
  - All `3` static `target="_blank"` links in `index.html` include `rel="noopener noreferrer"`.
  - `css/styles.css` braces balanced (`220/220`).
  - All `46` state/UT entries and `13` classification entries reference valid IDs in `REFERENCE_SOURCES` (`0` broken refs).
  - `js/validator.js` contains zero DOM/network globals (only the prose word `"confirm"` inside an informational string).

> **Not yet executed automatically:** Interactive visual inspection in a live browser across 1440px / 768px / 375px viewports and live GitHub Pages deployment (see deployment steps below).

---

## Local Usage & GitHub Pages Deployment

### Run Locally
Because the project uses native ES modules (`<script type="module">`), open it through a lightweight local HTTP server (e.g., VS Code Live Server, `python -m http.server`, or `npx serve`).

### Deploy to GitHub Pages
1. Create a new repository on GitHub (e.g., `filesure-cin-llpin-checker`).
2. Add the remote and push the `main` branch:
   ```bash
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git branch -M main
   git push -u origin main
   ```
3. On GitHub, go to **Settings → Pages → Build and deployment**.
4. Select **Deploy from a branch**, choose `main` and `/ (root)`, then click **Save**.
5. GitHub Pages will publish the live site at `https://<your-username>.github.io/<your-repo>/`.

---

## Disclaimer

This is an internship project inspired by FileSure's compliance workflow. It is **not** affiliated with or endorsed by the Ministry of Corporate Affairs (MCA), Government of India. Sample identifiers bundled in the UI are **synthetic format-test strings** and are not claimed to represent registered or active entities.
