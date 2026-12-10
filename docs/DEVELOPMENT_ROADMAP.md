# QuickBite Development Roadmap

Development plan and progress tracker. Last updated: 7 December 2026. This update changes documentation only; it does not execute SQL, deploy the application, or commit changes.

## Sources and tracking conventions

Reviewed references:

- **Brief:** [PROJECT_BRIEF.md](../PROJECT_BRIEF.md)
- **Instructions:** [AGENTS.md](../AGENTS.md)
- **PRD:** [PRD.md](PRD.md)
- **Journeys:** [USER_JOURNEYS.md](USER_JOURNEYS.md)
- **Wireframes:** [WIREFRAMES.md](WIREFRAMES.md)
- **Database:** [DATABASE_PLAN.md](DATABASE_PLAN.md)
- **Notification reference:** [order-notifications.json](../automations/order-notifications.json)
- **Finalized M04 decisions:** [M04_IMPLEMENTATION_PLAN.md](M04_IMPLEMENTATION_PLAN.md)
- **Backend setup:** [M04_BACKEND_SETUP.md](M04_BACKEND_SETUP.md)
- **Persistent checkout verification:** [M04_PERSISTENT_CHECKOUT.md](M04_PERSISTENT_CHECKOUT.md)

Milestones and implementation tasks originally started **Not started**; current statuses below record the work covered so far. Existing exercises and workflow exports are references, not evidence that the planned product meets its acceptance criteria. `[ ]` means pending; `[x]` records completed implementation with review evidence. Outstanding browser and live-database acceptance checks are recorded separately and are not implied to have passed. IDs are stable; each task row is a separate, independently reviewable unit of work. The final landing-page brief expands M01 rather than adding another milestone.

For every task, the milestone prerequisites and relevant documents apply. Complete task rows in order unless an explicit dependency says otherwise. Each row states its implementation scope/deliverable, acceptance criterion, and suggested verification. Keep changes limited to that task and report files changed, checks performed, checks omitted, and remaining risks. Do not bundle the whole milestone into one Codex request.

## Delivery rules and release gates

- Start with HTML, CSS, and JavaScript. Introduce Supabase/PostgreSQL in M04, secure administration in M05, and n8n in M07. Avoid unnecessary frameworks or packages.
- Preserve QuickBite branding: primary `#FF3535`, secondary `#171717`, white background, `#FFF2F2` accent, Poppins headings, Inter body, and **Good food. Delivered fast.** Use accessible colour combinations and FCFA (XAF).
- All customer details and payments are fictional/simulated. No real payment processing, card collection, or embedded privileged credentials at any stage.
- Introduce keyboard access, safe text rendering, validation, error states, and appropriate tests with each feature. M12 consolidates verification; it is not the first security or testing milestone.
- **Prototype gate after M03:** complete mock guest flow, explicitly without durable storage or production security claims.
- **MVP gate after M05:** PRD F01–F11 and A01–A14 pass against persistence and protected administration. Do not add advanced integrations to compensate for missing MVP behavior.
- **Course extensions M06–M11:** retain the working MVP while teaching APIs, automation, agents, and professional workflows. M06 expands API concepts; necessary Supabase/backend calls already occur in M04–M05.
- **Release gate M12:** verified staging-to-release process, security/privacy evidence, and rollback plan. M13 is final demonstration and handover.

## M01 — Build the QuickBite landing page

**Status:** Implementation complete; browser acceptance checks pending. **Priority:** MVP foundation.

**Objective:** Deliver a branded, responsive homepage with clear entry into the ordering journey.

**Prerequisites/dependencies:** Read all six planning documents; inspect existing files and agree the application entry path before editing. No other milestone required. Resolve navigation to not-yet-built screens using the staging approach in the final task brief.

**Implementation requirements:** Semantic HTML, simple responsive CSS, accurate demo copy, visible focus, safe navigation, and no invented service promises. JavaScript only if necessary.

**Expected deliverables:** Homepage and its minimal styling/assets, plus a review summary. Detailed implementation brief is at the end of this roadmap.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [x] M01-T01 | Inspect entry points and map the homepage sections/navigation to existing files. | Reviewable file scope and destination map exist; unrelated lessons are excluded. | Check destination paths and existing behavior before changes. |
| [x] M01-T02 | Build semantic header, hero, demo notice, navigation section, and footer. | Exact tagline, Browse meals action, and fictional-service notice appear; no account gate. | Check heading order, link behavior, keyboard traversal, and page title. |
| [x] M01-T03 | Apply brand styles, responsive layout, focus states, and font fallbacks. | No clipping at 320/768/1280 CSS pixels or 200% text zoom; readable contrast. | Inspect each viewport, keyboard focus, and font-loading failure. |

**Relevant documents:** Brief brand/phases; Instructions; PRD sections 1, 6–7; Journeys customer steps 1–2; Wireframes screen 1. **Milestone acceptance:** All three rows pass; links either reach built screens or clearly marked in-page milestone notices without broken destinations.

## M02 — Build the dynamic food menu

