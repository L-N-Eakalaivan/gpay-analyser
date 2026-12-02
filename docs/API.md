# API reference

Base URL (desktop default): `http://127.0.0.1:8765`.
All `/api/*` routes except `/api/health`, `/api/auth/register`, `/api/auth/login`
and `/api/auth/local` require `Authorization: Bearer <token>`.
Amounts are **integer paise** everywhere.

## Auth

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | `{email, password, displayName?}` | 201, returns token |
| POST | `/api/auth/login` | `{email, password}` | 401 on bad credentials (no account enumeration) |
| POST | `/api/auth/local` | — | Device-local session; **loopback only** |
| GET | `/api/auth/me` | — | Current user |

```bash
curl -X POST http://127.0.0.1:8765/api/auth/local
# {"token":"eyJ...","user":{"id":"…","email":"local@device","displayName":"Local profile"}}
```

## Statements

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/statements/import` | multipart: one or more `files`, optional `account`, `name`, `groupId`, repeated `labelId`, `commit=true/false` |
| GET | `/api/statements` | library payload `{items,total,groups,labels,totals}` |
| GET | `/api/statements/{id}/detail` | metadata, stats and the statement's transactions |
| GET | `/api/statements/{id}/file` | original uploaded file (download) |
| PATCH | `/api/statements/{id}` | `{name?, description?, groupId?, labelIds?}` |
| POST | `/api/statements/bulk` | `{ids, action: delete\|move\|label\|unlabel, groupId?, labelId?}` |
| POST | `/api/statements/analyze` | `{ids}` → selection analysis |
| POST | `/api/statements/compare` | `{selections:[{type:statement\|group,id,label?}]}` |
| POST | `/api/statements/export` | `{ids, format: csv\|xlsx\|pdf, title?}` → file |
| DELETE | `/api/statements/{id}` | soft-deletes its transactions, keeps the archived file |

`GET /api/statements` filters (all optional): `search`, `groupId` (or
`groupId=ungrouped`), `includeDescendants`, repeated `labelId` with
`labelMode=any|all`, repeated `format`, `from`, `to`, `importedFrom`,
`importedTo`, `minCount`, `maxCount`, `minExpense`, `maxExpense`, `minIncome`,
`maxIncome`, `sort=name|date|spending|income|count|imported`, `direction`.
Totals in the response include duplicates only once.

`POST /api/statements/analyze` returns received, sent, expenses after refunds,
net, count, average, median high/low, category, merchant, daily/weekly/monthly
series, per-statement stats, duplicate findings and overlapping file pairs.
`compare` returns each selection's metrics plus absolute and percentage change.

Import response:

```json
{
  "statementId": "…",
  "imported": 35,
  "duplicates": 0,
  "skipped": 1,
  "uncategorised": 2,
  "totalExpense": 5428125,
  "totalIncome": 17000000,
  "issues": [{"line": 9, "message": "Skipped failed transaction.", "sample": "Paid to Zepto"}],
  "meta": {"format": "csv", "rowsScanned": 36, "periodFrom": "2026-01-01", "periodTo": "2026-03-19"},
  "preview": [{"date": "2026-01-01", "merchant": "Swiggy", "amount": -34900, "category": "food_dining"}]
}
```

`commit=false` parses and previews without writing anything.

## Groups and labels

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/groups` | nested-capable groups with statement counts |
| POST | `/api/groups` | `{name, parentId?, color?, icon?, description?}` |
| PATCH | `/api/groups/{id}` | same fields, partial; cycles rejected |
| DELETE | `/api/groups/{id}` | children reparent to the deleted group's parent; statements are ungrouped, never deleted |
| GET | `/api/labels` | labels with statement counts |
| POST | `/api/labels` | `{name, color?}` |
| PATCH | `/api/labels/{id}` | `{name?, color?}` |
| DELETE | `/api/labels/{id}` | removes links only; statements are kept |

A statement has at most one primary group (explicit `statement_groups` row) and
any number of labels (`statement_labels`), independent of each other.

## Transactions

`GET /api/transactions` query parameters:

| Param | Meaning |
| --- | --- |
| `from`, `to` | inclusive ISO dates |
| `search` | matches description, merchant, category, notes, amount |
| `category`, `type`, `merchant`, `account` | repeatable filters |
| `minAmount`, `maxAmount` | paise, compared on magnitude |
| `needsReview` | only `uncategorised` |
| `recurringOnly` | only merchants the engine flags as recurring |
| `sort` (`date`/`amount`/`merchant`/`category`/`description`), `direction` | ordering |
| `limit` (≤ 10000), `offset` | pagination |

Response: `{items, total, totals:{income,expense,count}, facets:{…}, recurringMerchants}`.

| Method | Path | Body |
| --- | --- | --- |
| PATCH | `/api/transactions/{id}` | `{category, subcategory, applyToMerchant=true}` |
| DELETE | `/api/transactions/{id}` | soft delete |
| POST | `/api/transactions/recategorize` | re-runs rules, keeps manual edits |

## Analytics and reports

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/analytics?from&to&month&today` | full dashboard payload + budget status |
| GET | `/api/reports/monthly?month=YYYY-MM` | monthly statement + previous month |
| GET | `/api/reports/yearly?year=YYYY` | months, categories, merchants |

## Budgets

| Method | Path |
| --- | --- |
| GET | `/api/budgets?month=YYYY-MM` → `{budgets, status, month, suggestions}` |
| PUT | `/api/budgets` → `{category, limit}` (limit in paise) |
| DELETE | `/api/budgets/{id}` |

## Exports

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/export/transactions.xlsx?from&to` | workbook: Transactions / Monthly / Categories |
| GET | `/api/export/transactions.csv?from&to` | UTF-8 CSV |
| GET | `/api/export/report.pdf?month=YYYY-MM` | A4 monthly PDF |
| POST | `/api/statements/export` | statement/selection/group workbook, CSV or PDF |

## Data ownership

| Method | Path |
| --- | --- |
| GET | `/api/data/export` — full JSON backup (decrypted) |
| POST | `/api/data/restore` — `{version, transactions, budgets, statements?, groups?, labels?, statementLabels?, statementGroups?, importHistory?}` |
| DELETE | `/api/data?confirm=DELETE` — erase transactions, budgets, statements, groups, labels, corrections and import history |

## Sync (opt-in)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/sync/pull?since=ISO` | changed rows + tombstones + `serverTime` cursor |
| POST | `/api/sync/push` | `{deviceId, transactions, budgets, deletedTransactionIds, deletedBudgetIds}` |
| GET | `/api/sync/status` | enabled, last sync, local-only flag |

Last-write-wins per id using `updatedAt`; the server stamps its own clock on
applied writes so incremental pulls never miss a change.
