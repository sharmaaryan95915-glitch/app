# Architecture

Three deployables in one repository. Every rule lives in the API, so the mobile app and the admin console can never
disagree about who is eligible, what an EMI is, or what a role may see.

```
credit-paisa/
  backend/   FastAPI + SQLAlchemy (async)   → /api/v1 (customers), /api/admin (staff), /r/<token> (resume links)
  mobile/    Expo / React Native            → Android, iPhone, web
  admin/     React + Vite                   → the staff console
  docs/      this folder
```

## Why the rules live on the server

A lending marketplace has three kinds of rule that must not be duplicated: **who qualifies** (lender criteria),
**what it costs** (EMI, APR, fees) and **who may see what** (staff roles, PII masking). Each is implemented once, in
the API:

| Rule | Where | Enforced for |
| --- | --- | --- |
| Lender eligibility | `app/services/eligibility.py` | App offers, admin "Test a profile", CSV import validation |
| EMI / APR / total repayment | `app/services/emi.py` | Offer cards, the EMI calculator, Saathi's answers |
| Journey progress and steps | `app/services/journey.py` | Voice, chat and form — all three write the same `data` object |
| Roles and PII masking | `app/security.py` | Every admin endpoint; the console only mirrors it in the UI |

The console renders a screen only if the role has the permission, and the API checks the same permission again. The
mobile app holds no business logic beyond presentation.

## The customer's path through the system

```
install → language → guest / OTP login → application (voice | chat | form)
   → consent → eligibility run → offers → tracked lender link → postback / self-report
        ↘ stops part-way → reminder (push/WhatsApp/SMS/email) → resume link → back to the same step
```

## Data model

| Table | Holds |
| --- | --- |
| `customers` | One person. Guests have a device ID and no phone; signing in merges the guest record. |
| `app_installs` | One row per device: platform, version, language, UTM source, first and last open |
| `analytics_events` | What happened in the app, by name, with PII stripped on the way in |
| `applications` | One loan journey: the answers (`data` JSON), status, step, progress, channel, language |
| `application_events` | The timeline: started, step completed, field error, consent, offers, redirect, reminder |
| `lenders` | Partner, terms, eligibility `criteria` (JSON), UTM link, postback secret |
| `offers` | What each lender would give this applicant: amount, rate, EMI, tenure, APR |
| `lender_clicks` | Every redirect out, with the click ID and the outcome as reported |
| `lender_tasks` | One row per post-approval step a lender asks for: KYC, video KYC, NACH, agreement, visit |
| `leads` / `lead_activities` | The tele-sales queue: who stopped where, who is calling them, and every call |
| `conversations` / `messages` | Saathi threads, including the tools it called and staff takeover |
| `tickets` / `ticket_messages` | Queries and complaints, with response-time targets and internal notes |
| `notifications` | The outbox: channel, template, status, whether the link was opened |
| `integrations` / `integration_calls` | One row per provider (SMS, WhatsApp, PAN, bureau…), its encrypted keys and its call log |
| `staff_users`, `audit_log`, `app_settings` | Console accounts, the audit trail, and runtime settings |

### Application status

```
draft → in_progress → offers_ready → redirected → applied → approved → disbursed
                                 ↘ no_offers              ↘ rejected
      ↘ expired (idle past the configured limit)
```

A status past `offers_ready` comes from the lender's postback or the customer's own answer, never from a guess.

## Three channels, one application

Voice, chat and form write to the same `data` object through the same journey service. A customer can answer two
questions by voice, switch to the keyboard for a PAN, and let Saathi finish the rest — the application does not know
or care. `channels_used` records every channel touched, which is what makes "did voice lose more people than the
form?" answerable on the Overview.

## Settings are data, not code

Support contacts, the grievance officer, the reminder schedule, quiet hours, whether Saathi uses Claude, and the
in-app banner all live in `app_settings` and are edited in the console. Each key is validated against a typed model on
write, so a bad value is rejected with a readable message rather than breaking the reminder loop at 3 a.m. Every
change is written to the audit log with its before and after values.

## Background work

A scheduler loop (`SCHEDULER_ENABLED`) runs every minute and does five things: sends reminders that have come due,
reminds customers who were shown offers but never opened one, chases unfinished lender steps (KYC, NACH, agreement),
raises a tele-sales lead for anyone who signed in and then stopped, hands those leads out, and expires applications
left idle past the configured limit. It respects quiet hours, per-application pauses and customer opt-outs — all read
from settings on each pass.

## Tele-sales

A customer who signed in with OTP and stopped at 20%, 30% or 50% of the journey becomes a **lead**
(`app/services/leads.py`). Leads are never picked from a shared pool: the engine hands each one out by availability,
then the two caps the business set — no more than `daily_lead_cap` in an IST day (100 by default), and nothing new
while the executive still holds `max_uncontacted` leads they have not called (10 by default) — then language, then
whoever is least loaded. One application has at most one open lead; if the customer comes back, gets further and
stops again, that lead moves up a band rather than a second one appearing. The executive picks an outcome at the end
of every call, and the outcome decides what happens next (a callback time, a retry in a few hours, a hand-back when
the language is wrong, or a close). Going offline returns anything they had not yet called to the queue.

## Development defaults vs production

| | Development | Production |
| --- | --- | --- |
| Database | SQLite file | PostgreSQL (`DATABASE_URL`) |
| OTP | Fixed code, nothing sent | SMS / email provider |
| SMS, WhatsApp, email, push | Logged to the console | MSG91, WhatsApp Cloud API, SMTP, Expo push |
| Saathi | Claude if a key is present, else the rules engine | Claude, with the rules engine as the fallback |
| Demo data | 12 demo lenders, demo staff, ~190 synthetic customers | `SEED_DEMO_DATA=false` |
