# PCIT ↔ 112 API — Integration Contract (machine-to-machine)

**Purpose:** Unattended daily sync of Emergency 112 performance data into the PCIT Police Performance Dashboard — **no end-user login**, no OAuth redirect / callback URLs.

**Consumer:** PCIT backend (Admin → API Sources + daily cron)  
**Provider:** 112 / ERSS data platform  
**Date:** 2026-03-18  

---

## 1. Auth mechanism (required)

### Use: OAuth 2.0 **Client Credentials**

| Item | Requirement |
|------|-------------|
| Grant | `client_credentials` |
| Who authenticates | PCIT **server** only (service account) |
| User involvement | **None** |
| Redirect / callback URLs | **Not used** (Postman/production callback fields are N/A for this integration) |
| Transport | HTTPS only |

### Token request (example)

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials
&client_id=<PCIT_CLIENT_ID>
&client_secret=<PCIT_CLIENT_SECRET>
```

### Token response (minimum)

```json
{
  "access_token": "eyJ...",
  "token_type": "Bearer",
  "expires_in": 3600
}
```

### Data API auth

```http
Authorization: Bearer <access_token>
Accept: application/json
```

**Acceptable alternative:** long-lived API key or static Bearer token via PCIT Sources “Static header” auth mode.

### Network allowlist

Outbound calls from PCIT originate as public IP:

| Role | Value |
|------|--------|
| PCIT server LAN | `192.168.1.164` |
| **Egress / NAT IP to whitelist** | **`117.217.108.117`** |
| Listed public IP (not egress) | `117.222.38.171` — do **not** use this for allowlisting |

Confirm with: from PCIT host, `curl -4 https://api.ipify.org` → must match allowlist.

---

## 2. Data API (required)

### Endpoint

```http
GET /api/v1/performance/112
Authorization: Bearer <access_token>
Accept: application/json
```

Optional query params (recommended):

| Param | Description |
|-------|-------------|
| `from` | Inclusive start period, e.g. `2025-04` or `Apr 2025` |
| `to` | Inclusive end period |
| `grain` | `monthly` (default). Future: `quarterly` |

### Response envelope (required)

Top-level JSON object with a non-empty **`records`** array. Optional **`periods`** list (ordered oldest → newest).

```json
{
  "periods": ["Apr 2025", "May 2025", "Jun 2025"],
  "records": [ /* see schema below */ ]
}
```

PCIT rejects payloads that are not JSON or that lack a non-empty `records` array.

---

## 3. Record schema

### 3A — Minimum fields (PCIT Sources parser today)

Each element of `records` **must** include:

| Field | Type | Required | Meaning for 112 |
|-------|------|----------|-----------------|
| `unit` | string | Yes | District / PS / unit display name (stable spelling) |
| `type` | string | Yes | Use `"All"` unless you have typed splits |
| `period` | string | Yes | Month label, e.g. `"Apr 2025"` or `"Apr-2025"` (consistent across months) |
| `denominator` | number | Yes | Actionable / registered call volume for the period (`den`) |
| `numerator` | number | Yes | Events closed within target / ≤100 minutes (`num` / closed) |
| `range` | string | No | Range name if available; else `""` (PCIT can attach Range from Conviction map) |
| `beyond` | number | No | Unused for 112; send `0` |

**Example (minimum):**

```json
{
  "periods": ["May 2025", "Jun 2025"],
  "records": [
    {
      "unit": "Akola",
      "range": "",
      "type": "All",
      "period": "Jun 2025",
      "denominator": 1250,
      "numerator": 980,
      "beyond": 0
    }
  ]
}
```

> **Note:** Full PCIT 112 scoring also uses response time and % ≤100m. Prefer **§3B** so time-based scores are correct.

### 3B — Preferred full 112 fact (aligned with PCIT workbook Mastersheet)

Include §3A fields **plus**:

| Field | Type | Required for full scoring | Meaning |
|-------|------|---------------------------|---------|
| `responded` | number | Strongly recommended | Responded / attended events |
| `total_sec` | number | **Required for rank eligibility** | Average total response time in **seconds** |
| `pct_100m` | number | Strongly recommended | % closed within ≤100 minutes (0–100) |
| `co_sec` | number | Optional | Avg call-to-officer seconds |
| `do_sec` | number | Optional | Avg dispatch-related seconds |
| `mdt_sec` | number | Optional | Avg MDT / travel seconds |

**Example (preferred):**

```json
{
  "periods": ["May 2025", "Jun 2025"],
  "records": [
    {
      "unit": "Akola",
      "range": "",
      "type": "All",
      "period": "Jun 2025",
      "denominator": 1250,
      "numerator": 980,
      "beyond": 0,
      "responded": 1200,
      "total_sec": 842,
      "pct_100m": 81.67,
      "co_sec": 120,
      "do_sec": 200,
      "mdt_sec": 522
    }
  ]
}
```

**Field mapping from 112 Mastersheet → API:**

| Mastersheet concept | API field |
|---------------------|-----------|
| District / unit | `unit` |
| Month + year | `period` |
| Call / case volume | `denominator` |
| Responded | `responded` |
| Closed ≤100m (count) | `numerator` |
| % ≤100m | `pct_100m` |
| Avg total response time | `total_sec` (seconds) |

