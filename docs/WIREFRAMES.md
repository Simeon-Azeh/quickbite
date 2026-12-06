# QuickBite Page Inventory and Wireframes

Low-fidelity planning only. Based on [PROJECT_BRIEF.md](../PROJECT_BRIEF.md), [AGENTS.md](../AGENTS.md), [PRD.md](PRD.md), and [USER_JOURNEYS.md](USER_JOURNEYS.md). Boxes show content and navigation, not final styling or implemented pages. `[Label]` denotes a button or link; underscores denote an input.

## Scope, branding, and shared layout

- **MVP / Must Have:** PRD F01–F11. All seven screens below belong to the planned complete MVP, which includes Supabase storage and secure administrator access. Frontend prototypes are earlier teaching milestones.
- **Later / Should Have:** account screens, cart persistence across refreshes, order filters, and sales date ranges. They are not shown as active MVP controls.
- **Future:** n8n messages, AI chat, account history, saved meals, promotions, delivery tracking, and richer reporting. Real payments and card-entry screens are excluded.
- Brand: QuickBite; **Good food. Delivered fast.** Primary `#FF3535`, secondary `#171717`, background `#FFFFFF`, accent `#FFF2F2`, supporting light grey. Poppins headings and Inter body text. Choose accessible text/background combinations.
- Prices and totals use FCFA (XAF). Examples and customer details are fictional. Show a clear demo notice, especially on checkout and confirmation.
- Customer header: logo/Home, Food menu, Cart with total item quantity. Footer: Administrator sign-in and fictional-demo notice. Administrator navigation is separate.
- Proposed navigation labels describe screens, not committed file names or URLs. Dashboard Orders, Menu, and Sales are internal sections.

## Page inventory

| Screen | Purpose | Primary action | Main destinations | PRD |
| --- | --- | --- | --- | --- |
| Homepage | Introduce QuickBite and the demo | Browse meals | Food menu, Cart, Administrator login | Supports F01 |
| Food menu | Find and select available meals | Add to cart | Cart, Home | F01–F03 |
| Shopping cart | Edit items and review costs | Proceed to checkout | Checkout, Food menu, Home | F03–F04 |
| Checkout | Enter fictional delivery details and simulate an order | Place simulated order | Confirmation on success, Cart, Food menu | F05–F06 |
| Order confirmation | Display the accepted saved order | Back to menu | Food menu, Home | F07 |
| Administrator login | Authenticate provisioned staff | Sign in | Dashboard on authorized success, Home | F08 |
| Administrator dashboard | Handle orders, meals, and sales | Open order / Save changes | Internal Orders, Menu, Sales; Sign out to login | F09–F11 |

## 1. Homepage

**Purpose:** Explain QuickBite and provide a direct route to ordering.

```text
+------------------------------------------------------+
| QuickBite / Home           Food menu       Cart (0)    |
+------------------------------------------------------+
| Good food. Delivered fast.                            |
| Browse fictional meals and try a simulated order.     |
|                                                      |
| [Browse meals]                                       |
|                                                      |
| Demo only: no real payments or deliveries.            |
+------------------------------------------------------+
| Administrator sign-in                                |
+------------------------------------------------------+
```

**Components/actions:** Brand header, tagline, short explanation, demo notice, primary Browse meals action. No registration gate or unsupported delivery-time promise.

**Navigation:** Browse meals → Food menu; Cart → Shopping cart; footer → Administrator login. Logo returns Home.

**Mobile:** Stack hero content; allow the header links to wrap without hiding Cart. Keep Browse meals visible near the introduction.

## 2. Food menu

**Purpose:** Let guests browse, search, filter, and add available meals.

```text
+------------------------------------------------------+
| QuickBite / Home           Food menu       Cart (2)    |
+------------------------------------------------------+
| Food menu                                            |
| Search meals: [________________]                      |
| Category: [All categories v]  [Clear search/filters]   |
|                                                      |
| +-----------------------+ +------------------------+ |
| | [Meal image]          | | [Meal image]           | |
| | Classic Burger       | | Margherita Pizza       | |
| | Short description    | | Short description      | |
| | Category: Burgers    | | Category: Pizza        | |
| | 2500 FCFA            | | 4000 FCFA              | |
| | [Add to cart]        | | [Add to cart]          | |
| +-----------------------+ +------------------------+ |
| Feedback: Classic Burger added to cart.              |
| [View cart]                                          |
+------------------------------------------------------+
```

