# LAFTA — Zero Additional Cost Policy / D-COST-001

**Status:** CONFIRMED — founder explicitly approved on 2026-11-09.
**Applies to:** LAFTA initial development, local testing, research, and pre-launch prototyping. Does not assert that future production hosting is cost-free.
**Owner:** LAFTA founder.

## Approved decision

1. **No new paid APIs** may be introduced or used at this stage, including pay-per-request AI/OCR/LLM APIs or usage-based fallbacks. A trial requiring a card or with automatic paid upgrade is not an acceptable zero-cost default.
2. **No third-party SaaS subscriptions** that require payment may be added or activated. A GitHub repository or free Skill may be studied as a reference; do not embed source code or install a service without checking licensing, requirements and actual cost.
3. Prefer **free, legally usable, open-source components and reference implementations**, and already-available local resources. Public GitHub links are learning references, not an approval to copy code.
4. **AI document reading must have a local/offline-capable no-paid-API path**, with human review before finance/inventory posting, manual data entry fallback, per-organization usage limits, and protection against repeat processing of identical content. Choice of OCR/model and exact limits are **OPEN**, not approved by this policy.
5. If a capability requires an external paid service, **leave its live integration disabled and document a free/local/manual/test alternative where feasible**. No automatic upgrade, metered charge, or chargeable activation without separate founder approval.
6. **Analytics totals should be computed deterministically from authorized business records** (e.g., SQL), not made dependent on paid AI. Optional AI prose may be omitted or generated locally only if it adds value and the device can support it.
7. Cost and technical feasibility must be disclosed honestly. Open-source software may have **hardware, RAM/GPU, electricity, maintenance, storage, hosting, email/SMS, payment processing and legal/compliance costs**. 'No new paid APIs' does not mean the live production business is free forever.
8. Do not make destructive data/code changes to enforce this policy. Confirm existing behavior and run safe tests before altering providers, quotas or business rules.

## Rationale — approval and interpretation

- **Founder-approved motivation:** no additional spending at the beginning; avoid AI usage credits, hidden recurring fees and exposure to repeated uploads by customers.
- **System consequence:** preserve useful customer workflows when AI or an external integration is disabled; measure resource consumption and contain duplicate processing.

## Explicitly still OPEN

- Is 20 OCR images/month only illustrative? **YES — it was an example, not a fixed approved limit.** Final per-plan quota and reset interval remain OPEN; code values 30/50/300/2000 are existing defaults, **not** approved future pricing.
- What consumes quota: successful unique read, attempt, accepted job, failure, retry? How are credits restored after technical failures? OPEN.
- Whether OCR results deduplicate only identical bytes within a company; how to handle visually same but changed photos; branch permissions and tenant isolation. OPEN technical rules.
- Hardware budget and practical accuracy of Tesseract/PaddleOCR on Egyptian Arabic/English invoices. OPEN, requires benchmark.
- How integrations that unavoidably cost money (real SMS, payment gateways, public hosting) will launch. **DEFERRED live activation** pending separate approval; do not silently remove the business capability from V1.
- The founder's existing Claude subscription/usage is a separate expense and is **not** made free by GitHub Skills.

## Safety / acceptance gates for Claude

- No dependency on `ANTHROPIC_API_KEY` or any other paid AI key for routine LAFTA data entry/analytics.
- Uploading identical bytes 50 times must not trigger 50 OCR jobs or 50 quota charges **under the subsequently approved quota policy**; never expose a document across organizations to deduplicate.
- When the quota is exhausted or local OCR fails, retain authorized upload/manual-entry/review workflows; never auto-post an OCR result to accounts or stock.
- Prevent concurrent requests from bypassing limits, and log usage without leaking confidential document content.
- Explain any function that cannot be implemented and tested on existing hardware at zero incremental spend, rather than secretly substituting a paid hosted service.

## Priority

This approved budget/operating constraint applies across **all LAFTA V1 modules**. It does not override security, tenant isolation, lawful accounting or explicitly approved product decisions. If a conflict arises, identify it for founder review rather than guessing.