### Rules

1. At least **two distinct periods** in history (PCIT base vs latest scoring).  
2. `type` should be `"All"` unless an agreed typology exists.  
3. Unit names should be **stable** month-to-month (avoid renaming “CS Nagar” ↔ “Chhatrapati Sambhajinagar” mid-feed without notice).  
4. One row per (`unit`, `type`, `period`).  
5. Numbers must be JSON numbers (not strings).  
6. UTF-8 JSON; `Content-Type: application/json`.

---

## 4. Errors

| HTTP | When |
|------|------|
| `401` | Missing/invalid token |
| `403` | Client not authorised / IP not allowlisted |
| `404` | Unknown path |
| `429` | Rate limited — include `Retry-After` if possible |
| `5xx` | Server error — PCIT will retry on next sync |

Error body (suggested):

```json
{ "error": "invalid_token", "message": "Access token expired" }
```

---

## 5. PCIT Sources config checklist (consumer side)

After the 112 API is live, configure PCIT **Admin → API Sources**:

| Field | Value |
|-------|--------|
| Source name | e.g. `112 ERSS daily feed` |
| URL | `https://<112-host>/api/v1/performance/112` |
| Domain | **`112 Performance` / `emergency112`** |
| Schedule | **Sync automatically every day** |
| Authentication | **OAuth 2.0 Client Credentials** |
| Token URL | `https://<112-host>/oauth/token` |
| Client ID / secret | Issued by 112 team for PCIT |
| Scope | Optional, if required by 112 |

*(Alternative: Authentication = Static header with long-lived API key / Bearer.)*

**Operational checks**

- [ ] Egress IP `117.217.108.117` allowlisted on 112 side  
- [ ] Token endpoint reachable from PCIT server  
- [ ] Data endpoint returns non-empty `records` with **§3B** fields (at least `total_sec`)  
- [ ] **Test** in Sources succeeds (fresh token → GET → sandbox ETL validate)  
- [ ] **Sync now** writes raw + transformed facts to sandbox DB, then **auto-promotes** to live when validation passes  
- [ ] Failed ETL leaves live 112 dataset unchanged; Sources shows sandbox failure status  
- [ ] Overview → **112** gauges populate after a successful promote  
- [ ] Daily cron (`/api/cron/daily-sync` + `WEBHOOK_CRON_SECRET`) enabled on host  

**Sandbox + ETL (PCIT consumer)**

| Step | Where | Notes |
|------|--------|--------|
| Fetch | Live PCIT backend | OAuth Client Credentials / static header |
| Store raw | Mongo `SANDBOX_DB_NAME` (`police_dashboard_sandbox`) · `ingest_runs` + `raw_records` | Untouched API JSON |
| Transform | `backend/etl/emergency112.py` | §3A+§3B → Mastersheet fact shape (`den`/`num`/`total_sec`/…) |
| Validate | Same pipeline | Hard fail if fewer than 2 periods or any row missing `total_sec` |
| Promote | Live `DB_NAME` via `store_dataset` | **Only when validation passes** (auto) |

The same sandbox DB + registry pattern is used for **HSP** (`backend/etl/hsp.py`): records should include `accidents` / `killed` / `injured` (or `denominator` / `numerator` / `beyond`); auto-promote requires ≥2 periods and non-negative counts.

**Auth note for Client Credentials:**  
PCIT Admin → Sources supports **OAuth 2.0 Client Credentials**. Before every Test, Sync, and daily cron run, the backend `POST`s `grant_type=client_credentials` to the token URL, then calls the data URL with `Authorization: Bearer <access_token>`. No redirect/callback URLs. Static header auth remains available as a fallback.

---

## 6. What **not** to require for this integration

- Production OAuth **redirect / callback** URL  
- Postman OAuth callback URL (optional for **their** internal Postman testing only)  
- Authorization Code / user browser login  
- Interactive consent screens for PCIT sync  

Those apply to interactive apps, not to PCIT’s unattended feed.

---

## 7. Acceptance test ( jointly )

1. From PCIT server: obtain token via Client Credentials (or use agreed static Bearer).  
2. `GET` data API → HTTP 200 + `records.length > 0` including `total_sec`.  
3. PCIT Sources **Test** → “Connection OK” (ETL validation passes; nothing written to live).  
4. PCIT Sources **Sync** → sandbox run `promoted` + live active `emergency112` dataset with §3B fields.  
5. Sync a deliberately invalid payload (e.g. missing `total_sec`) → sandbox `failed`, live dataset unchanged.  
6. Dashboard **112** domain shows scores for latest vs previous month.

---

## 8. Contacts / open items

| Item | Owner |
|------|--------|
| Issue `client_id` / `client_secret` for PCIT | 112 team |
| Whitelist `117.217.108.117` | 112 / network team |
| Confirm period label format (`Apr 2025` vs `2025-04`) | Joint |
| Confirm unit name master list | Joint |
| §3B fields on every sync (`total_sec` required for auto-promote) | 112 team |

---

*End of contract draft.*
