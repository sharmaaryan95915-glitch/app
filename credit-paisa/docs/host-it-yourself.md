# Put it on your server, and get the APK

Written for someone who can log in to a server and copy a command, not for a
developer. Follow it top to bottom. Nothing here needs you to read any code.

By the end you will have:

* the **staff console** on `https://admin.yourdomain.com`, which you log in to
  and click around;
* the **customer app** on `https://app.yourdomain.com`, which opens in any
  phone browser;
* an **APK file** you can install on real Android phones to test the voice
  journey.

Total time: about **30 minutes of work**, plus waiting for the first build.

---

## What you need before you start

| | |
| --- | --- |
| A server | Ubuntu 22.04 or 24.04, **2 CPU, 4 GB RAM, 40 GB disk**. Any provider — DigitalOcean, Hetzner, AWS Lightsail, an Indian host like E2E or Hostinger VPS. About ₹1,000–1,500 a month. |
| A domain name | Any one you own, e.g. `creditpaisa.in`. You will use three names under it. |
| The project files | Either the `.zip` sent to you, or the GitHub repository. |
| An Expo account | Free, from <https://expo.dev>. Only for the APK, in Step 7. |

> **4 GB of RAM matters.** The first build compiles the customer app, and on a
> 2 GB server it runs out of memory and stops. If 4 GB is not possible, add swap
> first: `sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`

---

## Step 1 — Point three names at your server

Do this first, because DNS takes a few minutes to spread.

Find your server's **public IP address** — your hosting provider shows it on the
server's page. It looks like `203.0.113.45`.

Now go to wherever you bought your domain (GoDaddy, Namecheap, BigRock,
Cloudflare…), open its **DNS settings**, and add three **A records**:

| Type | Name | Value |
| --- | --- | --- |
| A | `app` | your server's IP |
| A | `admin` | your server's IP |
| A | `api` | your server's IP |

That gives you `app.yourdomain.com`, `admin.yourdomain.com` and
`api.yourdomain.com`.

> If your provider shows a field called **TTL**, set it to the lowest value
> offered. If it asks for the full name instead of just `app`, type
> `app.yourdomain.com`.

**Check it worked.** On your own computer, open a terminal and run:

```bash
ping app.yourdomain.com
```

It should show your server's IP. If it says "unknown host", wait five minutes
and try again. Do not go on until all three names answer with the right IP.

---

## Step 2 — Log in to the server

From your computer:

```bash
ssh root@203.0.113.45          # your server's IP
```

Everything from here on is typed **on the server**.

---

## Step 3 — Install Docker

One command. It works on Ubuntu and Debian:

```bash
curl -fsSL https://get.docker.com | sudo sh
```

Wait for it to finish. Then check:

```bash
docker --version
```

If you are logged in as a user other than `root`, also run
`sudo usermod -aG docker $USER`, then log out and back in.

---

## Step 4 — Open the firewall

The server must accept web traffic on ports 80 and 443:

```bash
sudo ufw allow 22
sudo ufw allow 80
sudo ufw allow 443
sudo ufw --force enable
```

> Some providers (AWS, Oracle, Azure) have a **second** firewall in their own
> control panel — a "security group" or "network rules". Open 80 and 443 there
> too, or nothing will reach the server.

---

## Step 5 — Put the project on the server

**If you have the zip file**, upload it from your own computer — run this on
*your computer*, not on the server:

```bash
scp credit-paisa.zip root@203.0.113.45:/opt/
```

Then back on the server:

```bash
sudo apt-get update && sudo apt-get install -y unzip
cd /opt && unzip credit-paisa.zip && cd credit-paisa
```

**Or clone it from GitHub**, on the server:

```bash
sudo apt-get update && sudo apt-get install -y git
cd /opt && git clone <your repository URL> credit-paisa && cd credit-paisa
```

Either way you should now be inside `/opt/credit-paisa`, and `ls` should list
`backend`, `mobile`, `admin`, `docs`, `deploy.sh`.

---

## Step 6 — Run one command

```bash
./deploy.sh
```

It asks four questions:

