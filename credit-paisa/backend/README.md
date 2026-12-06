# Credit Paisa API

FastAPI service behind the Credit Paisa mobile app and the staff admin dashboard.

- `/api/v1/...` customer app: login (guest, phone OTP, email OTP), form and voice journeys, lender matching, tracked lender links, resume links, Saathi assistant, support tickets, privacy (export / delete).
- `/api/admin/...` admin dashboard: overview, applications, customers, drop-offs and reminders, lenders (CRUD + CSV import), support tickets, live chat takeover, notification outbox, analytics, exports, staff roles, audit log, settings.
- `/r/<token>` resume-journey landing page used in SMS / WhatsApp / email reminders.
- `/legal/partners`, `/legal/privacy`, `/legal/terms` public pages.

Interactive API docs: `http://localhost:8000/docs`.

## Run it

```bash
cd credit-paisa/backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cp .env.example .env          # optional, every value has a dev default
.venv/bin/uvicorn app.main:app --reload --port 8000
```

On first start the database is created (SQLite at `data/creditpaisa.db`) and demo data is seeded: 12 demo lenders, staff accounts and ~190 synthetic customers so every admin screen has something to show. Set `SEED_DEMO_DATA=false` for a clean database.

| Demo staff login (dev only) | Role |
| --- | --- |
| `admin@creditpaisa.example` | Super admin |
| `ops@creditpaisa.example` | Operations |
| `lenders@creditpaisa.example` | Lender partnerships |
| `support@creditpaisa.example` | Support agent |
| `analyst@creditpaisa.example` | Analyst (read only) |

Password for all: `Demo@12345`. Customer OTP in dev mode: `123456` (nothing is sent).

## Tests

```bash
.venv/bin/python -m pytest -q
.venv/bin/ruff check app tests
```

## How it fits together

```
app/
  main.py            app, CORS, reminder scheduler
  config.py          every setting, overridable by env var / .env
  models.py          SQLAlchemy models (customers, applications, offers, clicks, tickets, ...)
  routers/           public, auth, applications, assistant, pages, admin/*
  services/
    journey.py       the 5-step form: fields, validation, progress
    nlu.py           multilingual number / name / pincode / yes-no extraction from speech
    agent.py         Saathi: Claude tool loop, with a rule-based engine as fallback
    eligibility.py   per-lender rules, FOIR capacity, risk-based rate, EMI, APR
    matching.py      offers for an application + tracked lender redirect links
    nudges.py        resume-journey reminders (30 min, 1 day, 3 days)
    notify.py        SMS (MSG91), WhatsApp (Cloud API), email (SMTP), push (Expo)
    otp.py           OTP issue / verify with rate limits
    voice.py         optional server speech (Sarvam AI)
```

### Saathi, the voice and chat assistant

`POST /api/v1/agent/turn` takes what the customer said (or tapped) and returns the reply text, what to speak, quick-reply chips, the next field it is asking for, and cards (consent, offers, ticket).

- With Claude credentials (`ANTHROPIC_API_KEY`, or `ant auth login` on a developer machine) Saathi runs on the Claude Messages API with six tools: save details, record consent, find lenders, explain an offer, raise a ticket, hand over to a human. Server-side refusal fallbacks are enabled.
- Without credentials, or if a call fails, the built-in rule engine answers the same turn: it understands Hindi, Hinglish and English amounts ("sawa lakh", "50 हज़ार", "1.5 lakh"), names, ages, pincodes and yes/no in 11 Indian languages.

### Lenders and process links

Lenders are managed in the admin dashboard (or `POST /api/admin/lenders/import` with a CSV). Each lender has its own UTM link; it may contain `{click_id}`, `{sub_id}`, `{application_ref}` or `{amount}`, which are filled in when the customer taps "Apply". The customer goes through `/api/v1/go/<click_id>`, which records the click and redirects. No personal data is ever put in the URL.

Lenders report outcomes to `GET|POST /api/v1/postback/<lender-slug>?secret=<POSTBACK_SECRET>&click_id=...&status=applied|approved|disbursed|rejected&amount=...`.

### Resume-journey reminders

Every minute the scheduler finds applications idle for 30 minutes, 1 day and 3 days (editable in Admin > Settings), and customers who saw offers but never opened a lender link after 24 hours. It sends a personal `/r/<token>` link on push, WhatsApp, SMS and email, never between 9 PM and 9 AM IST, and stops when the customer replies STOP or turns reminders off. On PostgreSQL an advisory lock makes sure only one replica sends.

## Production checklist

- `ENVIRONMENT=production`, a long random `JWT_SECRET` (the app refuses to start without one), `DATABASE_URL` on PostgreSQL, `SEED_DEMO_DATA=false`, `OTP_DEV_MODE=false`.
- SMS through MSG91 with DLT-registered templates; WhatsApp templates approved in Meta Business Manager.
- `CORS_ORIGINS` set to the admin dashboard's origin.
- Replace the demo lenders with real partner lenders, their UTM links, KFS links and grievance officers.
- `docker build -t creditpaisa-api . && docker run -p 8000:8000 --env-file .env creditpaisa-api`
