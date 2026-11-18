# InvenTree — what we are missing (and what is worth taking)

Feature gap analysis against **InvenTree** (inventree.org, MIT) as of their current docs. Not a fork — a shopping list.

## Where we are already ahead or comparable

| Area | Us | InvenTree |
|---|---|---|
| PO lifecycle (create → partial receive → revision-edit → PDF/email → vendor catalog) | ✅ richer/auditable | basic POs |
| SO lifecycle (partial ship, revision history, shipped-line locks) | ✅ richer | basic SOs |
| Photos & photos-in-Almyta import | ✅ | ✅ (but theirs only covers Part image, no draw/CAD import like ours) |
| Mobile-friendly build-to-order shop UI | ✅ | ❌ (desktop-first) |
| Vendor catalog + preferred vendor semantics | ✅ | ✅ (supplier parts + price breaks — deeper) |
| Auto Purchasing (suggest from reorder) | ✅ | ✅ (same idea) |
| MRP requirements from open SOs/BOMs | ✅ | ❌ (no MRP view) |
| Barcode scanning flows (stock in/out, pick & pack) | ❌ partially | ✅ multiple |

## What InvenTree has that we lack

### High value for MRO (recommended)

1. **Serial/batch traceability for built units** — trackable parts get a unique serial or batch code; the whole camper build traces back to suppliers/POs. InvenTree has full serial/batch support + test results against serials. *For an MRO-style manufacturer this is the single biggest missing piece.*
2. **Pack quantities & supplier price breaks** — buy reels of 100 screws or 250 ml tins; POs receive packed quantities with pack-price math. Our vendor catalog has cost but no pack-breaks.
3. **Maximum stock / overstock flagging** — we only flag below-reorder; max level + overstock shown alongside low.
4. **Hierarchical stock locations** (warehouse → room → shelf/bin) + *structural* vs *external* locations; better than flat warehouses for a shop with multiple rooms.
5. **Parameter engine (custom attributes with units/templates)** — e.g. ` Weight, Material, Length, Max load` on parts, sortable/filterable parametric tables; used for build QA sheets, comparisons.
6. **Build order allocation** — reserve stock to a specific build before consuming (our production order consumes at "Complete", no reservation step). InvenTree allocates at BOM lines with manual/auto modes.
7. **Part parameters + Test results** — record pass/fail per build output for QA.
8. **CSV import wizard** — bulk load any CSV with column mapping (we have one-off scripts; no user-facing importer).

### Medium value

9. **Hierarchical part categories** (we have a flat string; theirs is a tree with category-default parameters + thumbnails).
10. **Reports engine** — template-based printing (labels, BOMs, packing slips). We have PO PDF + valuation CSV only; prints and labels would be new.
11. **Part variants (template parts + variants)** — e.g. `EDDY-{model}` as a template with variants per truck/bed.
12. **Part locking** — lock a part or whole BOM from edits once in production (we have BOM validation only pre-build).
13. **Minimum/maximum / overstock / reorder-at-zero alerts in one view** — small UX win over separate screens.
14. **Data import of attachments/notes per part** — we have a note field on orders; parts have no note field.

### Deliberately skip

- **Plugin system** — big machinery; our "plugin" surface is small enough to keep as code.
- **Admin center with global permissions hierarchy** — depends on our (unbuilt) user model; revisit after auth.
- **Supplier-part availability polling via plugin** — no API to poll reliably; skip.
- **External build orders (outsource our build to a supplier)** — not how MRO operates.

## Recommended build order for MRO

| Priority | Feature | Why | Effort |
|---|---|---|---|
| 1 | **Serial/batch traceability for built units** | Camper QA + recall readiness; the MRO-unique requirement | 2–3 weeks |
| 2 | **Pack quantity + price breaks in vendor catalog** | Direct cost-accuracy win on every PO | 1–2 weeks |
| 3 | **Minimum + maximum stock with overstock badge** | Trivial; instantly useful | 2–3 days |
| 4 | **Stock location hierarchy** | Needed before we out-grow 2 warehouses | 1–2 weeks |
| 5 | **Parameter engine (custom attributes + parametric filter)** | Powers future QA sheets/queries | 2–4 weeks |
| 6 | **Build allocation (reserve vs consume)** | Prevent double-commit on camper materials | 1 week |
| 7 | **Template-based reports (label printing)** | Extends the PO PDF engine | 2–3 weeks |
| 8 | **Part variants** | Useful once catalog grows | 1 week |
| 9 | **CSV import wizard** | Most valuable right before/after a migration | 1 week |
| 10 | **Part locking** | Small governance win | 2–3 days |

Note: none of this replaces OpenInventory — it *rounds out* what Fishbowl and InvenTree do, applied to our model.

## What I would **not** port

- Their admin/permissions hierarchy until our user-model exists (auth is still unbuilt).
- Their plugin system.
- Supplier-part availability polling (unreliable APIs, brittle).
