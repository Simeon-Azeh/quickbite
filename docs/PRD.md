# QuickBite Product Requirements Document

Status: Proposed development blueprint; no application implementation authorized by this document.

Sources: `PROJECT_BRIEF.md`, `AGENTS.md`, and the current product requirements. Proposed decisions below require validation during planning.

## 1. Product overview and business objectives

QuickBite is a fictional food ordering and delivery platform for a beginner-friendly AI coding and automation course. Its tagline is **Good food. Delivered fast.** Customers choose meals and place simulated delivery orders; administrators maintain the menu and handle orders.

Objectives:

- Let a guest complete a clear journey from menu browsing to order confirmation.
- Give administrators one place to maintain meals and manage order progress.
- Demonstrate reliable calculations, validation, database storage, authentication, automation, and AI in stages.
- Keep the project simple enough for learners to understand and extend.

Success for the MVP means all Must Have acceptance criteria pass, including a complete guest order and an authorized administrator status update. There are no real revenue or delivery targets for this fictional service.

## 2. Problem QuickBite solves

Customers need an easy way to find available food, understand the full cost, and submit delivery details. Staff need consistent meal information and a clear record of incoming orders. QuickBite replaces a disconnected menu and manual order tracking with one guided demonstration workflow.

## 3. Target users

| User | Main need |
| --- | --- |
| Customer, especially on a mobile phone | Find a meal, review costs, and place a simulated order with minimal steps. |
| Administrator acting as restaurant staff | Maintain meals, review orders, and update delivery progress. |
| Course learner | Understand and build each feature using readable code and fictional data. |

## 4. Customer and administrator roles

| Role | Allowed actions | Access limits |
| --- | --- | --- |
| Guest customer | Browse, search, filter, manage a cart, submit fictional delivery details, and view their order confirmation. | Cannot manage meals, view other customers' orders, or change order statuses. |
| Administrator | Sign in and out, manage meals, view orders, update statuses, and view basic sales information. | Requires authenticated, server-verified administrator authorization. Customer registration must never grant administrator rights. |
| Registered customer (later) | Register, sign in, and sign out using Supabase; additional account benefits remain future scope. | Access only their own account and any later account-linked orders. |

## 5. Functional requirements and priorities

**Must Have** is required for the complete MVP. **Should Have** follows the core flow. **Future** is outside the initial MVP. A frontend-only prototype is a teaching milestone; it is not the complete secure MVP.

| ID | Requirement | Priority |
| --- | --- | --- |
| F01 | Show available meals with image, name, description, category, and price in FCFA. | Must Have |
| F02 | Search by meal name and filter by category; support using both together, clearing them, and showing a no-results message. | Must Have |
| F03 | Add available meals to a cart; change quantities and remove items. Re-adding a meal increases its existing quantity. | Must Have |
| F04 | Show each line total, subtotal, delivery fee, and final total; update them whenever the cart changes. | Must Have |
| F05 | Offer guest checkout with fictional recipient name, phone number, delivery address, and optional delivery instructions. Label the form as a demonstration and request fictional details only. | Must Have |
| F06 | Validate checkout, simulate payment success or failure without financial inputs, and save a successful order once. Keep the cart available after a failure. | Must Have |
| F07 | Show confirmation with an order reference, ordered items, quantities, cost breakdown, fictional delivery details, order status, and a clear simulated-payment label. | Must Have |
| F08 | Provide secure administrator sign-in and sign-out with Supabase authentication and role-based database access. | Must Have |
| F09 | Let administrators view an order list and order details and update permitted order statuses. Persist changes in Supabase. | Must Have |
| F10 | Let administrators add, edit, and delete meals; manage prices, categories, descriptions, images, and availability. Preserve historical order details. | Must Have |
| F11 | Show basic sales information: confirmed simulated order count and total final order value, excluding cancelled orders. Clearly label these as simulated sales. | Must Have |
| F12 | Filter administrator orders by status and date; provide a date range for the sales summary. | Should Have |
| F13 | Retain a guest cart across a page refresh on the same browser, without storing delivery details in browser storage. | Should Have |
| F14 | Add customer registration, sign-in, and sign-out with Supabase in the database phase; checkout remains available to guests. | Should Have |
| F15 | Send automated confirmations through n8n using controlled fictional test data and test recipients only. | Future |
| F16 | Add an AI customer support assistant. | Future |
| F17 | Consider account order history, saved meals, promotions, delivery tracking, and richer reporting after the core flow is stable. | Future |

## 6. Non-functional requirements

