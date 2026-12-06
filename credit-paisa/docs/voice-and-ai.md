# Voice, languages and Saathi

The product's premise is that someone should be able to get a loan offer by **speaking**, in their own language, on a
cheap Android phone. Everything here follows from that.

## The eleven languages

English, Hindi, Marathi, Bengali, Telugu, Tamil, Gujarati, Kannada, Malayalam, Punjabi, Odia.

The language is chosen **before login**, on the first screen, written in its own script with the English name beneath
it. It is stored on the device and on the customer record, and it decides the UI strings, the speech recogniser's
locale, the voice Saathi speaks with, and the language of every reminder sent days later. Amounts use Indian digit
grouping (₹2,50,000) in every language.

Strings live in `mobile/src/i18n/` — one file per language — and server-side strings (reminders, Saathi's rule-based
replies, resume pages) in `backend/app/i18n.py`.

> **Review needed before launch.** The nine languages other than English and Hindi were produced during development
> and have not been checked by native speakers. Financial vocabulary in particular — *processing fee*, *tenure*,
> *disbursed*, *EMI* — should be reviewed by a speaker of each language.

## Speech: on the device first

| Direction | Default | Fallback |
| --- | --- | --- |
| Speech → text | `expo-speech-recognition`, on-device, no audio leaves the phone | Sarvam AI STT on the server, if `SARVAM_API_KEY` is set |
| Text → speech | `expo-speech`, on-device | Sarvam AI TTS on the server |

On-device recognition is the default because it is free, works on a weak connection, and keeps a customer's voice off
our servers entirely. The server fallback exists for phones whose recogniser does not support the chosen language.

Two practical consequences:

- **Speech recognition needs a development build.** It is a native module, so Expo Go cannot run it. `npx expo run:android` or an EAS build.
- **The Sarvam adapter is written but unverified.** `docs.sarvam.ai` was unreachable from the build environment, so the
  request and response shapes in `backend/app/services/voice.py` come from the documentation as it stood, not from a
  live call. Check it against their current API before enabling it, or drop it — the app works on device-only speech.

Every voice screen has **"Type instead"**. A noisy market, a sleeping baby, a word the recogniser will not hear: the
keyboard is always one tap away, and the typed answer lands in the same field. This is not a degraded path; roughly a
third of demo journeys mix the two.

## Saathi, the assistant

Saathi is one assistant reachable two ways — the **Bolo** tab (voice) and the chat screen (text) — and it can complete
an application end to end. It runs on Claude when credentials are configured, and on a built-in rules engine when they
are not. Both speak all eleven languages.

### Its tools

Saathi does not "fill a form" by generating text. It calls tools, and each tool writes through the same journey
service the form uses, with the same validation:

| Tool | What it does |
| --- | --- |
| `save_details` | Writes one or more answers to the application; rejects anything invalid and says why |
| `record_consent` | Records a consent with its timestamp and whether it was spoken or tapped |
| `find_offers` | Runs eligibility and returns matching lenders |
| `get_application_status` | Where this application stands |
| `create_support_ticket` | Raises a query or complaint from the conversation |
| `calculate_emi` | Monthly payment for an amount, rate and tenure |

Each call is stored on the conversation with its input and result, so staff can see in the console exactly what was
saved before taking over.

### How the request is built

`backend/app/services/agent.py` uses the Messages API directly rather than a managed agent runtime, because the
assistant has to write into our own database inside our own transaction, in the same request that serves the customer.
Managed agents would have put a sandbox between Saathi and the application row for no benefit here.

- **Model**: `ANTHROPIC_MODEL`, default `claude-opus-5-5`
- **Thinking**: adaptive, with `prefix_mismatch_behavior: "drop_block"` so a conversation survives an edited history
- **Effort**: `ANTHROPIC_EFFORT`, default `low` — voice turns must come back fast
- **Fallbacks**: enabled by default (`ANTHROPIC_FALLBACKS`), so an overloaded model does not end a customer's journey
- **Caching**: the system prompt and tool definitions are cached, which is most of each request's input tokens
- **Refusals**: a `refusal` stop reason is caught and falls through to the rules engine rather than surfacing an error

### When Claude is not available

Any failure — no API key, rate limit, timeout, refusal, or the switch turned off in Settings — falls back to the
rules engine (`backend/app/services/nlu.py`): a deterministic slot-filler that asks one question at a time and parses
answers with patterns per language. Less fluent, fully functional. The console's Settings screen says which engine is
actually answering, and the conversation records it per turn, so a drop in quality is visible rather than mysterious.

### Handover to a person

Saathi escalates when the customer asks for a human, when it cannot help, or when the conversation turns unhappy. The
chat appears in **Saathi live chats** under "Needs a person", staff take over, and their replies appear in the same
thread in the app. Handing back to Saathi restores the context it already had.

## Setting up credentials

On a developer machine:

```bash
ant auth login          # or set ANTHROPIC_API_KEY
```

If Claude Code warns that its own `/login` is expiring or has ended, run `/login` **first** — otherwise Claude Code
may switch to this sign-in without asking, which sends the conversation to the Console organization and bills it there.

In production, set `ANTHROPIC_API_KEY` in the environment. With no credentials the app still runs; Saathi just uses
the rules engine, and the Settings screen says so.