```
Customer app address  (e.g. app.creditpaisa.in)   : app.yourdomain.com
Staff console address (e.g. admin.creditpaisa.in) : admin.yourdomain.com
API address           (e.g. api.creditpaisa.in)   : api.yourdomain.com
Your email (for the HTTPS certificate notices)    : you@yourdomain.com
```

Type the names **without** `https://` and without a slash.

Then it builds everything. **The first build takes 5 to 10 minutes** — it is
compiling the app and the console. You will see a lot of output; that is normal.
When it finishes it prints your three addresses and the login.

That is the whole deployment. There is no step 6b.

> **What it just did:** set up a PostgreSQL database, generated your secret
> keys, started the API, both front ends and a web server that obtains free
> HTTPS certificates by itself. The keys are saved in `/opt/credit-paisa/.env` —
> **keep a copy of that file somewhere safe.** If you lose it you lose the keys
> that unlock any API credentials you later save in the console.

---

## Step 7 — Log in and look around

Open `https://admin.yourdomain.com` in a browser.

> The very first visit takes a few seconds while the HTTPS certificate is
> fetched. If the browser warns about the certificate, your DNS from Step 1 is
> probably not pointing here yet.

### Every login

All demo staff use the password **`Demo@12345`**.

| What you want to see | Sign in as |
| --- | --- |
| **Everything** — start here | `admin@creditpaisa.example` |
| Operations: applications, drop-offs, reminders, leads | `ops@creditpaisa.example` |
| Lender partnerships: lenders, rules, UTM links | `lenders@creditpaisa.example` |
| Support: complaints and live chat | `support@creditpaisa.example` |
| Reports only, phone numbers masked | `analyst@creditpaisa.example` |
| **A tele-caller's own screen** | `tele1@creditpaisa.example` |
| Tele-callers in other languages | `tele2@`, `tele3@`, `tele4@creditpaisa.example` |

For the customer app at `https://app.yourdomain.com`: any 10-digit mobile
number works, and the OTP is always **`123456`** while demo mode is on. Nothing
is actually sent by SMS.

### A 15-minute tour, in order

1. **Overview** — the top row is a worklist, not vanity numbers. Click a tile.
2. **Applications** → open any one. Scroll the whole page: the customer's
   answers, the lenders that matched, the lenders that did **not** match and
   exactly which rule failed, the lender journey links, and a full timeline.
3. **Drop-offs & reminders** — everyone who stopped part-way and where. Send a
   reminder by hand and watch it appear in **Messages sent**.
4. **My calls** — sign out, sign in as `tele1@creditpaisa.example`. This is what
   a tele-sales executive sees all day: their queue, the number to dial, and the
   outcome buttons. Log a call and watch the lead change.
5. **Leads & team** — back as `admin@`. Who is on shift, what each person holds
   against their caps, and the button that hands out waiting leads.
6. **Lenders & links** — open a lender, then **Test a profile**: it runs a
   sample customer through every rule and shows who matched and why.
7. **Integrations** — every outside service with an on/off switch. This is where
   you will paste the SMS, WhatsApp and PAN keys when you buy them.
8. **Staff & roles** — the permission table, in plain words.

`docs/layout-walkthrough.html` walks all of this with screenshots — open it in
any browser, no server needed.

---

## Step 8 — Build the APK

The build happens on Expo's servers, so there is **no Android Studio to
install**. You can run this on the same server.

**First, install Node** (once):

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

**Then build**, from inside the project:

```bash
cd /opt/credit-paisa/mobile
./build-apk.sh https://api.yourdomain.com
```

Use your real API address — that is what the app on the phone will talk to.

It will:

1. ask you to sign in to Expo (create a free account at <https://expo.dev>
   first if you have none);
2. ask whether to create a project for this app — **say yes**;
3. ask whether to generate an Android keystore — **say yes**. Expo keeps it and
   signs every future build with it, so your updates install over the old one;
4. upload the project and build it. **This takes 10 to 20 minutes.** You can
   close the terminal; the build carries on and appears at
   <https://expo.dev> under your account.

When it finishes it prints a **download link**.

---

## Step 9 — Install it on a phone

