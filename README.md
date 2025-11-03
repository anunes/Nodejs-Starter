# Node.js Starter

Opinionated Express starter that ships with session-based auth, Handlebars views, CSRF protection, and a ready-to-use admin dashboard. This guide focuses on adding new pages, protecting routes, and getting the most from the built-in Handlebars tooling.

## Prerequisites

- Node.js 18+
- npm (bundled with Node.js)
- SQLite is bundled through `better-sqlite3`; no separate server is required.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env` and update the values (replace secrets before deploying):
   ```bash
   cp .env .env.local
   ```
   - `SESSION_SECRET`: random string used to sign session cookies.
   - `USER_SYSTEM`: set to `true` to enable login, registration, and the admin area.
   - `APP_URL`, `APP_NAME`: used in views and emails.
   - SMTP settings (`MAIL_HOST`, `MAIL_PORT`, `MAIL_PASSWORD`, etc.) are optional unless email delivery is required.
3. Run the dev server:
   ```bash
   npm run dev
   ```
4. Visit the logged URL (defaults to <http://localhost:3000>).

> **Tip:** The first registered account becomes an administrator automatically.

## Project Layout

- `app.js` – Express bootstrap, Handlebars config, middleware wiring.
- `routes/` – Route modules (`main.js`, `auth.js`, `admin.js`). Add new routers here.
- `middleware/` – Shared middleware (auth guards, CSRF wrapper).
- `views/` – Handlebars templates (grouped by feature + shared `layouts` & `partials`).
- `public/` – Static assets served under `/assets`.
- `lib/` – Reusable services (users, mail, settings, file storage, etc.).
- `storage/` – Uploaded avatars and other public files (`/storage`).

## Working With Handlebars

### Layouts & Partials

- `views/layouts/main.hbs` defines the global shell (head tags, navigation, scripts).
- `{{{body}}}` is replaced by the page-specific view.
- Shared snippets live in `views/partials/`; they are registered automatically and available via `{{> partialName}}`. Examples: `alerts`, `navbar_top`, `navbar_bottom`.

### Helpers

Configured in `app.js`:

- `{{eq a b}}` – strict equality
- `{{or a b ...}}` – true if any argument is truthy
- `{{formatDate date}}` – formats ISO strings as `YYYY-MM-DD`

Add custom helpers by extending the `helpers` object when configuring `express-handlebars`.

### Passing Data to Views

- Use `res.render("folder/view", { title: "Page title", someData })`.
- Values added to `res.locals` (for example in middleware) are automatically exposed to every template. Common locals:
  - `currentUser` – authenticated user details or `null`.
  - `csrfToken` – the CSRF token string (already injected for GET requests).
  - `APP_NAME`, `userSystemEnabled`, `settings`, `currentPath`.

### Rendering Forms With CSRF

Mutation routes (POST/PUT/DELETE) require the CSRF token in the rendered form:

```handlebars
<form method="POST" action="/profile">
  <input type="hidden" name="_csrf" value="{{csrfToken}}">
  <!-- other fields -->
</form>
```

The global middleware (`app.js`) automatically attaches `csrfToken` for GET requests and exposes errors via the `errors/403` template when validation fails.

## Adding Pages & Routes

1. **Create a view** under `views/`. Example: `views/main/pricing.hbs`.
   ```handlebars
   {{!-- views/main/pricing.hbs --}}
   <section class="py-5">
     <h1 class="mb-3">Pricing</h1>
     <p class="lead">Pick the plan that fits your team.</p>
   </section>
   ```
2. **Define a route** in an existing router (e.g., `routes/main.js`) or create a new router file.
   ```js
   // routes/main.js
   router.get("/pricing", (req, res) => {
     res.render("main/pricing", { title: "Pricing" });
   });
   ```
3. **Register new routers** in `app.js` if you create additional router files:
   ```js
   // app.js
   const pricingRoutes = require("./routes/pricing");
   app.use("/pricing", pricingRoutes);
   ```
4. **Add navigation** using partials (e.g., update `views/partials/navbar_top.hbs`).

### Returning JSON or Files

Use the standard Express response helpers (`res.json()`, `res.sendFile()`, etc.). Handlebars integration is optional per route; only call `res.render` when you need HTML.

## Protecting Routes & Pages

The user system is optional and activated via `USER_SYSTEM=true`. When enabled:

- `middleware/auth.js` exposes three guards:
  - `ensureAuth` – only authenticated users can access the route; anonymous visitors are redirected to `/auth/login`.
  - `ensureAdmin` – authenticated users with the `admin` role; non-admins see `errors/403`.
  - `ensureGuest` – redirects signed-in users away from guest-only routes (login, register).
- `attachUser` populates `req.user` and `res.locals.currentUser`; it runs automatically when `USER_SYSTEM` is on.

### Protecting a New Page

```js
// routes/account.js
const express = require("express");
const { ensureAuth } = require("../middleware/auth");
const router = express.Router();

router.get("/dashboard", ensureAuth, (req, res) => {
  res.render("account/dashboard", {
    title: "Your Dashboard",
    stats: [], // demo payload
  });
});

router.post("/preferences", ensureAuth, require("../middleware/csrf"), async (req, res) => {
  // Handle updates...
  res.redirect("/account/dashboard");
});

module.exports = router;
```

- Guard read routes with `ensureAuth` or `ensureAdmin` as appropriate.
- Apply the shared CSRF middleware (`middleware/csrf`) to POST/PUT/DELETE routes that mutate state. The global GET middleware already prepares the token for rendering forms.
- Register the router in `app.js` with `app.use("/account", accountRoutes);`.

### Admin-Only Routes

Use `ensureAdmin` for management features:

```js
router.delete("/users/:id", ensureAdmin, require("../middleware/csrf"), async (req, res) => {
  // admin-only logic
});
```

Remember to surface warnings or errors through `res.render` so that the existing `alerts` partial can display them.

## Working With the Admin & Auth Flows

- Admin dashboard (`/admin`) allows user search, role management, and registration toggling.
- Rate limiting protects the login route (`max: 5 attempts / 10 min`) and a global limiter is configured in `app.js`.
- Passwords are hashed with bcrypt; reset tokens are stored in the database.

## Static Assets & Uploads

- Files under `public/` are served from `/assets` (see the layout template for existing CSS/JS includes).
- User-uploaded avatars are stored in `storage/avatars/` and exposed under `/storage/avatars/...`.
- `lib/avatarService.js` handles resizing with Sharp; reuse it when adding new upload flows.

## Security Checklist

- Replace the default `SESSION_SECRET` and SMTP password in production.
- Set `APP_URL` to the public origin so links in emails are correct.
- Review `helmet` settings before enabling additional CSP directives.
- Adjust `RATE_LIMIT_MAX` and the login limiter to fit your deployment environment.

## Suggested Next Steps

- Add automated tests for new routers.
- Extend Handlebars helpers as you introduce reusable formatting logic.
- Replace inline secrets in `.env` before committing or deploying.

