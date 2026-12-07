# PCIT Dashboard — UAT Test Cases

**Interactive page (link-only, not in sidebar):** https://pcit.agrayianailabs.com/uat  
**Environment:** https://pcit.agrayianailabs.com  
**Scope:** Overview · Conviction · 60-90 Charge Sheet · All 6 Forms  
**Priority:** P0 = must pass for release · P1 = high · P2 = medium  

Open https://pcit.agrayianailabs.com/uat — if you are logged out you will be asked to sign in with your portal account, then returned to `/uat`. Results can be marked Pass / Fail / Blocked on the page (saved in the browser) or recorded here with evidence.

---

## 1. Overview Section

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| OV-01 | P0 | Load | Overview page loads without error | Open `/overview`. Wait for loaders. | Page renders; no error banner; period controls + Map available. |
| OV-02 | P0 | Period filters | Base → Latest updates cards/map | Change Base and Latest; ensure Latest stays after Base. | Cards/map refresh; invalid Latest blocked or corrected. |
| OV-03 | P1 | Map | Maharashtra map shows categories | Open Map tab; hover/click a unit if interactive. | Category colours + legend; no crash on missing geometry. |
| OV-04 | P0 | DISHA cards | DISHA score cards show summaries | Inspect Overview DISHA cards. | Numeric scores/rates or —; no NaN. |
| OV-05 | P1 | Navigation | Open domain dashboard from Overview | Click Open dashboard for Conviction / 60-90 if shown. | Navigates to `/conviction` or `/timeliness`. |

---

## 2. Conviction Section (`/conviction`)

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| CV-01 | P0 | Tabs | Tabs switch correctly | Overview → Unit level details → Unit Level Table. | Correct content each tab; shared FilterBar stays. |
| CV-02 | P0 | Filters | Type / periods / unit / range / category | Change JMFC/Session/Both, Base/Latest, unit, range; Reset. | KPIs/charts reload; Reset restores defaults. |
| CV-03 | P0 | Overview KPIs | Detailed overview KPI cards | Verify Latest-vs-Base style KPIs + MH score + units improved. | Values populate; formula popovers work. |
| CV-04 | P0 | Overview charts | Rate trend & comparison charts | Toggle Month/Quarter if present; select units/ranges. | Charts render; Base/Latest bands behind series; MH benchmark when selection active. |
| CV-05 | P1 | Dashboard panels | Top/Bottom, categories, Range Comparison | Check panels + orange MH tick on Range Comparison. | Updates with filters; MH score in footer. |
| CV-06 | P0 | Unit level details | Overall rank combo chart | Confirm category bars + score area + legend below. | Dual-axis combo; click unit opens explain when supported. |
| CV-07 | P0 | Unit Level Table | Columns + Maharashtra Score | Confirm MH Score before Overall Score; sort/search. | No Volatility/Workload; MH Score = statewide mean. |
| CV-08 | P1 | Same period | Base = Latest warning | Set Base = Latest. | Warning shown; improvement zero/flat. |

---

## 3. 60-90 Days Charge Sheet (`/timeliness`)

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| TM-01 | P0 | Tabs | Timeliness tabs | Overview / Unit level details / Unit Level Table. | All load; Overview has own filters. |
| TM-02 | P0 | Filters | 60 / 90 / Both type | Switch Case type across tabs. | Data recomputes; subtitles show type. |
| TM-03 | P0 | Overview KPIs | Six Latest-vs-Base KPIs | Registered, Within, rate, Change, MH Score, Units Improved. | Coherent with filters; formulas open. |
| TM-04 | P0 | Rate chart | Within-Time/Beyond + Month/Quarter | Toggle both switches; select units/ranges. | Series update; Month/Quarter on right; MH dotted orange with selection; bands behind lines. |
| TM-05 | P0 | Volumes chart | Full-width volumes + bands | Month/Quarter toggle; inspect Base/Latest bands. | Full row width; bars visible through bands; quarterly aggregates correct. |
| TM-06 | P0 | Comparison & top scores | Within counts + MH line | Select units/ranges; check comparison + top scores MH line. | Unclubbed within counts; top scores follow range/unit range; MH line at statewide score. |
| TM-07 | P0 | Unit charts | Rank / Pending switch | Switch Overall rank ↔ Pending on clubbed card. | Full-width card; rank = bars+area; pending = base/latest %; legend under pending. |
| TM-08 | P0 | Unit Level Table | Timeliness columns | Confirm no Volatility/Workload; MH Score before Overall. | Beyond/pending columns present; sort/search work. |
| TM-09 | P1 | Removed charts | Volatility & overall-score line gone | Scan Unit level details for removed charts. | Volatility line and standalone overall-score line absent. |

