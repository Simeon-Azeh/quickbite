# QuickBite User Journeys

Planning document based on [PROJECT_BRIEF.md](../PROJECT_BRIEF.md), [AGENTS.md](../AGENTS.md), and [PRD.md](PRD.md). Screen names match [WIREFRAMES.md](WIREFRAMES.md). These journeys describe planned behavior, not implemented functionality.

## Scope and shared rules

- **MVP / Must Have:** PRD F01–F11, including guest ordering and secure administration. The complete MVP needs Supabase storage, authentication, and access policies; frontend prototypes alone do not provide secure administration.
- **Later / Should Have:** order/date filters, sales date ranges, cart recovery after refresh, and customer accounts (F12–F14).
- **Future:** n8n confirmations, AI support, order history, saved meals, promotions, delivery tracking, and richer reports (F15–F17).
- All customer details and prices are fictional. Payments are simulated; no card details or real payments are collected.
- Preserve QuickBite's tagline, **Good food. Delivered fast.**, Poppins headings, Inter body text, and FCFA currency. Use the established red, charcoal, white, and light pink palette with accessible contrast.
- The PRD's zero delivery fee, status transitions, and validation limits remain proposals. These journeys use them consistently without making new business decisions.

## Customer journey: discover to confirmation

Entry points: a direct homepage visit, a shared QuickBite homepage link, or a direct/shared food menu link. A returning visitor can open Cart from customer navigation. Discovery channels are illustrative; marketing integrations are not MVP requirements.

```text
Homepage --> Food menu --> Shopping cart --> Checkout --> Order confirmation
                ^               |               |
                +-- Keep browsing               |
                                +<-- Edit cart --+
```

| Step / screen | Main actions and navigation | Expected outcome |
| --- | --- | --- |
| 1. Discover / Homepage | Read the tagline and fictional-demo notice; choose Browse meals. Header links also open Food menu or Shopping cart. | Customer understands the service and reaches the menu without creating an account. |
| 2. Explore / Food menu | Review available meal images, names, descriptions, categories, and FCFA prices. Search by name, choose a category, combine them, or clear both. | Matching available meals appear; the customer can compare meals and prices. |
| 3. Choose / Food menu | Choose Add to cart on an available meal. Repeat to increase its quantity. Open Cart using its quantity indicator. | One cart line per meal; feedback announces the addition and the cart count updates. |
| 4. Review / Shopping cart | Review unit prices, quantities, line totals, subtotal, delivery fee, and final total. Edit positive whole quantities or choose Remove. Use Keep browsing or Proceed to checkout. | Totals update. Two Classic Burgers at 2500 FCFA each show subtotal 5000 FCFA and final total 5000 FCFA with the proposed 0 FCFA fee. |
| 5. Enter details / Checkout | Continue as guest. Enter fictional recipient name, phone, address, and optional instructions. Review the item summary and final total. Use Edit cart if changes are needed. | Clear labels explain required fields and that no real delivery or payment occurs. No account or financial information is requested. |
| 6. Submit / Checkout | Choose a clearly labeled simulated outcome, then Place simulated order. Success is the normal path; a failure option demonstrates recovery. | Inputs, prices, availability, and totals are checked at the trusted boundary. Show Submitting while work is pending and prevent repeat submission. |
| 7. Finish / Order confirmation | Review the saved order reference, items, quantities, unit prices, cost breakdown, fictional delivery information, Pending status, and Simulated payment successful label. Choose Back to menu or Home. | Exactly one order is saved before success is displayed. The customer knows the simulated order was accepted. Confirmation access is restricted to the authorized guest context. |

The simulated-outcome selector is a proposed demonstration control for PRD F06, not a real payment-method selector. Returning to checkout within the current flow should preserve entered details where practical; this does not promise storage across refreshes. Never store delivery details in browser storage.

### Customer exceptions and recovery

| Scenario | Response and next action | Expected outcome |
| --- | --- | --- |
| Menu is loading or cannot load | Show a loading message; on failure show a clear error and Retry. | No misleading empty menu while a request is pending or failed. |
| No available meals | Explain that no meals are available; provide Retry and Home. | Customer cannot order unavailable meals. |
| Search/filter has no matches | Show No meals match your search and Clear search and filters. | Customer can return to the available menu without leaving the page. |
| Empty cart, including after removing the last item | Show Your cart is empty and Browse meals. Checkout is unavailable; a direct Checkout visit returns to Cart with an explanation. | No empty order can be submitted. |
| Invalid cart quantity | Reject blank, zero, negative, fractional, or nonnumeric values; show an inline positive-whole-number error. Do not accept invalid totals or proceed until corrected. | Customer corrects the input or explicitly removes the item. |
| Invalid delivery details | Show a summary and field-level errors; focus the first invalid field and preserve valid entries. | No order is created. Customer corrects the fields and resubmits. |
| Meal becomes unavailable | Identify the item and block checkout; link to Edit cart to remove it or choose another meal. | No unavailable meal is ordered. |
| Price changes | Show the new cost breakdown and require another explicit review/submission. | No order is accepted at an unseen total. |
| Simulated payment fails | Show Simulation failed; keep the cart and allow another attempt or Edit cart. | No confirmed order is created. No real money moves. |
| Save fails or response is interrupted | Show a retryable message without claiming confirmation. Resolve the original attempt when retrying rather than creating another order. | Customer retains the cart; repeated clicks/retries cannot duplicate an accepted order. |
| Confirmation is accessed by an unrelated guest | Show an access/unavailable message without exposing delivery data; offer Home or Food menu. | Guessing an order reference reveals no private order details. |