**Status:** Implementation complete; browser acceptance checks pending. **Priority:** MVP, F01–F02; prepare F03.

**Objective:** Render and explore the available menu from temporary fictional data.

**Prerequisites/dependencies:** M01 complete. Confirm fixture IDs, categories, descriptions, image references, and availability; do not silently replace existing meals.

**Implementation requirements:** Reusable plain-JavaScript rendering, safe text output, combined search/filter behavior, accessible controls, and explicit load/error/empty states. Do not wire Add to cart until M03; identify staged actions clearly.

**Expected deliverables:** Menu page, fictional data fixture, rendering/filter functions, and navigation from Home.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [x] M02-T01 | Define meal fixture and render available meal cards. | Every available meal shows image, name, description, category, and integer FCFA price; unavailable meals cannot be ordered. | Render all fixtures; verify image alternatives, safe text, and unavailable records. |
| [x] M02-T02 | Add labeled search, category filtering, reset, and no-results feedback. | Case-insensitive name search and category combine correctly; reset restores available meals. | Search “burger”; combine incompatible category; clear inputs. |
| [x] M02-T03 | Complete responsive cards and loading/error/empty states; replace the staged Home menu destination. | Mobile cards fit; failed load is distinct from no available meals; Home reaches Menu. | Empty fixture, simulated load failure/retry, keyboard and viewport checks. |

**Relevant documents:** PRD F01–F02, A01–A02; Journeys exploration/exceptions; Wireframes screen 2; Database `meals`. **Milestone acceptance:** Menu criteria and states pass with mock data; no database dependence.

## Progress recorded - 7 December 2026

- [x] **M01:** Homepage structure, branded responsive styling, accessibility patterns, navigation, and subsequent visual refinements implemented. User browser feedback informed button/card styling.
- [x] **M02:** Four available fictional meals with stable IDs/local images, dynamic rendering, combined name/category filtering, reset/counts, loading/error/Retry/empty states, and homepage integration implemented. The current catalogue comes through the shared backend adapter; JSON remains an educational fixture.
- [x] **M03-T01 + authorized OPT-02:** Reusable cart management, Add to Cart, quantities 1-99, explicit removal, and cross-page/refresh persistence implemented. `quickbite_cart` stores only meal IDs/quantities; corrupt data and storage failures are handled.
- [x] **M03-T02:** Current unit prices, line totals, subtotal, fixed 0 FCFA delivery, final total, and synchronized quantity-based navigation counts implemented. Invalid/missing/unavailable items block payable totals and checkout eligibility.
- [x] **M03-T03:** Guest delivery fields, existing validation limits, custom inline/error-summary feedback, first-invalid-field focus, Edit cart, and gated checkout navigation implemented.
- [x] **M03-T04:** Explicit mock success/failure adapter, in-memory snapshots/confirmation, submission guards, price review, and safe cart clearing implemented. Mock mode remains selectable for learning and is never an automatic fallback.
- [x] **M04-T01:** Architecture finalized: Node 24/Express, same-origin localhost:8000, restricted file serving, server-managed guest sessions/CSRF, fixed 24-hour authorization window, text meal keys, UUID orders/items, reserved profiles, and no customer table.
- [x] **M04-T02/T03:** Schema/seed/security scripts prepared; the user reported creating the Supabase schema, seed, and security configuration. Corrected the managed-role ADMIN-option grant error in `02_security.sql`. Administrator provisioning/login/dashboard remain deferred to M05.
- [x] **M04-T04:** Atomic PostgreSQL checkout and protected confirmation RPCs, canonical payload hashing, session-bound idempotent retries, row locking, trusted calculations, restricted execution, Express API/session/CSRF infrastructure, and catalogue connectivity implemented in source.
- [x] **M04-T05:** Persistent order adapter is now default; confirmation uses database-returned snapshots/amounts. Added protected read-only attempt recovery, refresh-safe metadata, receipt acknowledgment, explicit learning mode, accurate storage-clear warnings, and revised privacy notices. No delivery details or confirmations are written to browser storage or URLs.

**Evidence and artifacts:** Application files include `cart.js`, `cart-page.js`, `cart.html`, `checkout.js`, `checkout.html`, `mock-order.js`, `catalogue.js`, `order-api.js`, `server.js`, and `server-utils.js`, alongside the shared homepage/styles. SQL files are under `supabase/`; setup and manual verification are documented in the M04 documents linked above. Existing educational exercises remain untouched.

**Checks actually performed:** Latest `npm test`: **23 passed, 0 failed, 0 skipped**. Tests include real local Express HTTP requests with mocked Supabase responses plus simulated frontend DOM/storage/fetch tests. Coverage includes field/quantity validation, forged totals, canonical hashes, filters/cart regression, persistent-success UI, changed-price review, failure preservation, duplicate/lost-response retries, authorized recovery, guest A/B isolation, no-store responses, and storage-clearing outcomes. JavaScript syntax checks and static HTML/link/ARIA/CSS/SQL-structure checks passed. Earlier local HTTP asset checks and selected homepage contrast calculations also passed. These tests do not establish live PostgreSQL behavior.

