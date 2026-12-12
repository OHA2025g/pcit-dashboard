# PCIT Dashboard — UAT (Graphs + KPI Cards × Filters)

**Interactive page (link-only):** https://pcit.agrayianailabs.com/uat  
**Environment:** https://pcit.agrayianailabs.com  
**Source of truth for case text:** `frontend/src/data/uatCases.js` (rendered on `/uat`)

`/uat` is divided into **7 tabs**: Overview · Conviction · Chargesheet · 112 · HSP · Cyber · Training.  

ANTF cases and some Forms / Cross-cutting cases also appear under the **Overview** tab on `/uat` (by section mapping).

### Tester logins (separate accounts)

Each tester signs in on the normal portal login. Results are stored on the server under that account — they cannot overwrite each other. The Tracker and case cards may **show** other testers’ statuses for coordination; saves never overwrite another login.

| Tester | Email | Password (default) |
|--------|-------|--------------------|
| Nikita | `nikita@pcit.uat` | `Nikita@UAT2026` |
| Vishal | `vishal@pcit.uat` | `Vishal@UAT2026` |
| Abhijan | `abhijan@pcit.uat` | `Abhijan@UAT2026` |
| Priya | `priya@pcit.uat` | `Priya@UAT2026` |
| Rohan | `rohan@pcit.uat` | `Rohan@UAT2026` |
| Sneha | `sneha@pcit.uat` | `Sneha@UAT2026` |

Accounts are bootstrapped on API startup as **State viewers** (full dashboard access for testing). Override passwords via `UAT_NIKITA_PASSWORD` / `UAT_VISHAL_PASSWORD` / `UAT_ABHIJAN_PASSWORD` / `UAT_PRIYA_PASSWORD` / `UAT_ROHAN_PASSWORD` / `UAT_SNEHA_PASSWORD` or shared `UAT_TESTER_PASSWORD` in `backend/.env`.

**Tracker dashboard** on `/uat` (testers + admin) shows who tested what, domain coverage, fail/blocked findings, and recent activity.

Mark Pass / Fail / Blocked (and **Save result**) inside each tab while signed in as that tester. Results are stored on the server under that login only.

Every case supports **multiple screenshots** (up to 12) via **Paste screenshot** (clipboard) or **Add screenshots** — also saved on the server for that tester. KPI/graph cases still show **Screenshot needed** until at least one image is attached. **Export JSON** includes screenshots.

Each case has a **How to perform this UAT test** accordion with numbered steps and the expected result.

### Current UX

Primary domains show **{Domain} Dashboard** + **Unit Level Table** only (Unit Level Details hidden). Charts and dual Statewide/Selection KPI rows live on Dashboard. ANTF still has Unit Level Details.

---

## Evidence (screenshots)

| Rule | Detail |
|------|--------|
| Who | Every UAT case can attach screenshots; KPI + graph cases are **required** |
| How | On `/uat` → **Paste screenshot** (clipboard read) or **Ctrl/Cmd+V** (armed ~20s after Paste if browser blocks clipboard API) / **Add screenshots** (PNG/JPG/WebP) |
| Copy tip | Mac: **Ctrl+Cmd+Shift+4** · Windows: **Win+Shift+S** (image must be on clipboard, not only a Desktop file) |
| Limit | Up to 12 images per case; auto-compressed |
| Persist | Server under your UAT tester login (survives browser clear / device switch) |
| Export | **Export JSON** embeds screenshot data URLs for the evidence pack |
| Gate | Sign-off tracks **Shots missing** on required cases |

---

## Filter matrix to exercise (every domain)

For each domain Dashboard, run KPI cases that cover:

| Filter mode | What to set |
|-------------|-------------|
| Statewide | Range + Unit cleared |
| Each type value | Conviction: JMFC / Session / Both · Timeliness: 60 / 90 / Both · Training: Training / Firing / Combined |
| Overview type filters | When gauge selected: Court type (Conviction), Case type (60-90), **Training Type** (Training) |
| Range = Commissionerates | Must show **Commissionerates** (not Total Commrs.) |
| Range = Railway Range | Training (and aliases): **Railway Range** (not long Railway Police Commissionerate & Units) |
| Other range | e.g. Nagpur Range |
| Single unit | Parent range auto-fills; last card = Rank |
| Multi unit/range | Selection labels; Best/worst rank when applicable |
| Rank category | Top / Good / … |
| Comparison | Base vs Latest and Selected period (Selected period: no Base period KPI subtitles / Change / Improvement / base-only cards; trend shade label **Selected**) |
| Period grain | Monthly ↔ Quarterly (where available) |

Screenshot **both** Statewide and Selection KPI rows when a selection is active.

---

## KPI cards to verify (exact labels)

### Conviction
**Statewide:** Trial cases · Convicted cases · Statewide Conviction Rate · Change in conviction rate · Maharashtra Overall Score · Unit Improved  
**Selection:** Trial cases · Convicted cases · Unit/Selection conviction rate · Change · Unit/Selection Overall Score · Rank / Best·worst / Unit Improved