Proposed delivery validation follows PRD section 9: trimmed name 2–80 characters; phone 7–15 digits, allowing an optional leading `+` and common separators; address 10–250 characters; optional instructions up to 300 characters. Confirm these limits before implementation.

## Administrator journey

Entry points: an Administrator sign-in link in the site footer or a bookmarked administrator login/dashboard address. A protected dashboard visit requires both an authenticated session and an administrator role. No public administrator registration is provided.

```text
Administrator login --> Dashboard: Orders <--> Menu management
                              |
                              +-----------> Sales
                              |
                              +-- Sign out --> Administrator login
```

Orders, Menu management, and Sales are sections of the same dashboard, with order details and a meal editor inside it. They do not require extra top-level pages.

| Step / screen | Main actions and navigation | Expected outcome |
| --- | --- | --- |
| 1. Secure sign-in / Administrator login | Enter a provisioned administrator email and password; choose Sign in. | Supabase authenticates the session and verifies the administrator role before opening the dashboard. Passwords are masked and never logged. |
| 2. Arrive / Dashboard, Orders | See incoming saved orders, references, statuses, and final totals. Choose Refresh orders or open an order. | Only authorized staff see orders. MVP does not promise real-time push updates. |
| 3. Inspect / Order details | Review items, quantities, totals, fictional recipient/address/instructions, and current status. Return to Orders. | Staff can understand and process the order without changing its original item/price snapshot. |
| 4. Update / Order details | Choose a permitted next status and Save status. | Show success only after persistence; the order list reflects the saved status. |
| 5. Maintain / Menu management | Add a meal or open an existing one. Edit name, description, image reference, category, price, and availability; Save. | Valid changes persist and affect the customer menu. Unavailable meals cannot be ordered. |
| 6. Remove / Menu management | Prefer marking a meal unavailable. If deletion is needed, choose Delete, review a confirmation, then Confirm delete or Cancel. | Cancel makes no change; confirmed deletion preserves historical order snapshots. |
| 7. Review / Sales | Open the basic simulated sales summary. | See non-cancelled successful order count and total final order value, including Pending orders, clearly labeled as simulated sales rather than real receipts. |
| 8. Leave / Dashboard | Choose Sign out from any section. | Session ends, login screen appears, and protected data/actions are no longer accessible, including direct data requests. |

Proposed status path: **Pending → Preparing → Out for delivery → Delivered**. Pending or Preparing may change to Cancelled. Delivered and Cancelled are final; no arbitrary status reversal is offered.

### Administrator exceptions and recovery

| Scenario | Response and next action | Expected outcome |
| --- | --- | --- |
| Invalid credentials | Show a generic sign-in error without revealing whether an account exists; allow retry. | Dashboard stays protected. |
| Authenticated non-admin | Deny dashboard/data access; offer sign-out or return to the public site. | Customer accounts cannot acquire administrator powers. |
| Session expires | Stop protected access and require sign-in again before continuing. | Unsaved edits are not reported as saved; protected operations remain blocked. |
| No orders or sales yet | Show No orders yet; sales show 0 orders and 0 FCFA. | Empty data is distinct from a loading or connection error. |
| Invalid meal data | Show inline errors for missing required fields or a price that is not a positive whole FCFA amount. | No invalid record is stored; valid entries remain available for correction. |
| Invalid or stale status update | Reject the update, explain that the order must be refreshed, and reload its current state. | Only allowed transitions from the saved current status succeed. |
| Database load/save failure | Show Retry; keep unsaved work where safe and show the last saved state clearly. | No false success or accidental overwriting is implied. |

Sales example: two non-cancelled orders of 5000 and 4000 FCFA show 2 orders / 9000 FCFA. Cancelling the second produces 1 order / 5000 FCFA.

## Mobile and accessible journey behavior

- Keep Browse meals, Cart, and page headings easy to find. Stack customer forms and summaries on narrow screens without hiding the final total before submission.
- Display dashboard orders as readable cards on mobile; open details below the selected card or in the main content area. Keep Orders, Menu, Sales, and Sign out reachable.
- Support keyboard navigation, visible focus, text labels, readable contrast, meaningful image alternatives, and announced cart/error/status messages. Do not rely on colour alone.
- Plan checks at 320, 768, and 1280 CSS pixels and 200% text zoom, following PRD section 6.

## Later journeys and open decisions

| Priority | Later journey change |
| --- | --- |
| Should Have | Customer may create an account or sign in, while guest checkout remains available; same-browser cart recovery after refresh is added without storing delivery details. |
| Should Have | Administrator may filter orders by date/status and select a sales date range. MVP shows the unfiltered order list and all-time basic summary. |
| Future | Controlled n8n confirmations, AI support, account history, saved meals, promotions, delivery tracking, and richer reporting receive separate flows when scoped. |

Navigation placement, dashboard sections, manual refresh, and the simulation selector are proposed interface choices supporting the PRD. No conflict with the source documents was identified. Image hosting, administrator provisioning, retention, and deployment remain unresolved as listed in the PRD. No real delivery tracking or confirmation email is promised in MVP.

Review status: Journeys were checked against PRD F01–F17 and A01–A14. This is a document review; no application, browser, security, or usability test was performed.