**Live execution evidence:** The user reported successful schema/seed/security setup (01 and corrected 02). Agent work has not executed Supabase SQL or contacted the live project. Execution of **03_checkout.sql** and **05_confirmation_recovery.sql**, and results from the updated rollback-only **04_verify_checkout.sql**, have not been independently verified.

**Before advancing to M05:**

- [ ] Confirm 03 has succeeded, then execute 05 once if not already applied; do not rerun successful one-time 01/02/03 migrations.
- [ ] Run updated 04 verification after 03 and 05 in development; verify atomic rollback, prices, hashes, expiry, and permissions. Run ROLLBACK separately if an assertion interrupts its test transaction.
- [ ] Verify live persistent success/failure, one-order retries after lost responses, protected recovery and guest isolation against the actual Supabase project.
- [ ] Perform two-session SQL concurrency/locking checks; single-session or mocked tests do not prove contention behavior.
- [ ] Complete browser checks at 320/768/1280 CSS pixels and 200% text zoom; keyboard/skip-link/focus, screen-reader announcements, final contrast/font fallback, and Console/Network checks.
- [ ] Review local-development limits: server restart loses session authorization; production needs HTTPS and durable shared session/attempt storage. Keep secrets excluded and server-side.

**Next:** Finish M04 acceptance verification above, then begin **M05-T01**, including controlled administrator provisioning and secure Supabase Auth access. M05 and all later milestones remain Not started. The complete MVP/release gates have not yet passed. This roadmap update makes no commit.

## M03 — Implement cart and checkout with local/mock data

**Status:** Implementation complete; browser acceptance checks pending. **Priority:** MVP prototype, F03–F07.

**Objective:** Demonstrate the entire guest ordering journey before introducing persistence.

**Prerequisites/dependencies:** M02. User approved fixed 0 FCFA delivery, quantities 1-99, existing delivery validation, and F13/OPT-02 localStorage cart persistence. Only IDs/quantities are persisted; mock delivery/confirmation data remains in memory. Database persistence is introduced separately in M04.

**Implementation requirements:** One line per meal, positive whole quantities 1-99, integer FCFA, fixed zero delivery fee, visible totals, fictional delivery fields, simulation success/failure, and duplicate-click prevention. Mock confirmations must explicitly say they are not durable orders. Never persist delivery data in browser storage.

**Expected deliverables:** Cart, checkout, mock order adapter, and confirmation screen; working navigation and feedback.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [x] M03-T01 | Implement cart state, Add controls, quantity editing, and Remove. | Re-add increases existing quantity; invalid quantity is rejected; removing last item yields empty cart. | Re-add burger; test blank/0/-1/1.5/text; remove all items. |
| [x] M03-T02 | Calculate and display line totals, subtotal, fee, final total, and cart count. | Two 2500 FCFA burgers yield 5000 subtotal and 5000 final total with approved fixed zero fee. | Single/multiple meals, edits, removals, and integer arithmetic. |
| [x] M03-T03 | Build guest delivery form with inline errors, error summary, and Edit cart. | Invalid details block submission; empty-cart checkout redirects with explanation; valid entries survive correction. | Missing and boundary-length fields, formatted phones, keyboard/error focus. |
| [x] M03-T04 | Add mock success/failure submission and full confirmation. | One result per attempt; failure retains cart; reference/items/totals/delivery/Pending/simulation label appear on success. | Success, simulated failure, repeated click, unavailable item, changed mock price/review. |

**Relevant documents:** PRD F03–F07, A03–A08/A14; Journeys customer flow; Wireframes screens 3–5; Database calculation rules. **Milestone acceptance:** Prototype gate passes; no claim of server-authoritative totals, durable storage, or secure mock administration.

## M04 — Introduce the database and persistent orders

**Status:** Implementation and local automated checks complete; live SQL, Supabase integration, concurrency, and browser acceptance verification pending. **Priority:** MVP foundation for persistence and security.

**Objective:** Replace mock storage with trusted order creation and protected guest confirmation.

**Prerequisites/dependencies:** M03 and finalized decisions in M04_IMPLEMENTATION_PLAN.md. Use the local Express backend, server-managed guest sessions, and Supabase PostgreSQL. Administrator provisioning is deferred to M05; live database setup and acceptance verification are distinct from source implementation.

**Implementation requirements:** Four tables (text meal IDs; UUID orders/items; profiles reserved for future Auth identities), restrictive RLS/grants, historical snapshots, integer FCFA, trusted calculations, transactional writes, and guest isolation. No administrator accounts or active Auth login are introduced in M04. Keep credentials server-side. Read current prices/availability and require review if changed.