### 60-90 Charge Sheet
**Statewide:** Registered cases · Charge-sheeted within time · Statewide within-time rate · Change · Maharashtra Overall Score · Unit Improved  
**Selection:** same volumes + Unit/Selection within-time rate · Change · Overall Score · Rank signal

### 112
**Statewide:** Actionable calls · Average response time · Closed within 100m · Time improvement · Maharashtra Score · Unit Faster  
**Selected period:** Time improvement → Fastest Unit + Slowest Unit; Unit Faster = count below MH avg response time  
**Selection:** same + Unit/Selection Overall Score · Rank signal

### HSP
**Statewide:** Total accidents · Fatalities · People injured · Fatalities per 100 accidents · Maharashtra Overall Score · Units with fewer fatalities  
**Selected period:** Units with fewer fatalities stays visible (count below MH fatality rate)  
**Selection:** volumes + Unit/Selection fatalities per 100 · Overall Score · Rank signal

### Cyber Crime
**Statewide:** Registered cases · Detection % · Freeze % · Recovery % · Maharashtra score · Units with higher detection  
**Selected period:** Units with higher detection stays visible (count above MH detection %)  
**Selection:** same rates + Overall Score · Rank signal  
**Unit names:** Mira-Bhayandar Vasai-Virar · Pimpri Chinchwad (not Bhaindar / Pimpari) · Dharashiv (same unit as Osmanabad)

### Training
**Training type:** Approved strength (Men) · Completed Training · % Training Completed · **Target for this period** · Gap to target · Maharashtra score · Units on track  
**Firing type:** Total Officers and Men · Completed Firing · % Firing Completed · Still to Complete · Best/Lowest · Maharashtra score · Units Above State Rate  
**Combined:** Training % · Firing % · Training Score · Firing Score · Combined Score · Best Unit · Units Above State Rate  

**Target for this period:** FY Apr–Mar pro-rata (`monthIndex / 12 × 100`). Example: December → **75%**. Not a flat 100% every month.

### ANTF (Overview)
Base meetings · Latest meetings · MoM uploaded (YTD) · Total marks · Improvement · Units needing attention · Maharashtra Overall Score · Units improved  
*(Selected period: hide Base meetings, Improvement, Units improved)*

---

## Graphs to verify (screenshot each)

| Domain | Graphs |
|--------|--------|
| Home `/` | District-Wise map · DISHA cards · Training Type filter · Gauge info (i) dialogs · Legend rank bands |
| Conviction | Top/Bottom · Category · Range Comparison · Hierarchy · Rate trend (**Selected** shade + stepped % Y) · Improvement/Rates · Overall Rank |
| 60-90 | Snapshot trio · Hierarchy · Within/Beyond trend · Volumes · Improvement/Rates · Rank/Pending |
| 112 | Snapshot trio · Hierarchy · Response time · Call volumes · Improvement tabs · Rank/Components |
| HSP | Snapshot trio · Hierarchy · Accidents/Fatalities/Injured · Accidents\|Fatalities club · Every unit ranked (last) |
| Cyber | Snapshot trio · Hierarchy · Detection/Freeze/Recovery trend (**Selected** shade + stepped % Y) · Score by range · Every unit ranked |
| Training | Snapshot trio · Hierarchy · Trend Cumulative\|Monthly · % Trained vs target · Firing Completion/Remaining · Ranking chart follows Range \| Unit · Railway Range |
| ANTF | Overview hierarchy + meetings trend · Unit Level Details cards |

### Dynamic % Y-axis (rate charts)

If max plotted % value is… → Y-axis becomes:

| Max value | Y-axis |
|-----------|--------|
| ≤ 24 | 0–25 |
| > 24 | 0–40 |
| > 36 | 0–60 |
| > 56 | 0–100 |

Score charts may remain 0–100.

---

## Forms

Common: hub lists 6 · validation · draft · lock  
Per form: Conviction · Chargesheet · Cyber · Anti-Narcotics · Training · Deradicalization (see `/uat` for steps)

---

## Sign-off checklist

1. All **P0** Pass  
2. Screenshots attached on all evidence cases (**Shots missing = 0**)  
3. Commissionerates + Railway Range aliases verified  
4. Dual Statewide + Selection KPI rows verified under range/unit filters  
5. Selected Period shade labeled **Selected** on Conviction + Cyber trends  
6. Dynamic % Y-axis spot-checked  
7. Each of 6 forms: submit + edit + clear once  
8. **Export JSON** saved as evidence pack  

| Role | Name | Login | Date | Result |
|------|------|-------|------|--------|
| Tester | Nikita | nikita@pcit.uat | | |
| Tester | Vishal | vishal@pcit.uat | | |
| Tester | Abhijan | abhijan@pcit.uat | | |
| Tester | Priya | priya@pcit.uat | | |
| Tester | Rohan | rohan@pcit.uat | | |
| Tester | Sneha | sneha@pcit.uat | | |
| Reviewer | | | | |
| Sign-off | | | | |
