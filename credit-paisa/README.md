# Credit Paisa

A voice-first, multilingual digital lending marketplace for tier 2 and tier 3 India — for small business owners,
MSMEs, farmers, gig workers and people in small jobs. A customer speaks, in their own language, and gets a list of
lenders they actually qualify for.

**Built for Bharat · Think for India · Scale for Hindustan**

> 📖 **[Open the layout walkthrough](docs/layout-walkthrough.html)** — every screen in the order a customer meets
> them, with real screenshots of the running app, then all 16 admin screens. Start there.

## What it is

- **11 languages**, chosen before login, carried through voice, screens and reminders
- **Three ways to apply** — speak to Saathi, chat with Saathi, or fill the form — all writing one application, so a
  customer can switch at any point without losing an answer
- **Criteria-based matching**: each lender's own rules decide who sees them, and offers are ranked by **cost to the
  customer**, never by what a lender pays us
- **Resume links and reminders** for anyone who stops part-way — the link opens on the exact question they left
- **Lender-by-lender tracking** after the hand-off: KYC, video KYC, NACH, e-mandate, agreement and physical
  verification, each with its own link, one message listing everything that is pending
- **A tele-sales desk** that raises a lead the moment a signed-in customer stops, and hands it to an executive by
  availability, language and how much each person is already holding
- **An admin console** for the Credit Paisa team: who is stuck, who needs a person, the call queue, complaints and
  their response times, lenders and their links, downloads, staff roles, audit log and settings

## The three pieces

| | Stack | Run it |
| --- | --- | --- |
| [`backend/`](backend/) | FastAPI, SQLAlchemy (async), SQLite → PostgreSQL | `.venv/bin/uvicorn app.main:app --reload --port 8000` |
| [`mobile/`](mobile/) | Expo / React Native — Android, iPhone, web | `npx expo start` (voice needs a development build) |
| [`admin/`](admin/) | React, Vite, Tailwind | `npm run dev` → <http://localhost:5173> |

Start the backend first; the app and the console both talk to it on port 8000. Each folder's README has the details.

Or all three at once with `docker compose up --build` — API on 8000, console on 8080, the app in a browser on 8081.
On a real server with a domain, `./deploy.sh` does the same with PostgreSQL and HTTPS: see
[host-it-yourself.md](docs/host-it-yourself.md).

On first start the API seeds demo data — 12 demo lenders, staff accounts and ~190 synthetic customers — so every
screen has something to show. Demo staff sign in with `admin@creditpaisa.example` / `Demo@12345` (**development
only**). Every login, and the steps to build the Android APK, are in
[demo-and-builds.md](docs/demo-and-builds.md).

## Documentation

| | |
| --- | --- |
| [Layout walkthrough](docs/layout-walkthrough.html) | Every screen, in order, with screenshots |
| [**Host it yourself**](docs/host-it-yourself.md) | **Start here to deploy.** A server, a domain, one command — then the APK |
| [Demo logins and builds](docs/demo-and-builds.md) | Every demo login, what runs where, and the two ways to build the APK |
| [Architecture](docs/architecture.md) | How the pieces fit, and the data model |
| [Voice and AI](docs/voice-and-ai.md) | The voice journey, Saathi, languages, fallbacks |
| [Eligibility](docs/eligibility.md) | Matching, ranking, UTM links and postbacks |
| [Compliance](docs/compliance.md) | Which RBI requirement each feature answers |
| [Going live](docs/going-live.md) | What is a stub, and what to do before launch |

## Before this serves a real customer

The app ships with **fictional demo lenders**. Import your real partners and their UTM links through
**Admin → Lenders & links → Import CSV** (only `name` and `utm_url` are required), turn off demo seeding, create real
staff, fill in the support and grievance details in Settings, and connect the SMS, WhatsApp, email and push
providers. The full list is in [going-live.md](docs/going-live.md).