**Expected deliverables:** Reviewed schema/migrations when authorized for implementation, fictional seed records, access policies, trusted order/confirmation operations, and persistent client adapter.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [x] M04-T01 | Finalize server/session contract, field rules, and schema change plan. | Guest authorization, retry identity, expiry, fee/limits, and environment choices are explicit before database work. | Walk through lost response, second guest, and price-change scenarios. |
| [x] M04-T02 | Create meals/orders/order_items/profiles structure and fictional seed data in a development environment. | Keys, constraints, snapshots, nullable deleted-meal link, and amount limits match the reviewed plan. | Invalid inserts, FK behavior, snapshot retention after rename/reprice/delete. |
| [x] M04-T03 | Establish restrictive grants/RLS and backend role/function prerequisites; reserve administrator provisioning for M05. | Public reads available meals only; orders/items/profiles are not broadly exposed; no profile self-promotion. | Direct guest/non-admin requests and role-edit attempts; inspect credential exposure. |
| [x] M04-T04 | Implement atomic trusted checkout with authoritative totals and idempotent retries. | Same authorized attempt creates one complete order; failure creates no partial accepted order; changed payload is rejected. | Forged totals, overflow, concurrent duplicate attempts, interrupted response, concurrent price/availability edits. |
| [x] M04-T05 | Implement scoped guest confirmation and connect the persistent adapter. | Confirmation appears only after commit; unrelated/expired guest access is denied; no delivery data in local storage/logs. | Guest A/B, guessed references, expired secret, reload/retry under defined session behavior. |

**Relevant documents:** Database sections 2–11; PRD F05–F08, A06–A10/A13–A14; Journeys checkout recovery; Wireframes confirmation/access states. **Milestone acceptance:** Persistent customer flow and direct-access privacy tests pass before administration UI work begins.

## M05 — Implement the secure administrator dashboard

**Status:** Not started. **Priority:** Complete MVP, F08–F11.

**Objective:** Enable authorized staff to manage meals and orders and review simulated sales.

**Prerequisites/dependencies:** M04 live persistence/privacy acceptance and tested policies. Provision the initial Auth administrator through a controlled process in M05-T01 before enabling dashboard access. No hardcoded login or browser-only role gate.

**Implementation requirements:** Secure login/logout, session expiry handling, Orders/Menu/Sales sections, valid status transitions, preserved snapshots, confirmed deletion, and mobile access. Check permissions at the trusted boundary for every protected operation.

**Expected deliverables:** Login page, dashboard sections, validated status operation, meal-management controls, protected sales summary, and MVP verification record.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M05-T01 | Provision initial administrators securely, add reviewed admin-only access policies, and implement Auth sign-in/out with verified-role dashboard entry. | Non-admin/signed-out access is denied through UI and direct requests; sign-out removes access. | Invalid credentials, non-admin account, session expiry/revocation, protected bookmark. |
| [ ] M05-T02 | Build order list/detail and permitted status updates. | Only proposed allowed transitions persist; stale writes fail clearly; historical prices cannot be edited. | Valid transitions, final statuses, concurrent updates, load/save failure. |
| [ ] M05-T03 | Build meal add/edit/availability/deletion editor. | Required fields and whole positive prices validated; deletion requires confirmation and preserves snapshots. | Invalid prices/fields, Cancel delete, unavailable cart item, persistence after reload. |
| [ ] M05-T04 | Add all-time basic simulated sales and accessible mobile dashboard states. | Two orders 5000/4000 show 2 and 9000 FCFA; cancellation of latter shows 1 and 5000; empty states differ from errors. | Sales fixture, unauthorized aggregate reads, keyboard, mobile cards, zero data. |
| [ ] M05-T05 | Verify the complete MVP and document its baseline. | PRD A01–A14 pass or any blocker is fixed before advanced work. | End-to-end guest-to-admin flow plus all security, calculation, and recovery checks. |

**Relevant documents:** PRD F08–F11/A09–A14; Database permissions/status/sales; Journeys administrator flow; Wireframes screens 6–7. **Milestone acceptance:** MVP gate passes; no automation or AI is required to complete an order.

## M06 — Introduce and integrate APIs

**Status:** Not started. **Priority:** Post-MVP course extension.

**Objective:** Teach explicit API contracts and prepare a controlled integration boundary without replacing working MVP logic.

**Prerequisites/dependencies:** M05 MVP gate. Supabase/backend APIs already exist from M04; this lesson formalizes and extends their use. No third-party vendor is selected by this roadmap.

**Implementation requirements:** Document request/response fields, authorization, errors, limits, timeout/retry rules, and minimal payloads. Use a mock integration first and server-held secrets if an external service is later approved.

**Expected deliverables:** API contract examples, mock consumer, and validated order-event interface for automation.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M06-T01 | Document existing menu/order/admin contracts with fictional examples. | Contract identifies public/protected fields and exposes no tokens or privileged keys. | Compare contract to current responses; malformed/unauthorized requests. |
| [ ] M06-T02 | Build a mock integration consumer with timeout/error handling. | Integration failure does not undo or duplicate a committed order. | Timeout, malformed JSON, unavailable dependency, repeated request. |
| [ ] M06-T03 | Define a restricted accepted-order event contract and test receiver. | Event identifies one committed order and contains only necessary fields; unauthenticated input is rejected. | Forged event, replay, missing fields, oversized payload. |

