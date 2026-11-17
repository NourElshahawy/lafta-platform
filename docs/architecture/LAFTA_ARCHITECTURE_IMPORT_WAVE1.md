# Import of master data, wave 1 (ERP phase 3)

Status: built on `feat/p3-import-wave1-20261117`, waiting for the founder's review and an independent audit. Founder decisions are P3-DATA-IMPORT-001..007 (`docs/product/LAFTA_DECISIONS_LOG.md`); everything marked PROPOSED below is a safe default chosen while building, not a founder decision, and is listed in `docs/product/LAFTA_OPEN_QUESTIONS.md`.

## What it does

A person who may add items, customers or suppliers uploads a CSV or XLSX file (`/app/erp/import`). The file is kept as rows; the person maps the columns, checks the file, reviews every row, decides, and imports the decided rows; a report gives every row's outcome. Corrected rows come back in a new file; what was already imported is found again and never duplicated.

**Never in wave 1** (P3-DATA-IMPORT-002): stock quantities, opening balances, debts, historical invoices, the ledger. A column that looks like one of them is named as not imported; no field reads it. Records are created only through the services the screens use (`createItem`, `createCustomer`, `createSupplier`); a price changes only through `changeItemPrice` (needs `price.manage`, keeps the history with «استيراد من ملف … سطر n»).

## Flow (`src/modules/imports/service.ts`)

| Step | Function | What it guarantees |
|---|---|---|
| inspect | `inspectImportFile` | Outside any transaction. A CSV's encoding is certain only by a BOM, or valid UTF-8 that does not look double-encoded (`looksBroken`), or the person's forced choice; a workbook's sheet only when exactly ONE sheet has data. Otherwise the choice waits for the person. |
| choose | `createPendingBatch`, `confirmFileChoice` | A batch in status `choosing` keeps the raw file (5 MB at most, migration 0050) with each option's real first rows (UTF-8 and Windows-1256 for a CSV, every sheet by its real name for a workbook, empty or unreadable sheets closed). The person's choice is read again from the kept bytes (their SHA-256 must match), then the raw file is dropped (the database refuses `raw` outside `choosing`). Values are never repaired: a wrong encoding is shown broken, not fixed. |
| upload | `createBatch` | The file is read OUTSIDE any transaction (`files.ts`), the limits checked again in the service; rows kept as read (cells with their Excel type). The kind is only SUGGESTED (`suggestKind`). |
| kind | `setMapping(…, kind)` | The kind (items, customers, suppliers) is suggested from the column names only when ONE kind has signals (a name or a phone says nothing); otherwise it is empty and the person chooses. A suggestion the person may not import is not offered. Nothing is checked, reviewed or imported until the person confirms the kind (`kind_confirmed`; 409 `import_kind`; the database refuses a checked batch without it). A changed kind first shows that kind's fields and resets the rows to `pending`. |
| map | `setMapping` | Columns chosen by the person (in the same step as the kind); suggested from Arabic and English header names. Frozen once the first row is imported. |
| check | `checkBatch` | Every row gets a state: `invalid`, `conflict`, `new`, `possible`, `existing`, `unchanged`. |
| review | `reviewRows` | create / update / skip / later per row; bulk only for «create every new row», «skip every existing», «skip every refused». Possible matches: same (a candidate offered) / different / later. |
| import | `importChunk` | At most 100 decided rows per transaction (call again until nothing remains). Each row re-checked at that moment and applied whole or not at all. |
| report | `batchReportCsv` | Every row, its outcome and its reasons; UTF-8 with a BOM; no cell ever read as a formula by Excel. |

## Identity and matching

- **Items**: the SKU and the barcodes are ONE code space within a company (PROPOSED, Q-P3-CODES-01: the item form calls the SKU «الكود أو الباركود»). A row whose codes point at one item IS that item (`existing` with its differences, or `unchanged`); codes pointing at two items, or repeated in the file, are a `conflict` and can only be skipped. Without a code match, the same name key (Arabic letter forms, diacritics, hidden marks and word order ignored) is a `possible` match.
- **Customers and suppliers**: a name, a phone, an e-mail or a tax id is NEVER an identity (P3-DATA-IMPORT-005): any of them matching makes the row `possible` (up to 5 candidates). Nothing is merged by itself.
- **Inside the file**: a row that looks like an earlier row is `possible` with «the same as row N».

## Barcodes (P3-DATA-IMPORT-007, CONFIRMED)

`item_barcodes` (migration 0049): `UNIQUE (org_id, barcode)`, an item may have several, each with the unit it is printed on as a label. **No conversion between units** (how many pieces a carton holds is not decided: Q-P3-UNIT-01), no price per unit, no effect on stock; the cashier does not read barcodes yet. Codes are Latin letters, digits and `- _ .`, exactly as written (checked by the database too). Up to 3 barcode/unit pairs per row (PROPOSED). The item page lists an item's barcodes.

## Values (fail closed, never «fixed»)

A code or a phone from an Excel number cell is refused (leading zeros may already be gone); scientific notation, Arabic digits in a code, hidden characters are refused. Money: at most two decimals, no thousands separator, no currency; empty means «not given» (an update changes nothing; a new item gets 0), `0` is a price. A percentage stored by Excel as 0.14 is refused as ambiguous. Formula cells are refused as values (never evaluated; the cached result is not used). A CSV row with more fields than the header (an unquoted «1,250») is refused as shifted, never cut.

## Concurrency, permissions, idempotency

- Every step calls `authorize` first (the decision point of phase 2) and needs the right of that kind of record: items `inventory.manage`, suppliers `purchase.manage`, customers `sales.manage` (`IMPORT_CUSTOMER_WRITERS`; one customer at a time stays open to the customers screen's writers, Q-P3-PERM-01); a price change also `price.manage`. A batch belongs to the person who uploaded it: anyone else, even an owner, gets «not found» (PROPOSED, Q-P3-OWNER-01).
- Lock order: access → the batch (document) → **identity keys** (new level `identity`, rank 25, ascending: codes, name/phone/e-mail/tax keys, and `rec:<id>` of every record to be updated) → the item row (price change). Two imports touching the same identities or records never deadlock; tested in both orders (without `rec:` keys the opposite-order test deadlocks 3 times out of 3).
- At import each row is compared with the record as reviewed (a stable hash, whatever order the JSON keeps): a record changed or stopped since the review sends the row back to review with the reason; nothing is applied. A code taken meanwhile (`23505`) does the same. Savepoint per row.
- A row's outcome is final in the database (trigger `import_row_final`): it cannot be applied twice, whoever writes. Two imports of one batch at once, or a retry after a lost answer, apply each row once.

## Limits (PROPOSED, Q-P3-LIMITS-01)

5 MB, 20,000 rows, 60 columns, 1,000 characters per cell; XLSX: 500 parts, 40 MB per part and 60 MB in all when opened (zip bombs), no DOCTYPE or entity, no external part; uploads count in the existing upload limit (30 per 10 minutes per person). Measured on the development machine: 20,000 rows uploaded and checked in about 8 s.

## Not covered (and said)

- Legacy formats other than CSV/XLSX (old `.xls` is refused with a message), vendor connectors, backups (DEFERRED).
- A manual item, customer or supplier created on its screen at the same moment as an import is not covered by the import's name locks: a duplicate by name is possible (codes are protected by the database).
- The raw file is kept only while the person chooses an encoding or a sheet, and dropped at that choice (a batch left in `choosing` keeps it: no clean-up yet, Q-P3-RETENTION-01); its rows are kept, with no retention or deletion rule yet (Q-P3-RETENTION-01).
- The cashier does not sell by barcode; units are labels only.