**Components/actions:** Labeled search, category filter, reset control, available meal cards with all PRD fields, cart indicator, addition feedback. Add increments the existing meal quantity. Search and category work together.

**Navigation:** View cart/header Cart → Shopping cart; logo → Home. No separate meal-detail page is required for MVP.

**States:** Show Loading meals while pending; load failure with Retry; no available meals with Retry/Home; no search matches with Clear search and filters. Unavailable meals have no enabled purchase action and need not appear in the available menu.

**Mobile:** Single-column cards, full-width search/filter controls, image alternatives, and a reachable Cart link. Announce cart changes without moving focus unexpectedly.

## 3. Shopping cart

**Purpose:** Review and modify the order before guest checkout.

```text
+------------------------------------------------------+
| QuickBite / Home           Food menu       Cart (2)    |
+------------------------------------------------------+
| Your cart                                            |
| Meal            Unit price   Quantity   Line total    |
| Classic Burger  2500 FCFA    [2____]    5000 FCFA      |
| [Remove Classic Burger]                              |
|                                                      |
| Subtotal                                  5000 FCFA  |
| Delivery fee                                 0 FCFA  |
| Final total                               5000 FCFA  |
|                                                      |
| [Keep browsing]              [Proceed to checkout]    |
+------------------------------------------------------+
```

**Components/actions:** Item names, unit prices, editable quantities, line totals, explicit Remove controls, and cost breakdown. Reject invalid quantity values with an inline message; do not silently treat zero as removal. Block checkout until inputs are valid.

**Navigation:** Keep browsing → Food menu; Proceed → Checkout; logo → Home.

**Empty state:** Replace items and checkout action with `Your cart is empty. [Browse meals]`. No empty order may proceed. Direct visits to Checkout with no items return here with an explanation.

**Mobile:** Each item becomes a stacked card with a clearly labeled quantity and Remove action; totals and checkout follow the list. Recalculate after valid edits. Do not hide any fees in a collapsed area.

The 0 FCFA delivery fee is the PRD's proposed default, not a new approved pricing decision.

## 4. Checkout

**Purpose:** Gather fictional delivery details, show the final cost, and submit one simulated order as a guest.

```text
+------------------------------------------------------+
| QuickBite / Home           Food menu       Cart (2)    |
+------------------------------------------------------+
| Guest checkout - demo only                            |
| Use fictional details. No real payment or delivery.   |
|                                                      |
| Delivery details          | Order summary             |
| Recipient name *          | Classic Burger x 2        |
| [____________________]    | Unit price: 2500 FCFA     |
| Phone number *            | Line total: 5000 FCFA     |
| [____________________]    |                           |
| Delivery address *        | Subtotal:   5000 FCFA     |
| [____________________]    | Delivery:      0 FCFA     |
| Instructions (optional)   | Final total:5000 FCFA     |
| [____________________]    | [Edit cart]               |
|                                                      |
| Demo outcome: (o) Success  ( ) Failure                |
| [Place simulated order]                              |
+------------------------------------------------------+
```

**Components/actions:** Visible required labels, delivery fields, optional instructions, order breakdown, Edit cart, a clearly labeled demonstration outcome control, and submission action. There are no card fields, payment credentials, or account requirement. The outcome control is a proposed simple way to exercise PRD F06's success/failure paths.

**Validation:** Apply the proposed PRD limits: name 2–80 trimmed characters, phone 7–15 digits allowing a leading `+` and common separators, address 10–250 characters, instructions up to 300 characters. Show an error summary and inline field errors, focus the first invalid input, and retain valid entries. Validate again at the trusted boundary.

**Navigation:** Edit cart → Shopping cart; successful saved submission → Order confirmation. Failure remains on Checkout with a retry action and the cart intact.