**Relevant documents:** PRD security/reliability and F15; Database trusted operations/privacy; Journeys confirmed-order outcome. **Milestone acceptance:** Contracts and negative tests pass without weakening MVP boundaries.

## M07 — Automate repetitive business workflows

**Status:** Not started. **Priority:** Future product feature F15; course lesson.

**Objective:** Reuse the introductory n8n workflow to prepare controlled order notifications.

**Prerequisites/dependencies:** M06; inspect the reference export and resolve status, recipient, and condition issues below. Use local/test execution and an explicitly controlled recipient or message sink.

**Implementation requirements:** Preserve the original learning reference; make an adapted version only in a later implementation task. Use saved item snapshots and trusted totals, authenticate triggers, and isolate notification failure from checkout success.

**Expected deliverables:** Reference walkthrough, adapted notification workflow, fictional payload mapping, and sandbox execution evidence.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M07-T01 | Review manual trigger → sample data → condition → message generation reference. | Explain all four nodes and confirm it generates text only; verify the condition in an n8n test environment before reuse. | Sample confirmed input, nonmatching input, multiplication giving 7500 FCFA. |
| [ ] M07-T02 | Adapt the payload/status mapping for saved multi-item orders. | Use committed snapshots/totals and Pending/accepted-event semantics; no checkout email field added silently. | Multi-item order, cancelled/nonaccepted event, absent optional data. |
| [ ] M07-T03 | Add authenticated test trigger and controlled notification sink. | One authorized event produces one test output; duplicate or invalid input does not cause duplicate delivery. | Replay, forged trigger, provider failure, no uncontrolled recipients. |

**Relevant documents:** Notification reference; PRD F15/A14; Database payment/snapshot/privacy rules; Journeys later features. **Milestone acceptance:** Controlled notification demonstration works; no real-customer messages or live credentials are embedded.

## M08 — Introduce AI agents

**Status:** Not started. **Priority:** Future/course extension, not MVP.

**Objective:** Teach a small agent that drafts a staff-facing summary from fictional, limited data.

**Prerequisites/dependencies:** M07. Choose provider, budget, test data policy, and allowed tools before integration. This agent is a learning component; customer chat arrives in M10.

**Implementation requirements:** Read-only/minimal inputs, explicit task boundaries, structured output validation, server-side model credentials, and human review for any proposed action. The agent cannot set prices, statuses, payments, roles, or authorization.

**Expected deliverables:** Agent specification, sandbox prototype, and evaluation examples.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M08-T01 | Define inputs/tools/output and prohibited actions. | No unnecessary delivery data or broad database credential reaches the model. | Review sample payload and permission matrix. |
| [ ] M08-T02 | Build a bounded summary prototype and validation/fallback. | Invalid/unavailable model output returns a safe fallback; no database mutation occurs. | Normal sample, hallucinated fields, prompt injection, model outage. |
| [ ] M08-T03 | Evaluate a fixed fictional scenario set and record limits. | Every scenario checks prohibited-action refusal and grounding; failures block expansion. | Repeated runs, cost/latency capture, malicious embedded meal text. |

**Relevant documents:** Brief AI phase; PRD F16/F17 and privacy; Database permission boundaries. **Milestone acceptance:** Read-only agent remains separate from core ordering and passes the agreed evaluation set.

## M09 — Build multi-step automations

**Status:** Not started. **Priority:** Future/course extension.

**Objective:** Combine validated events, deterministic workflow steps, optional AI summaries, and controlled notifications.

**Prerequisites/dependencies:** M07–M08. Decide whether durable event/delivery tracking needs additional storage; the four-table MVP does not include it.

**Implementation requirements:** Validate event → obtain permitted committed data → format deterministic confirmation → optionally draft internal summary → send to test sink → record outcome. Define bounded retries, replay handling, and manual recovery. AI failure must not change authoritative order data.

**Expected deliverables:** Multi-step workflow, event/delivery tracking decision, failure/recovery procedure.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M09-T01 | Design step contracts, deduplication keys, and durable recovery approach. | Crash/retry behavior and any required schema extension are reviewed before implementation. | Walk through failure between each pair of steps. |
| [ ] M09-T02 | Connect deterministic processing and optional agent branch. | AI errors use fallback or skip the internal summary; saved order/payment/status remain unchanged. | Bad payload, missing order, model error, unauthorized data lookup. |
| [ ] M09-T03 | Add bounded retries, outcome recording, and manual replay. | Replayed completed events do not resend; partial failure is visible and recoverable. | Duplicate/out-of-order events, sink outage, restart mid-run. |

**Relevant documents:** PRD F15–F17; Database unresolved history/storage decisions; M06 event contract; notification reference. **Milestone acceptance:** Traceable test run and failure recovery demonstrated without changing the MVP financial rules.

## M10 — Integrate an AI assistant into QuickBite

**Status:** Not started. **Priority:** Future F16.

**Objective:** Add optional customer support grounded in approved QuickBite information.

**Prerequisites/dependencies:** M08–M09 and working MVP. Approve support topics, provider, rate limits, retention, and evaluation criteria. Start with public FAQs/menu data only.