| Area | Requirement and verification target |
| --- | --- |
| Accessibility | Target WCAG 2.2 AA for core flows. Verify keyboard-only operation, visible focus, labels, meaningful image alternatives, announced errors/results, and readable contrast. Do not use colour alone to communicate status. |
| Mobile responsiveness | At widths of 320, 768, and 1280 CSS pixels, core screens have no unintended horizontal scrolling, clipped controls, or inaccessible actions. Allow text zoom to 200%. |
| Performance | Proposed target: menu usable within 3 seconds on a documented mobile network test profile; cart updates within 200 ms for 50 distinct meals. Record device, network, and dataset with results. |
| Security | Verify authentication and administrator role on protected operations and through Supabase access policies. Keep privileged credentials on the server; never place passwords, service-role keys, or private data in source code or logs. |
| Validation | Validate in the browser for clear feedback and at the trusted data boundary for stored changes. Render user-entered text safely. Reject invalid prices, quantities, required delivery fields, and status changes. |
| Reliability | Show loading, empty, success, and failure states. Never show a successful confirmation until the order is saved. Prevent duplicate orders when submission is repeated. |
| Maintainability | Use simple, readable HTML, CSS, and JavaScript; avoid unnecessary dependencies. Build one feature at a time and review and test each change. |
| Privacy and safety | Use fictional customer records and simulated payments only. Collect no card numbers, CVVs, payment passwords, or real payment credentials. Limit access to order delivery details. |

### Brand requirements

- Primary: `#FF3535`; secondary: `#171717`; background: `#FFFFFF`; light accent: `#FFF2F2`; supporting neutral: light grey.
- Headings: Poppins. Body: Inter, with readable fallback fonts.
- Currency: FCFA (XAF), displayed consistently with fictional prices.
- Style: clean, modern, friendly, responsive, and accessible.
- Preserve the palette while choosing text and background combinations that meet contrast targets; do not assume every brand colour pairing is accessible.

## 7. Minimum viable product

The MVP includes F01–F11: a guest menu-to-confirmation journey, accurate totals, fictional delivery information, simulated payment, persisted orders, secure administrator access, meal management, order management, and basic simulated sales information.

Suggested implementation sequence follows the brief:

1. Planning: approve the requirements and unresolved assumptions.
2. Frontend: build the responsive menu in HTML, CSS, and JavaScript.
3. Interactivity: add search, filtering, cart, and a clearly labeled simulated checkout prototype.
4. Database: introduce Supabase storage, access policies, administrator authentication prerequisites, and customer authentication when scheduled.
5. Administration: deliver protected meal, order, and sales screens; finish the complete MVP.
6. Automation and AI: introduce n8n and the support assistant in their planned phases.
7. Final testing and deployment: verify the complete journey; also test throughout development.

## 8. Additional and future features

Should Have features F12–F14 improve administration and convenience without blocking guest checkout. Future features F15–F17 follow the established automation and AI phases. Real payments, real delivery operations, driver accounts, and multi-restaurant operations are outside this blueprint.

## 9. Business rules

1. Only available meals can be ordered. An unavailable meal cannot be added; if an existing cart item becomes unavailable, block checkout and explain what must change.
2. Quantity must be a positive whole number. Use an explicit remove action to delete an item. Meal prices must be positive whole FCFA amounts; fees must be non-negative whole FCFA amounts.
3. Line total = unit price × quantity. Subtotal = sum of line totals. Final total = subtotal + displayed delivery fee. Proposed MVP fee is 0 FCFA; no taxes, discounts, or hidden charges are assumed.
4. The trusted order-creation operation must check current prices and availability and calculate totals. If prices change, show the revised total and require customer review before submission.
5. Do not accept an empty cart. Proposed delivery validation: trimmed name 2–80 characters, phone 7–15 digits with optional leading `+` and common spacing/separators, address 10–250 characters, and optional instructions up to 300 characters. These limits need confirmation for the eventual locale.
6. Simulated payment has a success path and a failure path. Success saves one order; failure does not create a confirmed order. Repeated submission of the same checkout attempt must not create duplicates.
7. New successful orders start as **Pending**. Proposed transitions: Pending → Preparing → Out for delivery → Delivered; Pending or Preparing → Cancelled. Delivered and Cancelled are final. Only administrators change status.
8. Store ordered meal names, unit prices, quantities, and totals as an order snapshot. Later meal edits or deletion must not rewrite historical orders. Prefer marking meals unavailable to routine deletion; confirm deletion before applying it.
9. Administrators are provisioned through a controlled setup process. Guest users and ordinary customer accounts have no administrator permissions.
10. Guest confirmation access must be limited to that checkout session or an unguessable reference with appropriate access checks; sequential order IDs alone must not expose order details.
11. Sales figures count persisted successful simulated orders that are not Cancelled, including Pending orders. They represent order value, not real money received. Changing an order to Cancelled removes it from the summary.

## 10. Measurable acceptance criteria

