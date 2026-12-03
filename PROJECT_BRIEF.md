# QuickBite — Project Brief

## 1. Project Overview and Objectives

QuickBite is a fictional food ordering and delivery platform developed as a practical project for a beginner-friendly AI coding and automation course.

The project demonstrates how web development, databases, workflow automation and artificial intelligence can work together to solve a business problem.

Objectives:

- Build a responsive website where customers can browse meals and place simulated orders.
- Give administrators tools to manage food items and customer orders.
- Introduce database storage, authentication, automation and AI progressively.
- Keep implementation simple, readable and suitable for beginners.

All customer data, food prices and payment transactions must be fictional or simulated.

## 2. Target Users

- **Customers:** Individuals who want to browse meals and place food orders online.
- **Administrators:** Business staff responsible for managing food items, customers and orders.

## 3. Functional Requirements and Acceptance Criteria

### Feature 1: Food Menu

**User story:** As a customer, I want to browse, search and filter available meals so that I can easily find food I want to order.

Acceptance criteria:

- Customers can view meals with images, names, descriptions and prices in FCFA.
- Customers can search for meals by name.
- Customers can filter meals by category.
- A message appears when no meals match the search or filter.

### Feature 2: Shopping Cart

**User story:** As a customer, I want to add meals to my cart so that I can review my order before checkout.

Acceptance criteria:

- Customers can add and remove meals.
- Customers can change item quantities.
- The order total updates correctly when items or quantities change.

### Feature 3: Administrative Dashboard

**User story:** As an administrator, I want to manage food items and customer orders so that I can efficiently oversee business operations.

Acceptance criteria:

- Only authenticated administrators can access the dashboard.
- Administrators can add, edit and delete food items.
- Administrators can view customer orders and their details.
- Administrators can update order statuses.
- Changes are saved successfully in the database.

### Additional Requirements

| Requirement | Acceptance criteria |
| --- | --- |
| Responsive website | Pages remain usable on desktop, tablet and mobile devices. |
| Simulated checkout | Customers can complete checkout with a simulated payment and receive an order result; no real payment is processed. |
| Customer registration and authentication | Customers can register, sign in and sign out using Supabase when introduced. |
| Database storage | Fictional customers, food items and orders are stored in Supabase when introduced. |
| Automated order confirmations | An n8n workflow sends an order confirmation using fictional test data when introduced. |
| AI customer support | A customer support assistant answers common enquiries when introduced. |
| Accessibility | Core interactions support keyboard use, labelled controls and readable colour contrast. |

## 4. Technology Stack

| Technology | Purpose |
| --- | --- |
| HTML | Website structure |
| CSS | Styling and responsiveness |
| JavaScript | Website interactivity |
| Supabase | Database and authentication, introduced in the database phase |
| n8n | Workflow automation, introduced in the automation phase |
| AI language model | Customer support assistant, introduced in the AI integration phase |

Start with HTML, CSS and JavaScript. Introduce other technologies only in their planned phases and avoid unnecessary dependencies.

## 5. Planned Development Phases

| Phase | Description |
| --- | --- |
| 1. Planning | Define requirements and website structure. |
| 2. Frontend | Build the responsive website and food menu. |
| 3. Interactivity | Implement search, filtering, cart and simulated checkout. |
| 4. Database | Integrate Supabase and customer authentication. |
| 5. Administration | Develop the administrative dashboard. |
| 6. Automation | Configure order confirmation workflows using n8n. |
| 7. AI Integration | Implement the customer support assistant. |
| 8. Testing | Debug, validate and deploy the completed website. |

Work on one feature at a time. Each phase introduces concepts progressively and includes review and testing of the changes implemented.

## 6. Brand Guidelines

| Element | Guideline |
| --- | --- |
| Application name | QuickBite |
| Tagline | Good food. Delivered fast. |
| Primary colour | `#FF3535` |
| Secondary colour | `#171717` (charcoal) |
| Background colour | `#FFFFFF` (white) |
| Light accent colour | `#FFF2F2` |
| Supporting neutral | Light grey |
| Heading font | Poppins |
| Body font | Inter |
| Currency | FCFA (XAF), using fictional prices |
| Design style | Clean, modern, friendly and accessible |

Use responsive layouts, clear navigation and accessible colour combinations throughout the application.