**Implementation requirements:** Clearly label AI responses, provide unavailable/error states and a close control, and keep browsing/checkout usable without chat. No order write tools, real payment help, or cross-customer lookup. Personalized order support needs a separate authorization design before adding it.

**Expected deliverables:** Protected server AI endpoint, accessible chat UI, grounded response rules, and evaluation record.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M10-T01 | Build grounded public-support endpoint with limits/fallbacks. | Answers use permitted facts; unknowns are acknowledged; secrets and delivery data stay excluded. | Unsupported promises, injected instructions, abusive requests, provider outage. |
| [ ] M10-T02 | Add accessible optional chat interface. | Keyboard can open, use, and close it; chat does not trap focus or block checkout. | Mobile, keyboard, announced replies, timeout recovery. |
| [ ] M10-T03 | Run agreed support/privacy evaluation and MVP regression. | Assistant cannot change orders/roles or reveal another guest's information; MVP still passes. | Cross-customer requests, false price claims, prompt injection, checkout with AI disabled. |

**Relevant documents:** Brief AI support; PRD F16 and accessibility/privacy; Journeys future features; Database guest boundaries. **Milestone acceptance:** Evaluated optional support works independently of checkout; no autonomous business actions.

## M11 — Introduce professional development workflows

**Status:** Not started. **Priority:** Course quality extension.

**Objective:** Formalize review, reproducible checks, and environment practices already used throughout development.

**Prerequisites/dependencies:** M10 in the course sequence. Small diffs, reviews, safe configuration, and testing begin at M01; they are not deferred here.

**Implementation requirements:** Inspect repository/tooling first; avoid destructive initialization or unnecessary dependencies. Establish task branches, concise PRs, secret-safe configuration examples, and automated checks appropriate to the application.

**Expected deliverables:** Contribution/check instructions, review template, CI configuration, and environment checklist when implemented.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M11-T01 | Define branch/commit/review process with a sample focused change. | Reviewer can identify problem, changed behavior, scope, and validation. | Rehearse review and resolve feedback without unrelated edits. |
| [ ] M11-T02 | Automate existing meaningful checks in CI. | A deliberately failing calculation/security check blocks success; passing baseline succeeds. | Controlled failing/passing run and missing configuration behavior. |
| [ ] M11-T03 | Document environment separation, ignored secrets, and safe setup. | Fresh setup uses fictional data and no committed privileged credentials. | Clean setup rehearsal and secret/configuration review. |

**Relevant documents:** Instructions development/quality; PRD maintainability; Database credentials and data lifecycle. **Milestone acceptance:** Reproducible reviewed change and CI evidence exist; no secrets in artifacts.

## M12 — Test, secure, and deploy the application

**Video 19 readiness update:** The functional Vercel entry point now reuses the existing frontend/API with encrypted Supabase sessions, shared fenced request leases, persistent quotas, bounded AI reservations, fixed authenticated HTTPS n8n Cloud endpoints and awaited best-effort order notifications. The public demo-order tool stays disabled; optional integrations disable individually. Apply migration 15 and complete verification 16 plus protected-preview/provider checks before release. See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). No live migration or deployment has been performed; M12 acceptance remains pending live evidence.

**Status:** Not started. **Priority:** Release gate.

**Objective:** Consolidate prior checks, close risks, and release a secure fictional demonstration.

**Prerequisites/dependencies:** M11; all included feature gates pass. Optional integrations may be disabled if explicitly excluded from release scope, with the complete MVP preserved. Choose hosting, deployment access, reset/retention policy, and responsible reviewer before publishing.

**Implementation requirements:** Full regression, direct-request security testing, accessibility and performance evidence, HTTPS/session protection, environment separation, least privilege, redacted logs, backup/restore, and rollback. Any eventual publish action follows the authorization applicable at execution time.

**Expected deliverables:** Release checklist, test results, staging deployment, recovery instructions, and approved release evidence.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M12-T01 | Run PRD and extension regression on a declared device/browser/network matrix. | A01–A14 pass; 320/768/1280 widths and 200% text zoom work; performance targets are measured or explicitly unresolved. | Core journeys, 50-meal cart timing, 3-second menu target on documented mobile profile. |
| [ ] M12-T02 | Audit access, sessions, secrets, inputs, and integration endpoints. | No unresolved critical authorization/privacy issue; guest isolation and profile protection pass direct-request tests. | Forged totals, injection, replay, expired/revoked sessions, cross-guest data access, webhook authentication. |
| [ ] M12-T03 | Prepare staging, backup/reset, and rollback procedures. | Restore rehearsal preserves valid snapshots; deployment uses correct secrets/configuration; integrations use controlled sinks. | Restore fictional dataset, rollback rehearsal, unavailable dependency. |
| [ ] M12-T04 | Deploy reviewed release and run smoke checks. | Public build matches reviewed scope, clearly states simulation, and passes guest/admin smoke checks without exposing secrets. | Order submission, authorized status update, sign-out, denied guest lookup, optional AI/workflow fallback. |