**Other states:** Submitting blocks duplicate clicks; retry resolves the same attempt. Unavailable items block submission with Edit cart. A changed price shows updated totals for explicit review before resubmission. Save failure never displays success. Do not store delivery details in browser storage.

**Mobile:** Stack delivery fields, summary, demonstration outcome, and submit action in that order. Keep the final total directly visible before submission; show errors next to their inputs.

## 5. Order confirmation

**Purpose:** Confirm that a successful simulated order has actually been saved.

```text
+------------------------------------------------------+
| QuickBite / Home                         Food menu    |
+------------------------------------------------------+
| Your simulated order is confirmed                    |
| Order reference: QB-DEMO-EXAMPLE                      |
| Status: Pending                                      |
| Payment: Simulated success - no money charged         |
|                                                      |
| Classic Burger x 2                                    |
| Unit price: 2500 FCFA     Line total: 5000 FCFA        |
| Subtotal: 5000 FCFA   Delivery: 0 FCFA                 |
| Final total: 5000 FCFA                                |
|                                                      |
| Fictional recipient: Demo Customer                    |
| Fictional phone: 000000000                            |
| Fictional address: 123 Example Street, Demo City      |
| Instructions: Demo only                              |
|                                                      |
| [Back to menu]                           [Home]       |
+------------------------------------------------------+
```

**Components/actions:** Order reference, item/price snapshot, quantities, cost breakdown, fictional delivery details, initial Pending status, and simulated-payment label. Example reference is display content, not a proposed predictable access token.

**Navigation:** Back to menu → Food menu; Home → Homepage. No MVP tracking, email delivery promise, or account-history link.

**Access/error state:** Restrict guest confirmation to the authorized session or an appropriately protected unguessable reference. An unrelated visitor sees an unavailable/access message and Home/Menu links without order data.

**Mobile:** Stack reference, status, items, totals, and delivery information. Allow long addresses/references to wrap. Announce the successful confirmation.

## 6. Administrator login

**Purpose:** Admit provisioned administrators securely.

```text
+------------------------------------------------------+
| QuickBite                              [Back home]   |
+------------------------------------------------------+
| Administrator sign-in                                |
| Email                                                |
| [________________________________]                  |
| Password                                             |
| [********************************]                  |
| [Sign in]                                            |
| Error area: Unable to sign in. Check your details.    |
+------------------------------------------------------+
```

**Components/actions:** Email/password labels, masked password input, Sign in, pending state, and generic error feedback. No public administrator sign-up. No example credentials are embedded in this document.

**Navigation:** Authorized sign-in → Dashboard/Orders; Back home → Homepage. A bookmarked protected page checks authentication and administrator role before showing content. Non-admin users receive access denied with sign-out/home options.

**Security/layout:** Supabase authentication plus trusted role checks and access policies are required. Interface hiding alone is insufficient. On mobile, use a narrow single-column form with visible labels and keyboard-accessible controls.

## 7. Administrator dashboard

**Purpose:** View incoming orders, update statuses, manage meals, and review basic simulated sales. Orders, Menu, and Sales share one protected dashboard shell.

```text
+------------------------------------------------------+
| QuickBite - Administrator                  [Sign out] |
+------------+-----------------------------------------+
| [Orders]   | Incoming orders            [Refresh]     |
| [Menu]     | Reference    Status       Total          |
| [Sales]    | QB-DEMO-A    Pending      5000 FCFA       |
|            | [View order]                            |
|            |                                         |
|            | Order details: QB-DEMO-A                 |
|            | Items, quantities, prices, totals        |
|            | Fictional recipient, phone, address      |
|            | Instructions                            |
|            | Current status: Pending                 |
|            | Next status: [Preparing v]               |
|            | [Save status]  [Back to orders]          |
+------------+-----------------------------------------+
```

**Orders components/actions:** Order list, manual refresh, detail view, allowed next-status control, Save status, saved/error feedback. The status selector offers only valid transitions from the current saved state: Pending → Preparing → Out for delivery → Delivered; Pending/Preparing → Cancelled. Final states have no further status action. Save only reports success after persistence; stale updates require refresh.

### Dashboard: Menu section