---

## 4. All 6 Forms (`/forms`)

### 4.0 Common

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| FM-00 | P0 | Landing | Forms hub lists all 6 | Open `/forms`; open each card. | Conviction, 60-90 Charge Sheet, Cyber Crime, Anti-Narcotics, Training & Firing, Deradicalization - ATS. |
| FM-01 | P0 | Validation | Range/Unit/Month required | Submit empty form. | Blocked with clear required-field errors. |
| FM-02 | P1 | Draft | Autosave + Clear | Partial fill, leave/return; Clear. | Draft restores; Clear empties editable fields. |
| FM-03 | P0 | Lock | Submitted month locks | Submit → reload → edit without Edit. | Locked until Edit; update overwrites same month. |

### 4.1 Conviction — `/forms/conviction`

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| FC-01 | P0 | Fields | JMFC + Sessions entry | Enter trials/convictions; submit. | Convictions ≤ trials; exclusion help visible; success toast. |
| FC-02 | P1 | Clear | Clear resets inputs | Fill both courts → Clear. | Numeric fields reset per form policy. |

### 4.2 60-90 Days Charge Sheet — `/forms/chargesheet`

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| FS-01 | P0 | Fields | 60 & 90 day counts | Enter registered/within/beyond/pending for both bands; submit. | Both bands save; edit/delete month works. |
| FS-02 | P0 | Validation | Count consistency | Enter inconsistent totals. | Error before submit; fix allows submit. |

### 4.3 Cyber Crime — `/forms/cybercrime`

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| FY-01 | P0 | Fields | Fraud type rows | Enter registered/detected/freeze/recovery; submit. | Validation for negatives; month locks after submit. |

### 4.4 Anti-Narcotics — `/forms/anti-narcotics`

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| FA-01 | P0 | Meeting + MoM | NCORD + MoM ≤ 3 days | Meeting yes + dates within window; submit. | Auto score; out-of-window MoM flagged. |
| FA-02 | P1 | No meeting | Meeting not conducted | Select not conducted; submit if allowed. | Dependent dates disabled; valid path. |

### 4.5 Training & Firing — `/forms/training`

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| FT-01 | P0 | Targets | Cumulative vs Overall target | Set month + counts; read both targets. | Cumulative ≈ monthIdx/12×100; Overall = 100% year-end; not stuck identical incorrectly. |
| FT-02 | P2 | Info | Target info buttons | Click info on target controls. | Explainers open; inputs usable. |

### 4.6 Deradicalization - ATS — `/forms/deradicalization`

| ID | Pri | Area | Title | Steps | Expected |
|----|-----|------|-------|-------|----------|
| FD-01 | P0 | Fields | NATGRID + ATC/ATB | Enter access counts + meeting fields; submit. | Count coherence validated; Clear resets; submit persists. |

---

## Sign-off checklist

1. All **P0** cases Pass  
2. No open **Blocked** on filters or form submit  
3. Each of 6 forms: successful **submit + edit + clear** once  
4. Conviction & 60-90: Overview charts + Unit Level Table **Maharashtra Score** verified  
5. Evidence pack attached (screenshots / short notes)

| Role | Name | Date | Result |
|------|------|------|--------|
| Tester | | | |
| Reviewer | | | |
| Sign-off | | | |