**Relevant documents:** All six source documents; PRD section 6/A01–A14; Database verification plan; prior integration evaluations. **Milestone acceptance:** Release evidence and recovery instructions reviewed; any unperformed checks explicitly listed, not marked passed.

## M13 — Complete the final project

**Status:** Not started. **Priority:** Final course handover.

**Objective:** Demonstrate the result, explain the architecture, and leave clear maintenance guidance.

**Prerequisites/dependencies:** M12 release gate. No new feature scope is implied by finalization.

**Implementation requirements:** Demonstrate customer/admin journeys with fictional data, explain mock-to-database evolution, distinguish MVP from extensions, document remaining limitations, and preserve introductory learning references.

**Expected deliverables:** Final demonstration script, requirement traceability, setup/handover instructions, and completion review.

| Track / task | Small implementation task and deliverable | Acceptance criterion | Suggested tests |
| --- | --- | --- | --- |
| [ ] M13-T01 | Prepare and rehearse the end-to-end demonstration. | Covers guest order, confirmation, admin status/menu/sales, and included API/automation/AI lessons without real payments. | Rehearse success and one failure/recovery path using resettable fictional data. |
| [ ] M13-T02 | Reconcile delivered scope with requirements and evidence. | Every Must Have maps to a passing result; omitted Should Have/Future features are labeled. | Cross-check F01–F17 and A01–A14; inspect unresolved issues. |
| [ ] M13-T03 | Complete maintenance/handover and final review. | Another learner can start the app, run checks, understand permissions, and identify rollback/reset procedures. | Follow setup independently and verify reference links contain no secrets. |

**Relevant documents:** All six source documents, notification reference, and implementation test/release records. **Milestone acceptance:** Rehearsed demonstration, complete MVP evidence, and accepted limitations; do not claim unfinished extensions are complete.

## Optional backlog outside the initial MVP

All entries start **Not started**. Schedule individually after M05; they are not prerequisites for automation/AI lessons.

- [ ] OPT-01 — F12 order status/date filters and sales date range. Depends on M05; deliver filter controls and consistent query boundaries; verify empty results, timezone boundaries, and authorization. References: PRD F12, dashboard journeys/wireframes.
- [x] OPT-02 — F13 same-browser cart recovery. Explicitly authorized and implemented with M03-T01 using `quickbite_cart`. Store IDs/quantities only; restore validation, storage failures, and current catalogue rechecks are covered locally. Live-browser persistence verification remains pending. References: PRD F13, Database later scope.
- [ ] OPT-03 — F14 optional customer registration/sign-in/out. Depends on M04 and a reviewed role/account design; never assign admin automatically or require accounts for checkout. Test ordinary-account isolation and guest continuity. Account history needs its own later scope decision. References: Brief database phase, PRD F14, Database profiles assumptions.

## Inconsistencies, assumptions, and decisions to resolve

| Finding | Planning treatment and decision point |
| --- | --- |
| Course has 13 milestones; Brief has 8 broad phases. | This roadmap expands the phases into the requested sequence. APIs, agents, multi-step automation, and professional workflows are explicit course extensions, not retroactive MVP requirements. |
| API lesson is after persistence, which already needs API calls. | M04–M05 introduce only necessary data/auth calls; M06 teaches contracts and broader integration. Do not defer server validation until M06. |
| Brief introduces customer authentication in its database phase; PRD ranks it Should Have. | Follow the later PRD's guest MVP interpretation; OPT-03 keeps account work visible. Confirm scheduling if the course expects it during M04. Administrator Auth remains mandatory. |
| Landing wireframe links to Menu, Cart, and admin screens before those screens exist. | M01 uses labeled in-page “planned” destinations where needed; M02/M03/M05 replace them. No broken/fake successful actions and no extra page implementation in M01. |
| Database plan proposals were resolved during M04. | Use text meal IDs, both guest-session and confirmation hashes, fixed-window session-bound authorization, and protected attempt recovery. Profiles are reserved; administrator provisioning moves to M05. Runtime database/privacy checks remain pending. |
| Business rules clarified in implementation. | Fixed 0 FCFA delivery, quantities 1-99, Pending initial status, existing delivery validation, and bounded request/monetary limits are implemented. No taxes/discounts. Confirm live constraints and operational limits through M04 verification. |
| Image hosting, allowed references, categories, hosting, retention, and admin operator remain open. | Resolve only when needed: assets/categories in M02; data/session/provisioning in M04; deployment/restore details by M12. Never invent credentials. |
| Notification fixture uses `order_status: confirmed`; application starts at Pending. | Treat “accepted order” as an event, distinct from fulfillment status. Map it explicitly in M07; do not add an unsupported `confirmed` database status. |
| Notification fixture includes `customer_email`; checkout/schema have no email. | Use a controlled test sink or configured test recipient. Adding customer email/contact consent requires a separate requirements decision; do not silently collect it. |
| Reference condition contains `rightValue: =confirmed`. | This is a possible literal/expression mismatch requiring an n8n execution check in M07-T01, not a proven runtime defect. Preserve the original export in this planning task. |
| Reference computes price × quantity for a single meal and only generates text. | Reuse its trigger/condition/template concepts; integration uses saved multi-item snapshots/trusted totals and adds authenticated triggering/delivery separately. Export is inactive and contains no send node; do not claim notification delivery is already integrated. |
| Four-table MVP has no workflow outbox, delivery ledger, or agent history. | Decide minimal durable retry/deduplication storage in M09-T01; any new schema is a separately reviewed extension. |
| Brand red/white combinations may fail text contrast; final testing is a later phase. | Choose accessible combinations from M01 and test every milestone. M12 repeats integrated checks rather than postponing them. |