| ID | Scenario | Pass condition |
| --- | --- | --- |
| A01 | Browse the seeded menu | Every available meal shows the F01 fields and FCFA price; unavailable meals cannot be ordered. |
| A02 | Search and filter | Case-insensitive search for “burger” finds Classic Burger when its category matches; incompatible filters show a no-results message; clearing controls restores available meals. |
| A03 | Calculate cart totals | Two Classic Burgers at 2500 FCFA produce a 5000 FCFA subtotal and, with the proposed zero delivery fee, a 5000 FCFA final total. |
| A04 | Edit the cart | Adding the same burger again updates its quantity; changing quantity recalculates all totals; removing the last item shows an empty cart and blocks checkout. |
| A05 | Reject invalid input | Empty, zero, negative, fractional, and nonnumeric quantities are rejected. Missing or malformed required delivery fields show specific errors and create no order. |
| A06 | Place a guest order | Using fictional valid details and simulated success creates exactly one persisted Pending order and shows every F07 confirmation field without requiring registration. |
| A07 | Handle failure and retries | Simulated payment failure or save failure shows a retryable error and retains the cart. Double-clicking or retrying the same successful submission creates no duplicate order. |
| A08 | Handle stale cart data | If price or availability changes before checkout, the trusted operation detects it; the customer sees updated costs or an unavailable-item message before any order is accepted. |
| A09 | Protect administration | Signed-out users and non-admin accounts cannot read administrator order lists or change meals/statuses through either the interface or direct data requests. Sign-out removes protected access. |
| A10 | Manage meals | An authorized administrator can add, edit, change availability, and confirm deletion of a fictional meal; valid changes survive reload. Invalid prices are rejected and existing order snapshots remain intact. |
| A11 | Manage orders and sales | An administrator can open a saved order and persist allowed status changes; invalid transitions are rejected. Two non-cancelled test orders totaling 5000 and 4000 FCFA show count 2 and value 9000 FCFA; cancelling the latter shows count 1 and value 5000 FCFA. |
| A12 | Verify usability and quality | Core customer and administrator journeys pass the keyboard, contrast, zoom, viewport, and performance checks defined in section 6. |
| A13 | Protect guest confirmations | A second unrelated guest session cannot retrieve the first session's delivery details by guessing an order identifier. |
| A14 | Verify simulation safety | Checkout contains no card-entry fields or real-payment integration; customer records and test recipients are fictional and all confirmations/sales are labeled simulated. |

## 11. Technical constraints, assumptions, conflicts, and risks

### Technical constraints and architecture

- Begin with HTML, CSS, and JavaScript. Separate menu, cart, checkout, and administrator concerns without introducing an unnecessary framework.
- Use Supabase for persisted meals and orders and for authentication when introduced. Proposed data entities are meals, orders, order items, and administrator role assignments; customer accounts are optional for guest orders.
- Keep calculations and authorization authoritative at a trusted backend or database boundary. A Supabase server function or controlled database operation can validate and save an order and its items together. Browser-only checks are insufficient for the complete MVP.
- Public menu reads may expose available meal data only. Restrict administrator writes and order reads with database access policies. Provide a narrow guest order-creation and confirmation path rather than unrestricted access to orders.
- Use n8n only in the automation phase; introduce the AI assistant in its planned phase. No packages or integrations are selected or installed by this PRD.

### Assumptions and alignment with existing documents

| Topic | Proposed interpretation or unresolved decision |
| --- | --- |
| Guest checkout | The brief includes later customer authentication but does not require an account to order. Guest checkout is proposed for MVP; registration remains planned. No direct conflict. |
| MVP boundary | The brief stages database and administration after frontend interactivity. This PRD treats phases 2–3 as a prototype and completion through phase 5 as the full MVP; it does not move secure administration into a browser-only prototype. |
| Basic sales | Explicitly requested here and added as Must Have; the brief does not previously define it. Counting rules are proposed in section 9. |
| Fees and service scope | A single fictional menu and delivery service, zero delivery fee, no taxes or discounts, and no delivery-zone enforcement are proposed defaults. Confirm before implementation; no actual delivery promise is made. |
| Statuses and input limits | The brief does not specify these. Section 9 proposes concrete rules for review. |
| Meal deletion | The brief requires deletion. Support it while preserving historical snapshots; hiding an unavailable meal is the preferred routine action. |
| Customer management | The brief describes administrators as responsible for customers but gives no customer-management acceptance criteria. Separate customer management screens are outside MVP pending clarification. |
| Additional decisions | Confirm image hosting, supported browsers, test devices/network, demo data reset/retention, administrator provisioning ownership, and deployment environment before the relevant phase. |

No direct contradiction with the existing documents was found. The items above are proposed clarifications and scope choices, not changes to those source files.

### Main risks and responses

| Risk | Planned response |
| --- | --- |
| Browser-only login gives a false sense of security | Gate the complete administrator release on Supabase authentication and tested access policies. |
| Tampered prices, stale availability, or duplicate orders | Recheck data at order creation, save the order atomically, and identify repeated submissions. |
| Real personal information entered into a demo | Request fictional details clearly, seed fictional records, restrict order access, and define reset/retention before shared deployment. |
| Scope becomes too large for beginners | Deliver one feature at a time; finish Must Have criteria before optional automation or AI work. |
| Brand colours reduce readability | Test actual text/background combinations and use accessible combinations within the established palette. |
| External services are unavailable | Show clear failure states; do not claim an order is confirmed until persistence succeeds. |

Validation status: This document defines future acceptance checks. No application behavior, browser compatibility, security policy, or performance target has been tested as part of creating it.
