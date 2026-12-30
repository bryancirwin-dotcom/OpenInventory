# Note: Create a Comprehensive Instruction Manual (OpenInventory)

**Date:** 2026-12-18  
**Project:** OpenInventory (`https://github.com/bryancirwin-dotcom/OpenInventory`)  
**Current version at note time:** v0.5.3

## Purpose
Leave a clear reminder for both the project owner (Bryan) and future AI/dev sessions: OpenInventory needs a **comprehensive, end-user/admin instruction manual** that goes beyond the current reference notes.

## Current state
- `README.md` provides a quick overview and quick-start/update pointers.
- `docs/MANUAL.md` contains useful operational documentation, but it should be reviewed and expanded into a complete, task-oriented manual (or replaced by a clearly structured manual set).

**Status (v0.5.6): complete.** The manual was rewritten into
`docs/MANUAL.md` (front door: status callout, 15-minute first run, glossary,
table of contents) plus 11 task-oriented chapters in `docs/manual/`, verified
against the actual UI and API behavior.

## What “comprehensive” should cover
- [x] **Overview & concepts**: what OpenInventory does; key terms (item/SKU, vendor, PO, RFQ, change order, job #, warehouse/location, stock movement, BOM/production, etc.).
- [x] **Installation & first run**: Docker/manual install, installer (Windows/Linux), `.env`/config, ports, data volume/paths, first-login/admin/setup expectations.
- [x] **Configuration/Settings**: company/branding, SMTP/email, Shopify, QuickBooks/export settings, backups/maintenance settings; where settings are stored.
- [x] **Users & access** (current state + planned): document current auth/access behavior clearly; update when accounts/login are implemented.
- [x] **Items & catalog**: create/edit items, categories/units, barcodes (internal EAN-13 generation), photos, active/inactive, stock levels/reorder/max.
- [x] **Vendors & suppliers**: vendor records (create/edit), website field + Import contact info from website, primary/secondary vendor assignment, add-new-vendor flow, vendor contact/catalog usage.
- [x] **Purchasing workflow (end-to-end)**: RFQ/quote requests → PO creation → receiving → status lifecycle; vendor selection; PDF/email.
- [x] **Purchase Orders**: fields (PO #, Job #, vendor, terms/dates, notes, lines), edit history, receiving rules, cancel/close behavior.
- [x] **PO Change Orders**: when to use; draft/approve/reject/discard; numbering; line deltas; before/after totals; approval guards (received qty, stale draft snapshot); PDF/email visibility.
- [x] **Inventory/stock operations**: adjustments, transfers, receipts/issues, write-offs, transaction history, barcode usage.
- [x] **Sales/customers** (as implemented): orders/shipments/invoices or current scope; document actual behavior.
- [x] **Manufacturing/BOM/production** (as implemented): BOMs, work/production orders, consuming/producing stock.
- [x] **Reports/exports**: available reports, CSV exports, QuickBooks export, Shopify import behavior.
- [x] **Backup, restore, and data safety**: backup now/download, restore/upload, retention, where backups live, disaster-recovery copy guidance.
- [x] **Upgrade/update & release procedure**: standard Docker/installer update, remote no-git/SFTP host workflow, verification (`/api/health`, version), migration notes, release checklist.
- [x] **Troubleshooting & FAQ**: common install/build/SMTP/Shopify/import/DB issues, logs/diagnostics, recovery steps.
- [x] **Admin/developer appendix** (optional but useful): API overview, data model highlights, local dev/build/test, deployment notes.

## Style/format guidance
- Write for a small shop/admin user first; keep steps explicit.
- Use task-based sections (“How to create a PO”, “How to approve a change order”) with screenshots placeholders where helpful.
- Include examples (sample PO/change-order flow, backup/restore flow).
- Keep a “Current behavior / version notes” callout where features are evolving.
- Cross-link from README and in-app/help surfaces as appropriate.

## Follow-up when features change
1. Update the affected chapter in `docs/manual/` and the version notes in `docs/MANUAL.md`.
2. Re-check UI labels and API endpoints against the code before publishing a release.
3. When accounts/login land, replace the "no authentication" callouts in
   `docs/MANUAL.md`, `docs/manual/02-settings.md`, and
   `docs/manual/09-troubleshooting.md`.
4. Screenshots remain intentionally omitted to keep the manual compact and
   version-stable.