## Detailed implementation task — M01 landing page

**Task bundle:** M01-T01 through M01-T03, executed and reviewed separately. **Current status:** Implementation complete; browser acceptance checks pending. **Objective:** Build only the QuickBite homepage shown in Wireframes screen 1 using beginner-friendly HTML/CSS, preserving existing exercises and application behavior.

### Inputs, prerequisites, and file scope

- [x] Read Brief, Instructions, PRD sections 1/6/7, Journeys customer discovery, and Wireframes screen 1. Database plan is context only; no data work belongs here.
- [x] Inspect the current workspace and entry page before editing. Record the actual homepage HTML and stylesheet paths in the implementation summary; filenames are deliberately not assumed by this roadmap.
- [ ] Reuse an existing entry point where suitable. Limit edits to the homepage and its required local styles/assets. Do not alter `programming-basics/`, planning documents, automation exports, authentication, or unrelated pages to build this task.
- [x] Keep HTML/CSS/JavaScript as the stack; no package installation, framework, database, or API work. Do not add JavaScript unless a concrete homepage interaction requires it.

### Required structure and behavior

1. Provide a descriptive page title and viewport setup, semantic header/navigation/main/footer, one clear main heading, and a keyboard-accessible skip link.
2. Show the QuickBite name, exact tagline **Good food. Delivered fast.**, a short fictional-food-ordering introduction, and a prominent **Browse meals** action.
3. Include Home/logo, Food menu, and Cart navigation and a footer Administrator sign-in link. Use a truthful Cart (0) for this static milestone; real state arrives in M03.
4. Show “Demo only: no real payments or deliveries.” Do not invent testimonials, real restaurant partnerships, delivery guarantees, working authentication, or payment features.
5. If a target screen already exists and is suitable, use its real route. Otherwise use a labeled in-page destination explaining “Food menu planned for milestone 2,” “Shopping cart planned for milestone 3,” or “Administrator sign-in planned for milestone 5.” Keep staged notices separate from the primary introduction; no `href="#"` dead ends, broken URLs, or working-screen claims. Record replacements due in later milestones.
6. Use `#FF3535`, `#171717`, `#FFFFFF`, and `#FFF2F2` consistently. Use Poppins headings and Inter body with fallbacks; keep content readable if fonts fail. Choose text/background pairings that pass contrast checks.
7. Use a simple mobile-first layout. Let navigation wrap, keep the main action visible, and avoid unnecessary animation or imagery. If an existing image is used, provide useful alternative text; decorative imagery must not add redundant announcements.
8. Do not add input forms or collect personal data on the landing page. Do not render untrusted HTML, expose secrets, or add unrelated third-party tracking.

### Expected deliverables

- [x] One reviewable semantic homepage change (M01-T02), following the file/destination map from M01-T01.
- [x] Minimal responsive branded styling and focus behavior (M01-T03), with assets only when required.
- [x] Implementation summary listing changed files, working/staged navigation, checks and outcomes, and checks that could not be run. Screenshots may be attached to the review if tooling permits; no screenshot tooling dependency is required.

### Acceptance checklist and suggested verification

- [ ] Name, exact tagline, Browse meals, navigation, and demo notice match the source documents; inspect visible content and page title.
- [ ] All links reach a real screen or the correct clearly labeled in-page milestone notice; click every link and check browser Back behavior.
- [ ] Keyboard users can skip to main content and reach every action with visible focus and a logical order; verify Tab/Shift+Tab/Enter manually.
- [ ] At 320, 768, and 1280 CSS pixel widths and 200% text zoom, no content or controls are clipped and no unintended horizontal scrolling occurs; inspect in browser tools.
- [ ] Text contrast is checked for actual colour combinations; headings/body remain readable with custom fonts unavailable.
- [ ] Inspect semantic structure, link names, and any image alternatives; use available accessibility checks without claiming they prove full conformance.
- [ ] Browser console has no new errors and required local assets load; inspect console/network where available.
- [ ] Existing unrelated exercise pages remain untouched; review the final diff. Do not write implementation-mirroring tests for static copy when direct review suffices.
- [ ] Reviewer accepts the focused change and the summary honestly identifies unavailable browser/device checks. Do not mark M01 complete based solely on file creation.

Planning validation: This roadmap was reviewed for the requested 13-step sequence, unique IDs, dependencies, MVP boundaries, reference workflow facts, and per-milestone delivery/check criteria. No application functionality, n8n execution, database/security behavior, browser rendering, or deployment has been tested as part of this document.