1. Open the download link **on the Android phone**, in Chrome.
2. It downloads a `.apk` file. Tap it.
3. Android asks to allow "Install unknown apps" for Chrome — allow it. This is
   normal for any app not from the Play Store.
4. Install, open, pick a language, and sign in with any 10-digit number. The OTP
   is `123456`.

Share the same link with anyone you want testing — it works on any Android
phone, no Play Store, no developer account.

### What to try on a real phone

| | |
| --- | --- |
| **Voice** | Tap the orange **Bolo** button and answer out loud in Hindi. This is the thing the web version cannot do, and the reason to build the APK at all. |
| **Switch language** | Profile → Language → Marathi. The whole app changes, including Saathi. |
| **Stop halfway** | Fill three questions, then close the app. Within the hour you will see the application appear under **Drop-offs** in the console, and a lead for it under **Leads & team**. |
| **Finish and pick a lender** | Then, in the console, open that application → **Lender journey** → paste a KYC link → **Remind the customer**. It appears on the phone under Tracking within seconds. |

---

## Step 10 — Before a real customer uses it

While demo mode is on, the app is a demo: fictional lenders, a fixed OTP, and
~190 synthetic customers. Before anyone real touches it:

```bash
cd /opt/credit-paisa
nano .env
```

Change these two lines:

```
SEED_DEMO_DATA=false
OTP_DEV_MODE=false
```

Save (`Ctrl+O`, Enter, `Ctrl+X`), then:

```bash
./deploy.sh
```

Then, in the console: **Staff & roles** → add your real team and reset the demo
password; **Lenders & links** → import your real partners; **Integrations** →
paste your SMS provider's keys so OTPs actually send; **Settings** → your real
support number and grievance officer.

`docs/going-live.md` is the full list, including what is still a stub.

---

## Everyday commands

All from `/opt/credit-paisa`:

```bash
./deploy.sh                                               # update after a change
docker compose -f docker-compose.prod.yml ps              # what is running
docker compose -f docker-compose.prod.yml logs -f backend # watch the API
docker compose -f docker-compose.prod.yml restart backend # restart one piece
docker compose -f docker-compose.prod.yml down            # stop everything
```

**Back up the database** (do this weekly):

```bash
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U creditpaisa creditpaisa | gzip > ~/creditpaisa-$(date +%F).sql.gz
```

Keep `/opt/credit-paisa/.env` with those backups. A database without that file
cannot be fully restored.

---

## When something goes wrong

| What you see | What it means | What to do |
| --- | --- | --- |
| Browser: "site can't be reached" | DNS or the firewall | `ping app.yourdomain.com` — if the IP is wrong, fix the A record. If right, re-check Step 4, including your provider's own firewall panel. |
| Browser: certificate warning | The certificate could not be issued | Almost always DNS not pointing here yet, or port 80 closed. Caddy needs port 80 open to get a certificate. `docker compose -f docker-compose.prod.yml logs caddy` says why. |
| The build stops with "killed" | Out of memory | Add swap (see the note under "What you need") and run `./deploy.sh` again. |
| Console loads but says "Could not reach Credit Paisa" | The API is not answering | `docker compose -f docker-compose.prod.yml logs backend` |
| `deploy.sh: permission denied` | The file is not executable | `chmod +x deploy.sh` |
| The APK installs but says it cannot connect | The APK was built with the wrong API address | Open `https://api.yourdomain.com` in a browser — it must answer. Then rebuild: `./build-apk.sh https://api.yourdomain.com` |
| You are locked out of the console | — | `docker compose -f docker-compose.prod.yml exec backend python manage.py reset-password you@yourdomain.com` prints a new password. |

When you ask for help, the single most useful thing to send is the output of:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=50 backend caddy
```

---

## Managing staff accounts from the server

If you ever cannot get into the console, these work from `/opt/credit-paisa`
without a browser:

```bash
C="docker compose -f docker-compose.prod.yml exec backend python manage.py"

$C staff                                              # list every account
$C reset-password you@yourdomain.com                  # prints a new password
$C add-staff "Your Name" you@yourdomain.com super_admin   # a real admin account
```

Roles: `super_admin`, `admin`, `ops_manager`, `lender_manager`, `support_agent`,
`analyst`, `telecaller`.
