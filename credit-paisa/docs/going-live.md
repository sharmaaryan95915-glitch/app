# Going live

What is real today, what is a stub, and the order to work through it.

## What is already real

The eligibility engine, EMI/APR/total-repayment maths, the three-channel journey (voice, chat, form) writing one
application, consent recording with method and timestamp, the resume-link loop with OTP protection on new devices,
lender tracked links and postbacks, CSV import/export, the ticket system with response-time targets, role-based access
with PII masking, the audit log, and Saathi — on Claude when a key is present, on the built-in rules engine when it is
not, in all eleven languages either way.

## 1. Your lender UTM links

The one thing waiting on you. The app ships with **12 fictional lenders, each marked "(Demo)"**, pointing at
`example.com`, so every screen has something to show.

**Admin → Lenders & links → Import CSV.** Required columns: `name`, `utm_url`. Everything else is optional — see
[eligibility.md](eligibility.md) for the full list and the `{click_id}` placeholder. Use **Check file** for a dry run,
then **Test a profile** to confirm the rules behave, then pause or delete the demo rows.

## 2. Turn off the development defaults

| Setting | Change to |
| --- | --- |
| `SEED_DEMO_DATA` | `false`, and create real staff in **Staff & roles** |
| `JWT_SECRET` | 64 random characters |
| `POSTBACK_SECRET` | A real secret; each lender also gets its own |
| `DATABASE_URL` | PostgreSQL in an Indian region |
| `OTP_DEV_MODE` | `false` once an SMS provider is connected |
| `CORS_ORIGINS` | The admin console's origin, not `*` |
| `PUBLIC_BASE_URL` | The real domain — it is what resume links point at |

The demo staff logins (`admin@creditpaisa.example` and friends) exist only when seeding is on. They must not reach
production.

## 3. Fill in Settings

Customers see these: the support helpline, WhatsApp number, email and working hours, and the grievance officer's real
name, email, phone and postal address. The reminder schedule, quiet hours and the Saathi switch are here too.

## 4. Connect the providers

All four are console-logging stubs until configured:

| Channel | Provider | Note |
| --- | --- | --- |
| SMS | MSG91 | Needs **DLT-registered templates** — do this early, approval takes time |
| WhatsApp | Meta Cloud API | Needs approved message templates |
| Email | SMTP | |
| Push | Expo | Needs an EAS project ID from `eas init` |

## 5. Build the mobile app properly

Speech recognition is a native module, so **Expo Go will not run the voice journey**. Use a development build:

```bash
cd credit-paisa/mobile
npx expo run:android        # or: eas build --profile development
```

Push notifications need `eas init` to assign a project ID.

Optional: set `SARVAM_API_KEY` for server-side speech on phones whose on-device recogniser lacks a language. The
adapter is written but **unverified** — `docs.sarvam.ai` was unreachable from the build environment, so check the
request shape against their current API before enabling it.

## 6. Have the translations reviewed

Nine of the eleven languages have not been checked by a native speaker. Financial vocabulary and the consent wording
matter most. One file per language in `mobile/src/i18n/` and `backend/app/i18n.py`.

## 7. Before the first real customer

- Run the test suite: `cd backend && .venv/bin/python -m pytest -q`
- Walk the journey end to end on a real phone, in Hindi, by voice
- Send yourself a reminder and open the resume link on a second device — it should ask for an OTP
- Fire a test postback for a real lender and confirm the status lands on the click
- Check each role in the console sees what it should, and that an analyst sees masked numbers
- Confirm the audit log recorded all of the above
