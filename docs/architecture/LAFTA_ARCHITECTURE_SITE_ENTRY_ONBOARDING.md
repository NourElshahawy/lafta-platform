# The site as the way in, and the first run

Status: a first version built on 2026-11-11 after the founder's direction (D-SITE-ENTRY-001, D-SITE-SHOWCASE-001, D-SITE-MOTION-001). The designs are PROPOSED (Q-ONB-01, Q-SITE-01 to Q-SITE-04).

## Two projects, one road

```
LAFTA site (laftastudio, Next.js, static, Arabic + /en)        LAFTA platform (this repository)
  /                    «شوف لفتة وهي شغّالة»  ─┐
  /features/<system>   «شغّال النهارده»        ├─ link ─►  /signup?activity=retail|salon|…   (public)
  /industries/<kind>   a four-step example     │
  /start               after sign-up          ─┘  link ─►  /login                              (public)
                                                           /invite/<token>   (an invited employee; not linked from the site)
                                                           /app              (the company dashboard, by permission)
                                                           /platform/login   (LAFTA's operator; never linked from the site, no sign-up)
```

- The site only **links**. It makes no request to the platform, holds no session and stores no account data. The platform's address comes from the site's `NEXT_PUBLIC_PLATFORM_URL`; there is no default, so no `localhost` or invented production address ships. Without it the site keeps its existing early-access button (WhatsApp), which is what the deployed site shows today.
- The platform does not depend on the site. `LAFTA_SITE_URL` (optional) only adds a "back to the site" link on sign-up and sign-in; it is validated as a plain http(s) address and never fetched (`src/app/site-url.ts`).
- The two repositories stay separate: no code is copied between them. The site's screenshots are static files made from the local acceptance demo (`laftastudio/site/tools/showcase`).

## Who is who

| Person | Where they enter | What they get |
|---|---|---|
| Visitor | The site | Pages and pictures only |
| Company owner | `/signup` | Their company, every product on, the first-run guide |
| Invited employee | `/invite/<token>` from the owner | The dashboard of their role and branches; no guide |
| Customer of a company | The company's store, website or portal link | No LAFTA account |
| LAFTA operator | `/platform/login` | The read-only console; no company data (D-PLATFORM-CONSOLE-001) |

A company user who opens `/platform` gets a 404; an operator who opens `/app` is sent back to the console. Both are checked on the server and covered by `tests/platform-operator.test.tsx` and the site's journey check.

## Sign-up

- `?activity=<key>` is checked against `ACTIVITIES` and only preselects the list. Anything else is ignored. The person can change it, and must choose one (there is no default any more, so a shop is not created as a clinic by accident).
- The line under the list names the systems `ACTIVITY_PRODUCTS` puts first for that activity, and says the rest stay available. It is the same soft order the dashboard uses (D-UX-ADAPT-001): it never switches a product.
- Nothing about sign-up's rules changed: the same endpoint, validation, rate limit (5 an hour per address) and single transaction.

## The first-run guide

`planOnboarding()` in `src/modules/dashboard/onboarding.ts` is a pure function of facts the dashboard page already read under row-level security.

- Shown only when the person has `org.manage`. A step whose permission the person lacks is left out; a product that is off is never offered.
- Steps: the systems page; the first record of the activity's main product (`/app/erp/items` or `/app/setup`); the team page. Each is a link to an existing screen. The guide performs no action itself.
- "Done" comes from the company's own data: an active item exists, or a service and a provider exist; more than one member. Another company's data cannot count (row-level security; tested).
- Closing it sets a cookie named after the company's id (`lafta_guide_<orgId>`, httpOnly, one year). It changes no company data, so it needs no migration and no idempotency key. The cost: it is per browser (Q-ONB-01).
- When everything detectable is done the guide is not shown, so companies that existed before never see it.
- While the guide is shown the older single "next step" card is not, so the same hint is not said twice.

## What was deliberately not built

- No payment, plan choice, trial length or price anywhere on the road.
- No email is sent on sign-up; invitations still show their link to the owner (no real mail service, D-COST-001).
- No onboarding for invited employees, no product tour, no tooltips that follow the pointer.
- No English interface for the platform.
