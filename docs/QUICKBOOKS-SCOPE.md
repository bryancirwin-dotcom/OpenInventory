# QuickBooks integration — scoping

**Status:** scoping only, not implemented. Decide order after review.

## Where we are today

- Almyta has an "Export to QuickBooks" button (used historically for invoices/POs via spreadsheet).
- OpenInventory has **no** connection to QuickBooks. We export `stock-valuation.csv` and PO PDFs by hand.
- The one number that actually matters economically — "how much is this camper costing me?" — is currently split between two systems that do not talk.

## What "integration" can mean (options, increasing effort)

### Phase 0 — Manual (DONE, deployed)

Export buttons now exist in the app (nav → QuickBooks):
- `quickbooks-items-*.csv` — active items with QB item-import column names (Item Name, Type, Cost, Sales Price, Quantity On Hand, Reorder Point, Preferred Vendor, Unit of Measure, Manufacturer's Part Number, Barcode, Class, COGS/Income/Asset accounts).
- `quickbooks-vendors-*.csv` and `quickbooks-customers-*.csv` — contact + address fields matching QB import columns.
- `quickbooks-open-pos-*.csv` and `quickbooks-open-sos-*.csv` — reference lists for manual bill/invoice entry (QB does not import transactions).
- Plus the existing `stock-valuation.csv` from the Reports page for balance-sheet work.

How to use (both Desktop and Online): File → Utilities → Import → Excel Files (Desktop) or Settings → Import Data (Online). Column layouts match each wizard's expected names where possible; the COGS/Income/Asset account columns default to standard names and can be remapped in the wizard.

Transactions are still manual entry. This is the free bridge regardless of what gets built next.

### Phase 1 — QBO/QBD **read-side** sync (2–4 weeks)

Push from OpenInventory → QuickBooks the four entities that exist in both:

| Entity | Direction | Notes |
|---|---|---|
| Vendors | OI → QB (create/update) | match by name + email |
| Customers | OI → QB (create/update) | match by name + email |
| Items (products & services) | OI → QB (create/update) | match by SKU; maps to QB Product/Service; unit of measure mapping needed |
| Purchase orders | OI → QB (create/update/close) | QB has a real PO entity; receiving maps to a Bill |

Requires (online) or (desktop):
- **QuickBooks Online**: an Intuit Developer account, an app in developer.intuit.com, OAuth 2.0 (redirect flow), OIDC. Sandbox first. Production keys do not require marketplace publishing for internal-use apps, but do require the account in good standing.
- **QuickBooks Desktop**: no REST API — the Web Connector (SOAP) or IIF files (`.IIF`) only. Effort roughly doubles and is brittle.

Architecture (either): a `qbo` module in the OpenInventory backend (`qbo_client.py`, `qbo_sync.py`, `qbo_map.py`), an OAuth token store (encrypted at rest or env-only), incremental sync driven by OI changes with a last-sync cursor, conflict policy = **OI wins, QB is read-only from OI's perspective**.

### Phase 2 — QBO/QBD **write-side** posting (2–3 weeks more)

Actually post the accounting events:
- `PO received` → create a **Bill** in QB (vendor + lines + amounts).
- `SO shipped` → create an **Invoice** (or Sales Receipt) in QB (customer + lines + amounts).
- Tax/shipping/payments stay manual in QB by default (flag to enable).
- Idempotency: every OI document gets a QB Id written back; replays skip duplicates.

### Phase 3 — Two-way sync (explicitly **not** recommended)

Merging edits from both sides is a conflict minefield (QoL mismatches, QB allows re-closing paid bills, rounding/tax branches). Keep OI authoritative for inventory, QB authoritative for money. **Do not build this.**

## Cross-cutting work (both phases)

- **UoM mapping**: QB has a single-tier UoM list per item; our `unit` is free text (ea, hr, ft, …). Needs a normalization table or a strict QB-side UoM list to avoid duplicate-ish items.
- **Account assignment**: QB needs Expense/COGS/Income accounts per item. Decide: default accounts (one per item type) or per-item mapping in OI.
- **Tax codes**: simplest is "none / not-configured" and leave tax to QB's default on posted transactions.
- **Auth/secrets**: QBO tokens live in OI config (or a sidecar file on the host volume), never in the repo.
- **Testing**: Intuit sandbox (fake company) for end-to-end before any production push; then run on **one** real camper PO as a pilot.

## Open questions for the business (blockers)

1. **QBO or QuickBooks Desktop?** (Ans from the file menus in Almyta: "Export to QuickBooks" → which format?)
2. **Which entities matter first?** Vendors + POs + Receive-to-Bill is the obvious money path; customers/items also fine.
3. **Tax handling**: what tax setup do they use in QB today (sales tax on invoices?).
4. **Who pushes the button**: fully automatic sync on save, or a manual "Sync to QuickBooks" button with preview? **Recommend: manual button + preview first.** Auto sync after it has been trusted for a month.
5. **Cut-over**: historical POs/SOs — backfill (potentially hundreds of transactions, noisy) or start fresh from a date?

## Rough effort estimate (engineering time)

| Scope | Effort |
|---|---|
| Phase 0 (today) | ½ day |
| Phase 1 API (QBO) | 3–5 weeks including sandbox + pilot |
| Phase 1 if Desktop | +50–100% |
| Phase 2 write-side | +2–3 weeks |
| Two-way | do not build |

## Recommendation

1. Do **Phase 0** *(done, deployed)*.
2. Hold a 30-min decision on the 4 open questions (QBO vs Desktop especially).
3. Start Phase 1 with **read-side only** (items/vendors, then POs) and a manual sync button with a preview.
4. Re-evaluate before any write-side posting.
