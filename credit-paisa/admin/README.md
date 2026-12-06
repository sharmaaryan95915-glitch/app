# Credit Paisa admin console

The staff dashboard for Credit Paisa: a React + Vite single-page app that talks to `/api/admin` on the
[backend](../backend). Operations, support, lender partnerships and compliance all work from here.

## Run it

```bash
cd credit-paisa/admin
npm install
cp .env.example .env          # optional: only to point at a different API
npm run dev                   # http://localhost:5173
```

The backend must be running on `http://localhost:8000` (see [backend/README.md](../backend/README.md)). `npm run dev`
and `npm run preview` proxy `/api` there, so the browser sees one origin and no CORS setup is needed in development.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload on port 5173 |
| `npm run build` | Type-checks (`tsc -b`) and builds to `dist/` |
| `npm run preview` | Serves the built `dist/` on port 4173, same proxy |
| `npm run lint` | oxlint |

### Configuration

| Variable | Default | Use |
| --- | --- | --- |
| `API_PROXY_TARGET` | `http://localhost:8000` | Where the dev/preview server forwards `/api` |
| `VITE_API_URL` | *(empty: same origin)* | Set at **build** time only when the API is on another domain. That domain must then list this origin in `CORS_ORIGINS`. |

In production, serve `dist/` as static files and put the API behind the same domain at `/api`. Same origin keeps the
session token out of cross-site requests and keeps the proxy configuration in one place.

### Sign in

Staff sign in with email and password; the API returns a token kept in `localStorage` under `cp.admin.token`. Any `401`
clears it and returns to the sign-in screen. Demo accounts are seeded **in development only** — see the table in the
backend README (`admin@creditpaisa.example` and friends, password `Demo@12345`). Delete or disable them before launch:
set `SEED_DEMO_DATA=false` and create real staff in **Staff & roles**.

## Roles

A role is a fixed set of permissions defined on the server (`backend/app/security.py`), so the console and the API can
never drift apart. Each screen checks the permission before rendering, and every API call checks it again.

| Role | Can do |
| --- | --- |
| Super admin | Everything, including staff and roles |
| Admin | Everything except creating staff |
| Operations | Applications, customers, drop-offs, reminders, tickets, chats, settings |
| Lender partnerships | Lenders, their rules and tracked links, plus read-only applications |
| Support agent | Tickets, Saathi chats, customers and applications (no personal details) |
| Analyst | Read-only dashboards, lists and downloads, with phone numbers and emails masked |

Only roles with the `pii` permission see full phone numbers and emails; others see `98XXXXXX10`. Views of personal data,
downloads, lender and setting changes, replies and reminders are all written to the audit log.

## The screens

| Area | Screen | Purpose |
| --- | --- | --- |
| Monitor | **Overview** | Live funnel from install to disbursal, who needs attention right now, recent activity |
| | **App analytics** | Installs, campaigns, phones, languages, and what customers do in the app |
| Customers | **Applications** | Every application, filterable by status, step, channel, language and purpose |
| | **Drop-offs & reminders** | Who stopped part-way, where, whether we can reach them; send a reminder now |
| | **Customers** | One person: their applications, devices, consents, tickets and chats; block or unblock |
| Support | **Saathi live chats** | Take over from the AI assistant, reply as a person, hand back or close |
| | **Queries & complaints** | Tickets with response-time targets, internal notes and the compliance trail |
| | **Messages sent** | Outbox of every push, WhatsApp, SMS and email, with delivery and open status |
| Partners | **Lenders & links** | Lender CRUD, eligibility rules, tracked UTM links, CSV import/export, "Test a profile" |
| Admin | **Downloads** | CSV exports for reporting, reconciliation and regulatory returns |
| | **Staff & roles** | Add staff, change roles, reset passwords, see the permission matrix |
| | **Audit log** | Who did what, when, from which IP |
| | **Settings** | Support contacts, grievance officer, reminder schedule, Saathi AI, in-app notice |

### Adding your lenders

**Lenders & links → Import CSV**. Only two columns are required, `name` and `utm_url`; everything else is optional and
falls back to a sensible default. "Download template" gives the full column list with an example row, and "Check file"
does a dry run that reports each row before anything is written. Re-importing the same file updates by slug, so the CSV
can stay the source of truth. In `utm_url`, use `{click_id}` where the partner expects our tracking ID (also
`{sub_id}`, `{application_ref}`, `{amount}`); if no placeholder is present the server appends `cp_click_id` itself.

## How the code is laid out

```
src/
  App.tsx            routes, permission gate, lazy-loaded pages
  components/        AuthProvider, Layout (nav), ui.tsx (design system), charts.tsx, bits.tsx
  lib/               api client, auth context, URL-synced filters, formatting, labels, chart palette
  pages/             one file per screen
```

- **`ui.tsx`** is the whole design system: buttons, fields, tables, badges, modals, toasts. Build screens from these,
  not from raw Tailwind, so spacing and colour stay consistent.
- **Lists** keep their filters in the URL (`useUrlFilters`), so a filtered view can be pasted to a colleague and
  survives a refresh. Changing a filter resets to page 1.
- **Charts** follow one rule set (`lib/chart.ts`): a fixed categorical order, a legend whenever there are two or more
  series, and a table view behind every chart so no value depends on hovering.
- **Server state** is React Query. Lists keep the previous page visible at reduced opacity while refetching; live
  screens (chats, drop-offs) poll on an interval.

## Writing for the screen

Staff here are operations and support people, not analysts. Labels say what a thing *is* in plain words — "Opened
lender link", not `redirected`; "Past response time", not "SLA breached". Numbers come with the unit and the period
("435 new installs in the last 30 days"). When a screen reports a problem it says what to do about it, and links to the
place where it is done.
