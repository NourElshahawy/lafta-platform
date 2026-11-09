# LAFTA — Architecture note for D-COST-001 (2026-11-09)

**Status:** CONFIRMED operating constraint; technical components remain PROPOSED until benchmarked and approved.

## Across the ecosystem

- Billing/plans: keep existing quota mechanisms where safe; do not conflate user permissions with plan entitlements. Exact OCR quantity and counting rules OPEN.
- AI/document intelligence: keep a provider abstraction, but production path for initial development must not require a paid model API. Explore locally executable OCR + parser + human reviewer + manual fallback. Test on actual Egyptian Arabic/English invoices. Do not enable billed model fallbacks.
- Analytics: compute metrics from authorized database records; AI narrative is optional, not a dependency.
- Notifications: in-app notifications, local templates and test mail capture may be feasible without paid services; real SMS, WhatsApp, push gateways, transactional email reputation/delivery can incur costs. Disable paid channels pending approval; distinguish 'queued' from 'delivered'.
- Commerce/payments: simulate/test order/payment state machines without live payment gateway charges. Do not simulate successful collection as actual payment.
- Operations/ERP/CRM/Marketplace/Websites: source repositories are conceptual references only. Any externally hosted dependency with a billable account is subject to D-COST-001 approval gate.
- Shared security: protect tenant isolation; ensure local processing protects original files and records audit history.

## Failure modes

- AI unavailable: document remains reviewable and manually enterable; no autopost.
- External integration unavailable/disabled: show accurate status, queue where safe, never claim a message/payment was delivered/settled.
- No adequate local hardware: record the limitation and propose a manual/test mode; do not switch secretly to a paid service.

## Explicit non-decisions

- No chosen OCR library, OCR count, installed desktop architecture, hardware target or free public hosting provider yet.
- No actual changes to the app repository were made by this policy document.