```text
+------------------------------------------------------+
| Menu management                           [Add meal] |
| Classic Burger | 2500 FCFA | Available | [Edit]       |
| [Mark unavailable] [Delete]                          |
|                                                      |
| Meal editor                                          |
| Name *        [________________________________]     |
| Description * [________________________________]     |
| Category *    [________________________________]     |
| Image *       [Image reference__________________]     |
| Price (FCFA)* [2500_____________________________]     |
| Available     [x]                                    |
| [Save meal] [Cancel]                                 |
+------------------------------------------------------+
```

**Menu components/actions:** Existing meal list, Add, Edit, availability toggle, Delete, and an inline editor. Require the menu fields needed by PRD F01 and a positive whole FCFA price. Image hosting/selection is unresolved; the image reference is a placeholder interface, not a storage decision. Show field errors without losing valid edits.

**Deletion state:** `Delete Classic Burger? Historical orders will remain unchanged. [Confirm delete] [Cancel]`. Prefer setting availability to unavailable for routine menu changes. Cancelling deletion leaves the meal intact.

### Dashboard: Sales section

```text
+------------------------------------------------------+
| Basic simulated sales - all time          [Refresh]  |
|                                                      |
| Non-cancelled orders: 2                               |
| Total final order value: 9000 FCFA                     |
| Includes Pending orders; excludes Cancelled orders.  |
| Demonstration figures, not real money received.       |
+------------------------------------------------------+
```

**Sales components/actions:** Count and summed final order value from persisted successful non-cancelled simulated orders. Pending orders count. No date filters, chart, export, or financial accounting is required for MVP.

**Dashboard navigation:** Orders/Menu/Sales switches internal sections; Back to orders closes details; Sign out ends the session and returns to Administrator login. Expired sessions stop protected actions and require sign-in again.

**Shared dashboard states:** Loading; No orders yet; no meals with Add meal; zero sales showing 0 orders / 0 FCFA; load failure with Retry; save pending; save error with unsaved work identified; success only after persistence. Never show empty data as a substitute for a connection error.

### Mobile dashboard layout

```text
+----------------------------+
| QuickBite Admin [Sign out]  |
| [Orders] [Menu] [Sales]     |
+----------------------------+
| Incoming orders [Refresh]  |
| +------------------------+ |
| | QB-DEMO-A              | |
| | Pending | 5000 FCFA    | |
| | [View order]           | |
| +------------------------+ |
| Selected order details     |
| Items and delivery details |
| Next: [Preparing v]        |
| [Save status]              |
+----------------------------+
```

Replace the sidebar with reachable section buttons. Stack order cards, detail fields, meal editor inputs, and sales figures. Keep Sign out visible; do not require horizontal table scrolling to reach actions.

## Cross-screen accessibility and responsive checks

- Plan for 320, 768, and 1280 CSS pixel widths and 200% text zoom without clipped content or unintended horizontal scrolling.
- Use a logical heading order, visible input labels, keyboard-operable controls, visible focus, and meaningful image alternatives.
- Announce cart additions, validation errors, save results, and order confirmation. Include status text rather than relying only on red/green indicators.
- Keep button labels specific, such as Remove Classic Burger or Save status. Confirm destructive meal deletion and preserve historical orders.
- Use readable contrast within the brand palette; ASCII diagrams do not demonstrate final contrast or accessibility compliance.

## Later additions and planning boundaries

| Priority | Screens or controls added later |
| --- | --- |
| Should Have | Customer registration/sign-in, optional cart recovery after refresh, administrator order status/date filters, and a sales date range. Guest checkout stays available. |
| Future | Automated confirmation messages through n8n, AI support, account history, saved meals, promotions, delivery tracking, and richer reports. |

These wireframes add no new business rules. Proposed fees, statuses, input limits, and unresolved hosting/provisioning/retention decisions remain as documented in the PRD. The homepage, section navigation, manual refresh, and demonstration outcome selector are proposed interface choices. No application files, integrations, or packages are created by this document.

Review status: Checked screen coverage, customer/admin navigation, exception states, priorities, and consistency with the PRD. No browser rendering, interactive usability, accessibility, security, or application tests were performed.
