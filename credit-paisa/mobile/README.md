# Credit Paisa mobile app

The customer app for Credit Paisa, built with Expo (SDK 58), React Native and Expo Router. Customers can apply by speaking in their own language, by chatting, or by filling a short form. The app shows matched RBI-regulated lenders with the eligible amount, the expected EMI and a tracked link to apply.

It talks to the API in `../backend`. Start that first.

## Run it

```bash
# 1. API (separate terminal)
cd credit-paisa/backend && .venv/bin/uvicorn app.main:app --reload --port 8000

# 2. App
cd credit-paisa/mobile
npm install
npm start            # then press a (Android), i (iOS) or w (web)
```

In dev mode the customer OTP is `123456`, and the OTP screen shows it as a tappable hint. No SMS is sent.

### Pointing the app at the API

| Where the app runs | API URL used |
| --- | --- |
| Simulator, emulator, or a phone on the same Wi-Fi (dev) | port 8000 on the machine running the Expo dev server, found automatically |
| Web (dev) | port 8000 on the host that served the page |
| Staging / production builds | set `EXPO_PUBLIC_API_URL=https://api.example.in` at build time |

### Voice needs a development build

Listening uses `expo-speech-recognition` (Android SpeechRecognizer, iOS SFSpeechRecognizer, Chrome Web Speech). It is a native module, so it does not run in Expo Go:

```bash
npx expo prebuild          # or: eas build --profile development
npx expo run:android       # or: npx expo run:ios
```

In Expo Go, and on phones with no recognizer for the chosen language, the app falls back in this order:

1. If the server has speech configured (`SARVAM_API_KEY` in the backend), the app records the answer and sends it to `/api/v1/voice/stt`.
2. If not, Saathi switches to typing. It still speaks its questions with the phone's text-to-speech voice and offers tap-to-answer chips.

The web build uses the browser's Web Speech API where it exists (Chrome, Edge, Safari). Other browsers fall back to typing.

### Push notifications

Resume-journey reminders and offer updates can arrive as push notifications. Push needs an EAS project id:

```bash
eas init        # writes expo.extra.eas.projectId into app.json
```

Until then, push registration is skipped. SMS, WhatsApp and email reminders from the backend still work. The app asks for notification permission only after the customer has started an application, never on first launch.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Expo dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (`eslint-config-expo`) |
| `npm run export:web` | static web build into `dist/` |
| `npm run doctor` | `expo-doctor` dependency checks |

## Screens

```
Language → Welcome → Login (phone OTP · email OTP · guest) → OTP
   └── Tabs:  Home  ·  My Loans  ·  [ Bolo ]  ·  Help  ·  Profile
                                       │
                                       └── Saathi voice screen (/voice)
```

| Route | Screen |
| --- | --- |
| `/language` | Pick one of 11 languages (shown first on a fresh install, also reachable from Profile) |
| `/welcome` | Greeting in several languages, three promises (speak in your language, compare RBI-regulated lenders, free and safe), who it is for |
| `/login`, `/otp` | Phone or email OTP, or continue as guest. A guest can link a phone later and keeps their progress |
| `/home` | Greeting, "Continue your application" card, the big speak button, loan purpose tiles, EMI calculator, partner lenders, safety tips |
| `/loans` | Every application with progress, offers, the lenders the customer was sent to and what happened with each |
| `/voice` | Saathi voice conversation: mic button, live transcript, tap-to-answer chips, progress bar, hands-free mode |
| `/chat` | The same assistant as text chat, with dictation |
| `/apply/[step]` | Form journey: loan → personal → work → credit → review (consent) |
| `/offers/[appId]` | Matched lenders sorted by cost, EMI or amount. Each offer shows APR, fees, time to money and a key-facts link. Lenders that did not match are listed with the reason |
| `/application/[id]` | One application: status, lender redirects, details, help |
| `/resume/[token]` | Opens from a reminder link. Asks for OTP if the link was opened on a new device |
| `/help`, `/tickets/new`, `/tickets/[id]` | Talk to Saathi, raise a request, request thread with replies from staff, FAQ, grievance officer |
| `/profile` | Name, language, hands-free, reminder and WhatsApp consent, download my data, delete account, logout |
| `/emi` | EMI calculator with principal / interest split |
| `/lenders`, `/notifications` | Partner lenders (with RBI registration) and the reminder inbox |

## Code map

```
src/
  app/            routes (Expo Router)
  components/     ui.tsx (design system), SaathiConversation, MicButton, OfferCard, FormFields, StatusSheet, TabBar, Logo
  i18n/           English + Hindi strings and 9 more languages (field labels, options, Saathi prompts)
  lib/            api client, zustand store, voice (STT/TTS), push, analytics, journey config, formatters, theme
```

- **Design system.** Navy `#0B2A6F` and saffron `#FF7A1A`, with Baloo 2 for headings and Mukta for body text. Both fonts cover Devanagari. Body text is 16, buttons are 56 tall, and small icons get extra touch area.
- **State.** One zustand store (`lib/store.ts`) holds the session, customer, language, active application and hands-free setting. Tokens are kept in SecureStore on phones and in localStorage on the web.
- **Analytics.** `lib/analytics.ts` batches app events (installs, screen views, taps) to `/api/v1/events`. The admin dashboard uses them for the drop-off funnel.
- **Compliance.** Offers show the regulated lender's name, APR and fees. They are ranked by APR, and lenders that did not match are listed. Consent checkboxes are unticked by default. The app never asks for OTPs or fees on a lender's behalf, and a fraud warning appears before every redirect.

## Before release

- Replace the demo lenders: the admin dashboard has a Lenders page with CSV import.
- Have a native speaker review each of the 9 regional languages (`src/i18n/`).
- Set `EXPO_PUBLIC_API_URL`, run `eas init`, and fill `ios.bundleIdentifier` / `android.package` (now `in.creditpaisa.app`) with your registered ids.
- Set `PUBLIC_BASE_URL` in the backend so the privacy, terms and partner pages linked from Profile resolve, and have their text reviewed by counsel.
