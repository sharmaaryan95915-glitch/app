# Demo logins, the test build and the APK

Everything below is the **demo** configuration: demo lenders, demo staff and synthetic customers,
with a fixed OTP. Nothing here should ever face a real customer — `docs/going-live.md` lists what
changes first.

> Deploying to a real server with a domain name? Read
> [host-it-yourself.md](host-it-yourself.md) instead — it covers the same ground
> with HTTPS, PostgreSQL and step-by-step instructions.

## 1. Run all three pieces with one command

```bash
cd credit-paisa
docker compose up --build
```

| | Address | Sign in with |
| --- | --- | --- |
| API | <http://localhost:8000> (docs at `/docs`) | — |
| Admin console | <http://localhost:8080> | `admin@creditpaisa.example` / `Demo@12345` |
| Customer app (web) | <http://localhost:8081> | any 10-digit phone, OTP `123456` |

To open the app on a real phone on the same Wi-Fi, build it with the machine's address instead of
`localhost` — change `EXPO_PUBLIC_API_URL` and `CORS_ORIGINS` in `docker-compose.yml` to, say,
`http://192.168.1.5:8000`, then `docker compose up --build app backend`.

Without Docker, the three folders run on their own: `uvicorn app.main:app --port 8000`,
`npm run dev` in `admin/`, `npx expo start` in `mobile/`. Each folder's README has the detail.

## 2. Demo staff logins

Every demo account uses the password **`Demo@12345`**. They exist only while `SEED_DEMO_DATA=true`.

| Role | Email | What they see |
| --- | --- | --- |
| Super admin | `admin@creditpaisa.example` | Everything, including other super admins |
| Operations manager | `ops@creditpaisa.example` | Applications, drop-offs, reminders, leads, support, exports |
| Lender partnerships | `lenders@creditpaisa.example` | Lenders, eligibility rules and UTM links |
| Support agent | `support@creditpaisa.example` | Tickets, live chat and reminders |
| Support agent | `support2@creditpaisa.example` | As above |
| Analyst | `analyst@creditpaisa.example` | Read-only reports and exports, numbers masked |
| Tele-sales executive | `tele1@creditpaisa.example` | **My calls** — their own queue and the numbers to dial |
| Tele-sales executive | `tele2@creditpaisa.example` | Marathi, Hindi, English |
| Tele-sales executive | `tele3@creditpaisa.example` | Tamil, Telugu, English |
| Tele-sales executive | `tele4@creditpaisa.example` | Bengali, Odia, Hindi |

Sign in as `tele1@creditpaisa.example` to see the tele-sales desk from an executive's side, and as
`admin@creditpaisa.example` to see **Leads & team**, where leads are handed out.

**Change the password on the first real deployment.** Staff & roles → Reset password, or set
`SEED_DEMO_DATA=false` and create the real accounts.

## 3. The customer side

| | How |
| --- | --- |
| Guest | "Continue as guest" — no phone, the journey is kept on the device and merges on login |
| Phone | Any 10-digit number. In demo mode the OTP is always `123456` and nothing is sent |
| Email | Any address, same fixed code |
| Resume link | Drop-offs & reminders → send one; it opens on the exact question they left |
| Lender steps | Admin → an application → a lender → **Add the lender's links**; the customer sees them under Tracking |

With `OTP_DEV_MODE=false` and an SMS provider configured in Integrations, the same screens send a
real OTP instead.

## 4. The Android APK

The repository is ready to build; the build itself needs a machine with the Android toolchain or an
Expo account, which the development sandbox does not have. Two ways, both from `mobile/`:

### Expo's build service (no Android SDK needed)

```bash
npm install -g eas-cli
eas login                       # a free Expo account
eas build -p android --profile preview
```

`eas.json` already carries the `preview` profile, which produces an **APK** (not an AAB) for
internal distribution. EAS returns a download link when it finishes; that link is the file to share
with testers. Set the API it should talk to first — edit `EXPO_PUBLIC_API_URL` in `eas.json`'s
`preview` profile to your deployed API.

### On your own machine

Needs JDK 17 and the Android SDK (Android Studio installs both).

```bash
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
# android/app/build/outputs/apk/release/app-release.apk
```

For the Play Store use the `production` profile (`eas build -p android --profile production`),
which produces an AAB and auto-increments the version.

### What needs the APK and what does not

| | Web build | APK / development build |
| --- | --- | --- |
| The whole form journey, offers, lenders, tracking | Yes | Yes |
| Saathi chat, 11 languages, resume links | Yes | Yes |
| **Voice input** (speak your answers) | Browser speech only, not every phone | Yes — on-device speech recognition |
| Push notifications | No | Yes |
| Deep links from reminders (`creditpaisa://`) | No | Yes |

So the web build at `:8081` is the quickest way to put the app in someone's hands today, and the
APK is what you need to test the part that makes this app different — the voice journey.

## 5. Hosting it for testers

Smallest arrangement that works:

* **API** — the image in `backend/Dockerfile` on any container host, PostgreSQL behind it
  (`DATABASE_URL`), with `JWT_SECRET`, `SECRETS_KEY` and `POSTBACK_SECRET` set to real random
  values and `PUBLIC_BASE_URL` pointing at its own public address.
* **Console** — `admin/` built (`npm run build`) and served as static files. Put it behind the same
  domain as the API (`/api` proxied, as `admin/nginx.conf` does) or set `VITE_API_URL` at build
  time and add that origin to `CORS_ORIGINS`.
* **App (web)** — `npx expo export --platform web` with `EXPO_PUBLIC_API_URL` set, served as static
  files with a single-page fallback (`mobile/nginx.conf`).
* **APK** — hand the EAS link to testers, or put the file on the site and link it.

Before any of that carries a real customer, work through `docs/going-live.md`.
