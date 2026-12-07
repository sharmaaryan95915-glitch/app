"""Builds the Credit Paisa layout walkthrough: one self-contained HTML file with every screenshot embedded.

    python3 build_doc.py [webp-folder] [output.html]

The webp folder is what optimise.py writes: m-*.webp for the app, admin-*.webp for the console.
Defaults assume you are running it from docs/tools/ with the shots next to it in ./opt.
"""
import base64
import html
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
S = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / 'opt'
BRAND = HERE.parent.parent / 'brand'
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else HERE.parent / 'layout-walkthrough.html' 


def img(name: str) -> str:
    data = base64.b64encode((S / name).read_bytes()).decode()
    return f'data:image/webp;base64,{data}'


def png(path: pathlib.Path) -> str:
    return 'data:image/png;base64,' + base64.b64encode(path.read_bytes()).decode()


def phone(name: str, caption: str, note: str = '') -> str:
    return f'''<figure class="phone">
      <img src="{img('m-' + name + '.webp')}" alt="{html.escape(caption)}" loading="lazy">
      <figcaption><b>{caption}</b>{('<span>' + note + '</span>') if note else ''}</figcaption>
    </figure>'''


def wide(name: str, caption: str, note: str = '', tall: bool = False) -> str:
    return f'''<figure class="wide{' tall' if tall else ''}">
      <img src="{img('admin-' + name + '.webp')}" alt="{html.escape(caption)}" loading="lazy">
      <figcaption><b>{caption}</b>{('<span>' + note + '</span>') if note else ''}</figcaption>
    </figure>'''


def step(n: str, title: str, body: str, figures: str = '', cols: str = '') -> str:
    return f'''<section class="step">
      <div class="step-head"><span class="num">{n}</span><h3>{title}</h3></div>
      <div class="step-body">{body}</div>
      {f'<div class="figs {cols}">{figures}</div>' if figures else ''}
    </section>'''


CSS = '''
:root{
  /* Straight from the logo: the shield blue, the bar-chart green, the swoosh orange. */
  --ink:#00357f; --ink-2:#0a4a9e; --ink-soft:#e4eef9;
  --saffron:#f05000; --saffron-dark:#c23f00; --saffron-soft:#ffede3;
  --good:#178a0e; --good-soft:#e4f3e2; --warn:#8a5300; --warn-soft:#fff4e0;
  --critical:#c62828; --critical-soft:#fdecec;
  --text:#10243f; --muted:#55637a; --faint:#8694ab;
  --page:#f3f6fb; --line:#e2e9f3; --white:#fff;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--page);color:var(--text);
  font:16px/1.65 "Mukta",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  -webkit-font-smoothing:antialiased}
h1,h2,h3,h4{font-family:"Baloo 2","Mukta",system-ui,sans-serif;line-height:1.2;margin:0}
a{color:var(--ink);text-decoration:none}
a:hover{text-decoration:underline}
code{font:500 .88em ui-monospace,"SF Mono",Menlo,monospace;background:var(--ink-soft);
  color:var(--ink);padding:.1em .4em;border-radius:5px}
.wrap{max-width:1180px;margin:0 auto;padding:0 28px}

/* ---- cover ---- */
.cover{background:linear-gradient(160deg,#00357f 0%,#053f8f 55%,#0a4a9e 100%);color:#fff;padding:76px 0 64px}
.cover .wrap{display:grid;gap:30px}
.logo{display:flex;align-items:center;gap:13px}
.logo-mark{width:54px;height:54px;border-radius:15px;background:#fff;display:grid;place-items:center;padding:6px;flex:none}
.logo-mark img{display:block;width:100%;height:100%;object-fit:contain}
.logo b{font-family:"Baloo 2",sans-serif;font-size:25px;display:block;line-height:1.1}
.logo span{font-size:12.5px;letter-spacing:.15em;text-transform:uppercase;color:#b7cdec}
.cover h1{font-size:46px;max-width:17ch}
.cover p.lede{font-size:19px;color:#d2e1f4;max-width:62ch;margin:0}
.tagline{display:inline-block;justify-self:start;background:rgba(240,80,0,.28);border:1px solid rgba(255,138,82,.6);
  color:#ffdccb;padding:7px 15px;border-radius:999px;font-size:13.5px;font-weight:600}
.cover-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1px;background:rgba(255,255,255,.17);
  border-radius:14px;overflow:hidden;margin-top:6px}
.cover-facts div{background:#053f8f;padding:17px 19px}
.cover-facts b{display:block;font-family:"Baloo 2",sans-serif;font-size:27px;line-height:1.1}
.cover-facts span{font-size:12.5px;color:#b7cdec}

/* ---- contents ---- */
.toc{background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20}
.toc .wrap{display:flex;gap:7px;flex-wrap:wrap;padding-top:13px;padding-bottom:13px}
.toc a{font-size:13.5px;font-weight:600;color:var(--muted);padding:6px 12px;border-radius:999px;background:var(--page)}
.toc a:hover{background:var(--ink-soft);color:var(--ink);text-decoration:none}

/* ---- parts ---- */
.part{padding:58px 0 10px}
.part-head{border-left:4px solid var(--saffron);padding-left:17px;margin-bottom:10px}
.part-head .kicker{font-size:12.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--saffron-dark)}
.part-head h2{font-size:33px;color:var(--ink);margin-top:3px}
.part-head p{color:var(--muted);max-width:76ch;margin:9px 0 0;font-size:16.5px}

/* ---- steps ---- */
.step{background:#fff;border:1px solid var(--line);border-radius:16px;padding:26px 28px;margin:20px 0}
.step-head{display:flex;align-items:center;gap:13px;margin-bottom:11px}
.num{flex:none;width:31px;height:31px;border-radius:9px;background:var(--ink);color:#fff;display:grid;place-items:center;
  font-family:"Baloo 2",sans-serif;font-size:15px;font-weight:700}
.step-head h3{font-size:21px;color:var(--ink)}
.step-body{color:var(--text)}
.step-body>p,.step-body>ul{max-width:82ch}
.step-body p{margin:0 0 11px}
.step-body ul{margin:0 0 11px;padding-left:20px}
.step-body li{margin:.3em 0}
.step-body b{color:var(--ink)}

/* ---- figures ---- */
.figs{display:grid;gap:22px;margin-top:21px;grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
.figs.two{grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}
.figs.one{grid-template-columns:minmax(0,1fr);justify-items:center}
.figs.one figure{width:100%}
figure{margin:0}
figure img{display:block;width:100%;border-radius:11px;border:1px solid var(--line);background:#fff}
.phone{max-width:300px;margin-inline:auto}
.phone img{border-radius:17px;box-shadow:0 5px 20px rgba(0,53,127,.13)}
.phone figcaption{text-align:center}
.wide img{box-shadow:0 3px 14px rgba(0,53,127,.09)}
.wide.tall img{max-height:620px;object-fit:cover;object-position:top}
figcaption{font-size:13px;color:var(--muted);margin-top:9px;line-height:1.5}
figcaption b{display:block;color:var(--text);font-size:13.5px;font-weight:600}
figcaption span{display:block;margin-top:1px}

/* ---- callouts ---- */
.note{border-radius:12px;padding:15px 18px;margin:16px 0;font-size:15px;border:1px solid}
.note b{display:block;margin-bottom:3px}
.note.key{background:var(--saffron-soft);border-color:#ffcdb0;color:#8f2f00}
.note.ok{background:var(--good-soft);border-color:#bfdfbb;color:#0f6a0a}
.note.law{background:var(--ink-soft);border-color:#c3d8f1;color:#00357f}
.note.todo{background:var(--warn-soft);border-color:#f3dcae;color:var(--warn)}

/* ---- tables ---- */
table{width:100%;border-collapse:collapse;margin:16px 0;font-size:14.5px;background:#fff;
  border:1px solid var(--line);border-radius:12px;overflow:hidden}
th{text-align:left;background:#fafbfd;color:var(--muted);font-size:12.5px;text-transform:uppercase;
  letter-spacing:.06em;padding:10px 14px;border-bottom:1px solid var(--line);font-weight:700}
td{padding:11px 14px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}
td b{color:var(--ink)}

/* ---- nav-bar diagram ---- */
.tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:13px;margin:19px 0}
.tab{background:#fff;border:1px solid var(--line);border-radius:13px;padding:15px 17px}
.tab .ic{width:34px;height:34px;border-radius:10px;background:var(--ink-soft);color:var(--ink);display:grid;
  place-items:center;font-size:17px;margin-bottom:9px}
.tab b{display:block;color:var(--ink);font-size:15px}
.tab span{font-size:13.5px;color:var(--muted);line-height:1.5}
.tab.mid .ic{background:var(--saffron);color:#fff}

/* ---- flow ---- */
.flow{display:flex;flex-wrap:wrap;align-items:stretch;gap:9px;margin:19px 0}
.flow .node{background:#fff;border:1px solid var(--line);border-radius:11px;padding:11px 15px;font-size:14px;flex:1 1 128px}
.flow .node b{display:block;color:var(--ink);font-size:14.5px}
.flow .node span{color:var(--muted);font-size:12.5px}
.flow .node.hl{border-color:var(--saffron);background:var(--saffron-soft)}
.flow .arrow{align-self:center;color:var(--faint);font-size:17px}

footer{background:var(--ink);color:#b7cdec;padding:40px 0;margin-top:56px;font-size:14.5px}
footer b{color:#fff;font-family:"Baloo 2",sans-serif;font-size:17px}
footer a{color:#ffc4a3}
@media print{.toc{display:none}.step{break-inside:avoid}}
'''


def build() -> str:
    parts = []
    A = parts.append

    # ---------------------------------------------------------------- cover
    A(f'''<div class="cover"><div class="wrap">
      <div class="logo"><div class="logo-mark"><img src="{png(BRAND / 'logo-mark.png')}" alt="Credit Paisa"></div><div><b>Credit Paisa</b><span>Layout &amp; journey walkthrough</span></div></div>
      <h1>Every screen, in the order a customer meets it</h1>
      <p class="lede">A voice-first, multilingual loan marketplace for tier&nbsp;2 and tier&nbsp;3 India — and the console
      the Credit Paisa team runs it from. This walks the whole thing end to end: language, login, home, the navigation
      bar, the application, offers, and every admin screen behind them.</p>
      <span class="tagline">Built for Bharat · Think for India · Scale for Hindustan</span>
      <div class="cover-facts">
        <div><b>11</b><span>languages, voice and text</span></div>
        <div><b>3</b><span>ways to apply: voice, chat, form</span></div>
        <div><b>5</b><span>tabs, Bolo in the middle</span></div>
        <div><b>16</b><span>screens in the admin console</span></div>
        <div><b>7</b><span>staff roles</span></div>
      </div>
    </div></div>''')

    # ---------------------------------------------------------------- toc
    A('''<nav class="toc"><div class="wrap">
      <a href="#map">The three pieces</a>
      <a href="#entry">1 · Getting in</a>
      <a href="#home">2 · Home &amp; navigation bar</a>
      <a href="#apply">3 · Applying</a>
      <a href="#offers">4 · Offers &amp; the lender</a>
      <a href="#tabs">5 · The other tabs</a>
      <a href="#language">6 · Any language</a>
      <a href="#admin">7 · Admin console</a>
      <a href="#dropoff">8 · The drop-off loop</a>
      <a href="#rules">9 · Rules we built to</a>
      <a href="#launch">10 · Before launch</a>
    </div></nav>''')

    # ---------------------------------------------------------------- map
    A('''<div class="part" id="map"><div class="wrap">
      <div class="part-head"><div class="kicker">Orientation</div><h2>The three pieces</h2>
      <p>One codebase, three deployables. The phone app is what customers touch; the API holds every rule, so the app
      and the console can never disagree; the console is where staff work.</p></div>
      <div class="flow">
        <div class="node hl"><b>Mobile app</b><span>Expo / React Native · Android, iPhone, web</span></div>
        <div class="arrow">→</div>
        <div class="node"><b>API</b><span>FastAPI · eligibility, Saathi, reminders, audit</span></div>
        <div class="arrow">→</div>
        <div class="node"><b>Admin console</b><span>React + Vite · 16 screens, 7 roles</span></div>
        <div class="arrow">→</div>
        <div class="node"><b>Lenders</b><span>Tracked links out, postbacks back</span></div>
      </div>
      <div class="note key"><b>The one idea behind the design</b>
      A customer in Jaipur or Jalgaon should be able to finish a loan application by speaking, in their own language,
      on a cheap Android phone, without reading a single English word — and never lose their place if the call drops.
      Every layout choice below follows from that.</div>
    </div></div>''')

    # ---------------------------------------------------------------- 1 entry
    A('<div class="part" id="entry"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 1</div><h2>Getting in</h2>
      <p>Language before anything else, then a choice of how much to tell us. Nobody is asked for a phone number to
      look around.</p></div>''')

    A(step('1', 'Language comes first — before the login',
           '''<p>The very first screen, before any sign-in, is the language picker. Each language is written <b>in its own
           script</b> (हिन्दी, मराठी, ಕನ್ನಡ…) with its English name underneath, so the right row is recognisable even to
           someone who cannot read the others. The choice is saved on the device and carries into voice, text, reminders
           and the lender list.</p>
           <p>Eleven languages ship: English, Hindi, Marathi, Bengali, Telugu, Tamil, Gujarati, Kannada, Malayalam,
           Punjabi and Odia.</p>''',
           phone('01-language', 'Choose your language', 'Own script first, English name under it') +
           phone('02-welcome', 'What Credit Paisa does', 'Three plain promises, no jargon'),
           'two'))

    A(step('2', 'Three ways to sign in — including none at all',
           '''<p>The app opens with <b>“Continue as guest”</b> as the primary action. A guest can browse lenders, use the
           EMI calculator and start an application; a phone number is only needed when real offers are requested, because
           that is the first moment a lender needs to be told anything.</p>
           <ul>
             <li><b>Guest</b> — a device ID, nothing else. Everything is kept and merged if they sign in later.</li>
             <li><b>Phone</b> — a 10-digit Indian number and a 6-digit OTP.</li>
             <li><b>Email</b> — same OTP flow, for feature phones used by family or shared handsets.</li>
           </ul>
           <p>The OTP screen auto-advances between boxes, pastes a 6-digit code in one go, and shows the resend countdown
           as a number, not a spinner.</p>''',
           phone('03-login', 'Sign in', 'Guest is the primary button, not the fallback') +
           phone('04-otp', 'OTP', 'Six boxes, auto-advance, visible countdown'),
           'two'))
    A('</div></div>')

    # ---------------------------------------------------------------- 2 home
    A('<div class="part" id="home"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 2</div><h2>Home, and the navigation bar</h2>
      <p>The home screen answers one question — “what do I do now?” — and the bar at the bottom never changes under
      you.</p></div>''')

    A(step('3', 'Home: one big action, then everything else',
           '''<p>The top of home is a single saffron card: <b>“Talk to Saathi”</b>, with a microphone. It is the largest
           touch target on the screen because speaking is the intended path, not the alternative.</p>
           <p>Below it, in order: a resume card if an application is unfinished (with how far along it is), quick tiles
           for the EMI calculator and partner lenders, and a strip of trust signals — RBI-registered partners, no
           upfront fees, data shared only with consent.</p>
           <p>If a customer has an application in progress, the first card becomes <b>“Continue where you left off”</b>
           with the step name and a progress bar, so returning never means starting over.</p>''',
           phone('05-home', 'Home — nothing started yet', 'Voice is the biggest target on the screen') +
           phone('08-home-continue', 'Home — application in progress', 'Resume card takes the top slot'),
           'two'))

    A(step('4', 'The navigation bar: five tabs that never move',
           '''<p>The bar is fixed at the bottom, labelled in the chosen language, with icons big enough for a thumb on a
           5-inch screen. Five tabs, and the middle one is raised and saffron. It is labelled <b>Bolo</b> — “speak” in
           Hindi, <b>बोलो</b> in the Hindi UI — because an instruction in the customer's own language reads as an
           invitation in a way that a product name never does. It opens Saathi from anywhere in one tap, mid-form
           included.</p>''' +
           '''<div class="tabs">
             <div class="tab"><div class="ic">⌂</div><b>Home</b><span>Start or resume, calculator, lenders, trust strip</span></div>
             <div class="tab"><div class="ic">☰</div><b>My loans</b><span>Every application, its status and offers</span></div>
             <div class="tab mid"><div class="ic">🎙</div><b>Bolo</b><span>“Speak” — the Saathi voice assistant, raised and always one tap away</span></div>
             <div class="tab"><div class="ic">?</div><b>Help</b><span>Call, WhatsApp, FAQs, raise a complaint</span></div>
             <div class="tab"><div class="ic">◉</div><b>Profile</b><span>Language, consents, notifications, data export</span></div>
           </div>''' +
           '''<p>Tabs keep their own history, so leaving the form to check an EMI and coming back lands on the same
           question with the same answers.</p>''',
           phone('05-home-full', 'The full home screen', 'Bar fixed at the bottom, Saathi raised in the middle'),
           'one'))
    A('</div></div>')

    # ---------------------------------------------------------------- 3 apply
    A('<div class="part" id="apply"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 3</div><h2>Applying — by voice, by chat, or by form</h2>
      <p>Three ways in, one application underneath. A customer can switch at any point and keep every answer.</p></div>''')

    A(step('5', 'Saathi, the voice assistant — the reason this app exists',
           '''<p>Tapping <b>Bolo</b> opens a full-screen listening state: a large animated microphone, the question
           written in the chosen language above it, and the live transcript below so the customer can see they were
           heard correctly.</p>
           <p>Saathi asks one thing at a time, in order, and confirms what it understood before moving on. It handles
           real answers, not keywords — “mere paas kirana ki dukaan hai, teen saal se” fills work type, business type and
           years in work together.</p>
           <p>Every voice screen has <b>“Type instead”</b> in the corner. Noisy market, sleeping baby, a word the
           recogniser keeps missing — the keyboard is always one tap away and the answer lands in the same field.</p>''',
           phone('06-voice', 'Saathi listening', 'Question written above, transcript below') +
           phone('07-voice-typed', 'Typed instead', 'Same question, same field, no restart'),
           'two'))

    A(step('6', 'The form: four steps, grouped the way people think',
           '''<p>The form is the same application with a keyboard. Four steps, each a single screen with a progress bar
           and a back button that never loses data:</p>
           <ul>
             <li><b>Loan need</b> — purpose and amount. Purposes are shown as big tappable cards with icons (shop stock,
             equipment, crop, wedding, medical, education, home repair, vehicle), not a dropdown.</li>
             <li><b>About you</b> — name, age, PAN, pincode. The pincode fills city, state and tier itself, so nobody
             types their district name.</li>
             <li><b>Work &amp; income</b> — work type, business type, years, monthly income, how income arrives (bank,
             UPI, cash, mixed). Cash income is a first-class option, because for this market it usually is.</li>
             <li><b>Credit profile</b> — existing EMIs, bank account, credit history. “I don't know my credit score” is
             a valid answer and does not block anything.</li>
           </ul>
           <p>Every field validates as it is typed and explains the problem in words — “PAN looks like ABCDE1234F”, not
           “invalid format”. Those failures are counted and shown to staff, so a confusing question can be found and
           fixed.</p>''',
           phone('09-form-loan', 'Step 1 — Loan need', 'Purpose as cards, not a dropdown') +
           phone('10-form-personal', 'Step 2 — About you', 'Pincode fills city, state and tier') +
           phone('11-form-work', 'Step 3 — Work &amp; income', 'Cash income is a normal answer') +
           phone('12-form-credit', 'Step 4 — Credit profile', '“I don’t know” is allowed')))

    A(step('7', 'Review and consent — the compliance moment',
           '''<p>Before anything leaves the app, every answer is shown back in one list, each with an edit link. Under it,
           consent is <b>granular and separate</b>: sharing with lenders, a credit bureau check, WhatsApp messages,
           reminders, marketing. Each is its own switch, all off by default, each recorded with its timestamp and how it
           was given — tapped, or spoken.</p>''',
           phone('13-review', 'Review &amp; consent', 'Every answer editable; each consent its own switch'),
           'one'))
    A('</div></div>')

    # ---------------------------------------------------------------- 4 offers
    A('<div class="part" id="offers"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 4</div><h2>Offers, and going to the lender</h2>
      <p>The marketplace moment: who said yes, for how much, at what monthly cost.</p></div>''')

    A(step('8', 'The eligible lender list',
           '''<p>Each card carries the four things that decide the choice, in this order: <b>the lender's name and what
           kind of entity it is</b>, <b>the amount they will consider</b>, <b>the monthly EMI</b>, and the interest rate
           with the processing fee. EMI is in the biggest type after the amount, because that is the number people
           actually plan around.</p>
           <p>Offers are ranked by <b>what the loan costs the customer (APR)</b>, never by what a lender pays Credit
           Paisa. Lenders that did not match are not hidden either — “why some lenders didn't match” lists the reason in
           plain words (“needs 2+ years in the same work”), which turns a dead end into something a customer can act on
           next year.</p>''',
           phone('14-offers', 'Eligible lenders', 'Amount and EMI first; ranked by cost to the customer') +
           phone('15-offer-details', 'One offer in full', 'Total repayment, fee, tenure, the lender’s own terms'),
           'two'))

    A(step('9', 'Leaving for the lender — said out loud',
           '''<p>Tapping “Apply with this lender” does not jump straight out. An interstitial names the lender, says the
           application continues on the lender's own site under their terms, and repeats that <b>Credit Paisa never asks
           for a fee</b>. Only then does the tracked link open.</p>
           <p>That link carries a click ID, which is how the outcome finds its way back — either the lender's postback
           (applied / approved / disbursed / rejected) or the customer's own answer when the app asks a day later.</p>''',
           phone('16-leaving', 'Going to the lender', 'Who, under whose terms, and the no-fee warning') +
           phone('17-loans', 'My loans', 'Every application and where it got to'),
           'two'))
    A(step('10', 'After the hand-off: every lender, step by step',
           '''<p>Approval is not the end of the journey — it is the start of the part most customers abandon. A lender
           sends a KYC link, then a video KYC link, then an e-NACH mandate, then an agreement to sign, and often a
           document upload and a visit to the shop. Each lender uses its own tools and its own order, and most of them
           send these by SMS, where they are lost within a day.</p>
           <p>Credit Paisa keeps the whole list in one place. The home screen shows how many steps are waiting across
           all lenders; the application screen shows them <b>lender by lender</b>, each with a four-stop rail —
           <b>Opened → Applied → Approved → Money received</b> — and the steps that lender is still waiting for.</p>
           <p>Every link is tracked, so staff can see who opened what and who is stuck. A step with no link at all (an
           address verification visit, say) says so and tells the customer what will happen instead. “I've done this”
           lets the customer clear a step themselves; the lender's own postback clears it automatically where the
           lender has an API.</p>''',
           phone('20-home-steps', 'Home: what is pending', 'One count across every lender') +
           phone('21-tracker', 'Tracking with lenders', 'A rail per lender, and the steps it is waiting for'),
           'two'))
    A('''<div class="note key"><b>Why it is built both ways</b>
      Most NBFCs in this segment have no partner API for these links. So the default path is a human one: ops paste the
      links the lender sent into the lead in the console, and one message goes to the customer listing everything that
      is pending. A lender that does have an API posts the same rows itself, and nothing downstream can tell the
      difference.</div>''')
    A('</div></div>')

    # ---------------------------------------------------------------- 5 tabs
    A('<div class="part" id="tabs"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 5</div><h2>The other tabs</h2>
      <p>Help, Profile, and the tools that build trust before anyone commits.</p></div>''')

    A(step('11', 'Help, profile, and the tools',
           '''<p><b>Help</b> leads with a phone number and a WhatsApp button — for this market a human on the line beats a
           help centre — then FAQs, then raising a complaint. The grievance officer's name, email, phone and postal
           address are on this screen because the rules require them to be, and the 30-day escalation to the RBI
           Ombudsman is stated plainly.</p>
           <p><b>Profile</b> is where language, consents and notification choices live, each reversible, plus
           <b>“Download my data”</b> and <b>“Delete my account”</b> — both working, not placeholders.</p>
           <p><b>The EMI calculator</b> is open to guests, needs no sign-in, and uses a slider rather than a keypad.
           <b>Partner lenders</b> lists every regulated entity Credit Paisa works with and its registration number —
           the disclosure an LSP owes its customers, and the easiest trust-builder in the app.</p>''',
           phone('18-help', 'Help', 'Call and WhatsApp first; grievance officer in full') +
           phone('19-profile', 'Profile', 'Consents, language, export, delete') +
           phone('20-emi', 'EMI calculator', 'Slider, no sign-in, instant') +
           phone('21-lenders', 'Partner lenders', 'Every partner with its RBI registration')))

    A(step('12', 'Complaints and the chat that answers them',
           '''<p>A complaint is a form with a category, a reference number and a visible response-time promise.
           Complaints about an agent asking for money are auto-escalated to high priority.</p>
           <p>Saathi also answers in text. The same assistant, the same tools: it can fill the application, check status,
           calculate an EMI, or raise a ticket — and hand over to a person when it cannot help or the customer asks.
           When staff take over in the console, their replies appear in this same thread.</p>''',
           phone('22-notifications', 'Notifications', 'Reminders, offers, status updates') +
           phone('23-ticket-new', 'Raise a complaint', 'Category, reference number, response time') +
           phone('24-ticket', 'Complaint thread', 'Staff replies land here') +
           phone('25-chat', 'Saathi by text', 'Same assistant, same tools')))
    A('</div></div>')

    # ---------------------------------------------------------------- 6 language
    A('<div class="part" id="language"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 6</div><h2>The same app, in any language</h2>
      <p>Not a translation layer bolted on top — the language is chosen before login and carried through every screen,
      every voice turn, and every reminder.</p></div>''')
    A(step('13', 'Hindi, end to end',
           '''<p>Switching language re-renders the entire app, including Saathi's prompts, the form labels, the error
           messages, the offer cards and the SMS or WhatsApp reminder that arrives three days later. Numbers stay in
           Indian digit grouping — ₹2,50,000, not ₹250,000 — in every language.</p>''',
           phone('26-home-hi', 'Home in Hindi', 'Same layout, same hierarchy') +
           phone('27-voice-hi', 'Saathi in Hindi', 'Prompts, transcript and confirmations all translated'),
           'two'))
    A('''<div class="note todo"><b>One honest caveat</b>
      The nine non-English, non-Hindi translations were produced during development and have <b>not been reviewed by
      native speakers</b>. Financial words especially — “processing fee”, “tenure”, “disbursed” — should be checked by a
      speaker of each language before launch. The strings are in one file per language, so this is a review pass, not a
      rebuild.</div>''')
    A('</div></div>')

    # ---------------------------------------------------------------- 7 admin
    A('<div class="part" id="admin"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 7</div><h2>The admin console</h2>
      <p>Sixteen screens for the Credit Paisa team. Written for operations and support staff, not analysts: labels say
      what a thing is in plain words, and when a screen reports a problem it links to where it gets fixed.</p></div>''')

    A(step('14', 'Sign in, and the navigation rail',
           '''<p>Staff sign in with a work email and password. The left rail groups the screens the way the work is
           actually divided — <b>Monitor</b>, <b>Customers</b>, <b>Support</b>, <b>Partners</b>, <b>Admin</b> — and the
           two support entries carry live counts, so a chat waiting for a human is visible from any screen.</p>
           <p>A role only sees what it needs: a lender manager has no customer list, an analyst sees masked phone
           numbers. Permissions come from the server, so the menu and the API can never disagree.</p>''',
           wide('login', 'Staff sign-in', 'Demo accounts shown in development only'),
           'one'))

    A(step('15', 'Overview — what needs a person right now',
           '''<p>The top row is not vanity metrics; it is a worklist: customers stuck mid-application, chats waiting for
           a person, tickets past their response time, open complaints. Each tile is a link into the filtered list.</p>
           <p>Below that, the headline figure, the funnel from install to disbursal, daily activity, where customers
           stop, how they apply, and which languages they use. Every chart has a legend and a <b>Table</b> toggle, so no
           number depends on hovering.</p>''',
           wide('overview', 'Overview', 'Worklist first, then the funnel and the breakdowns'),
           'one'))

    A(step('16', 'Applications and the single application view',
           '''<p>The list filters by status, step, channel, language and purpose, and every filter lives in the URL — a
           filtered view can be pasted to a colleague and survives a refresh.</p>
           <p>Opening one shows the whole story in order: every answer with missing ones flagged, the offers generated,
           which lenders did not match and why, every click out to a lender, and a timeline of what happened when —
           including whether each answer was spoken or typed. The right column holds the customer, reminder controls
           with the resume link, staff notes, and links to their chats and tickets.</p>''',
           wide('applications', 'Applications', 'Filters in the URL; progress and channel at a glance') +
           wide('app-detail', 'One application, end to end', 'Answers, offers, rejections with reasons, full timeline', tall=True),
           'two'))

    A(step('17', 'Drop-offs &amp; reminders — the screen this product needs most',
           '''<p>Everyone who stopped part-way: where they stopped, how long they have been idle, whether we can reach
           them at all, and which field threw an error just before they left. The charts above show which step loses most
           people and which questions cause the most failed answers — the fastest route to a fix.</p>
           <p>Reminders run automatically on a schedule set in Settings, and staff can send one by hand from here. During
           quiet hours the button is disabled and says why, rather than failing silently.</p>''',
           wide('dropoffs', 'Drop-offs &amp; reminders', 'Who stopped, where, whether we can reach them', tall=True),
           'one'))

    A(step('18', 'Tele-sales — the lead queue and the desk',
           '''<p>A reminder reaches some people; a phone call reaches the rest. When a customer who signed in with OTP
           stops at <b>20%, 30% or 50%</b> of the journey, a lead is raised automatically and handed to a tele-sales
           executive. Nobody picks from a shared pool, and nobody is buried: the engine goes by who is available, then
           the two caps the business set — no more than <b>100 leads a day</b> each, and nothing new while they are
           already sitting on <b>10 leads they have not called</b> — then language, then whoever is least loaded.</p>
           <p><b>My calls</b> is the executive's whole working day on one screen: their status, today's counts, the
           queue in call order with callbacks due at the top, the customer's number as a tap-to-dial link, what the
           customer was applying for and where they stopped, and the outcome buttons. Picking an outcome decides what
           happens next by itself — “Asked to call back” wants a time, “No answer” retries in four hours, “Language
           problem” hands the lead to someone who speaks it, and five unanswered tries close it and leave the rest to
           the reminders.</p>
           <p><b>Leads &amp; team</b> is the supervisor's half: who is on shift, what each person is holding against
           their caps, a warning when leads are waiting and nobody is free, and every lead with its history. Going
           offline returns anything an executive had not yet called to the queue, so no lead sits in a logged-out
           person's list all day.</p>''',
           wide('mycalls', 'My calls', "The executive's queue, the number to dial, and the outcome", tall=True) +
           wide('leads', 'Leads &amp; team', 'Who is on shift, and what each is holding against their caps', tall=True),
           'two'))
    A(step('19', 'Customers, chats and complaints',
           '''<p><b>Customers</b> shows one person completely: their applications, devices, where they came from, each
           consent with its timestamp, their tickets and their chats — with block and unblock, and a prominent notice if
           they have asked for deletion.</p>
           <p><b>Saathi live chats</b> defaults to the “Needs a person” tab. The thread shows the customer, the
           assistant, and what tools it called — so staff can see exactly what was saved before they take over. Taking
           over, replying and handing back are three buttons; the customer sees the replies in the same thread in the
           app.</p>
           <p><b>Queries &amp; complaints</b> tracks response-time targets per category (complaints 24 h, grievances
           72 h), separates internal notes from customer replies, and shows the compliance obligation on the ticket
           itself.</p>''',
           wide('customers', 'Customers') +
           wide('customer-detail', 'One customer', 'Applications, devices, consents, deletion requests', tall=True) +
           wide('conversations', 'Saathi live chats', 'Escalated first; tool calls visible', tall=True) +
           wide('tickets', 'Queries &amp; complaints', 'Response-time targets per category', tall=True),
           'two'))

    A(step('20', 'Lenders &amp; links — where your partners go',
           '''<p>Every lender with its terms, its eligibility rules, its tracked link and its results. The <b>Live</b>
           switch pauses a lender without deleting the history. <b>Test a profile</b> runs a sample customer through
           every rule and shows who matched, who did not and exactly which rule failed — the fastest way to check a new
           partner before it goes live.</p>
           <p><b>Import CSV</b> takes a partner list in bulk: only <code>name</code> and <code>utm_url</code> are
           required, a dry run reports every row before anything is written, and re-importing updates by slug so the CSV
           stays the source of truth.</p>''',
           wide('lenders', 'Lenders &amp; links', 'Rules, tracked links and results per partner', tall=True),
           'one'))

    A(step('21', 'Messages, downloads, staff, audit and settings',
           '''<p><b>Messages sent</b> is the outbox for every push, WhatsApp, SMS and email, with delivery and open rates
           per channel. OTP bodies are stored masked.</p>
           <p><b>Downloads</b> produces the CSVs for reporting, lender reconciliation and regulatory returns — masked for
           roles without permission to see personal data, and every download recorded.</p>
           <p><b>Staff &amp; roles</b> shows the full permission matrix, so who-can-do-what is a fact on screen rather
           than tribal knowledge. <b>Audit log</b> records sign-ins, views of personal data, downloads, lender and
           setting changes, replies and reminders — with before and after values.</p>
           <p><b>Settings</b> holds the support contacts and grievance officer shown in the app, the reminder schedule
           and quiet hours, whether Saathi uses Claude or the built-in rules engine, and an in-app notice banner.</p>''',
           wide('notifications', 'Messages sent') +
           wide('exports', 'Downloads') +
           wide('staff', 'Staff &amp; roles', 'The permission matrix, on screen', tall=True) +
           wide('telecalling-modal', 'Tele-calling settings', 'Languages, leads a day, uncalled at a time') +
           wide('audit', 'Audit log') +
           wide('settings', 'Settings', 'Contacts, grievance officer, reminders, Saathi, banner', tall=True),
           'two'))
    A(step('22', 'Integrations — every outside service, with an off switch',
           '''<p>SMS, WhatsApp, email, push, PAN and Aadhaar verification, bank-account checks and, later, the credit
           bureaus: each is a row here with its provider, its keys and a switch. Keys are typed once and never shown
           again — they are encrypted before they are stored and the field is write-only afterwards.</p>
           <p>The switch is the point of the screen. When a provider has an outage, ops turn it <b>off</b> and the
           product carries on: the journey never blocks on a service that is down, the messages that would have gone
           through it queue or fall back to another channel, and nothing has to be deployed. A provider that starts
           failing on its own is tripped automatically after five errors and comes back after ten minutes, so a bad
           night does not need anyone awake.</p>
           <p><b>Send a test</b> on each row proves the keys before a customer depends on them, and every call is
           logged with its status and duration.</p>''',
           wide('integrations', 'Integrations', 'A provider, its keys, a switch and a test button', tall=True),
           'one'))
    A('</div></div>')

    # ---------------------------------------------------------------- 8 dropoff
    A('<div class="part" id="dropoff"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 8</div><h2>The drop-off loop</h2>
      <p>What happens when someone puts the phone down mid-application — the loop that turns an abandoned form into a
      disbursal.</p></div>''')
    A('''<div class="flow">
        <div class="node"><b>Stops at step 3</b><span>Last activity recorded</span></div><div class="arrow">→</div>
        <div class="node hl"><b>30 min</b><span>First reminder, their language</span></div><div class="arrow">→</div>
        <div class="node hl"><b>1 day</b><span>Second</span></div><div class="arrow">→</div>
        <div class="node hl"><b>3 days</b><span>Third</span></div><div class="arrow">→</div>
        <div class="node"><b>Taps the link</b><span>Opens on the same question</span></div><div class="arrow">→</div>
        <div class="node"><b>Finishes</b><span>Offers</span></div>
      </div>
      <div class="step"><div class="step-body">
      <p>Each reminder carries a <b>resume link</b> that opens the app on the exact step they left, with every answer
      still there. On a new device the link asks for an OTP first, so a forwarded message cannot expose someone's
      application.</p>
      <p>The schedule, the channels, quiet hours and the expiry are all set in Settings — not in code. Reminders are
      never sent during quiet hours, never to someone who turned them off, and never to an unreachable customer. Staff
      can pause reminders for one application without affecting anyone else, and every reminder is logged in the outbox
      with whether the link was opened.</p>
      </div></div>''')
    A('</div></div>')

    # ---------------------------------------------------------------- 9 rules
    A('<div class="part" id="rules"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 9</div><h2>The rules this was built to</h2>
      <p>India's digital lending rules shape the product, not just the legal page. These are the places you can see them
      in the layout.</p></div>''')
    A('''<table>
      <tr><th>Requirement</th><th>Where it shows up</th></tr>
      <tr><td><b>Name the lenders</b><br>An LSP must disclose the regulated entities behind the loans</td>
          <td>“Partner lenders” on the home screen, open to guests, with each partner's registration number; the same
          list is served publicly by the API</td></tr>
      <tr><td><b>Key facts before commitment</b><br>Rate, fee, tenure and total repayment, not just EMI</td>
          <td>Offer detail screen shows APR, processing fee, tenure and total repayment; the list is ranked by cost to
          the customer, never by payout</td></tr>
      <tr><td><b>Explicit, granular, revocable consent</b></td>
          <td>Separate switches on the review screen, each timestamped with the method (tapped or spoken); all
          revocable in Profile; shown to staff on the customer record</td></tr>
      <tr><td><b>Grievance redressal</b><br>A named officer and a published escalation path</td>
          <td>Help tab carries the officer's name, email, phone and postal address, and states the 30-day escalation to
          the RBI Ombudsman; the details are edited in Settings, not hardcoded</td></tr>
      <tr><td><b>Data rights</b></td>
          <td>“Download my data” and “Delete my account” in Profile, both working; deletion requests surface on the
          customer record in the console</td></tr>
      <tr><td><b>No hidden fees</b></td>
          <td>Stated on the interstitial before every lender redirect, and complaints mentioning fees are auto-escalated
          to high priority</td></tr>
      <tr><td><b>Auditability</b></td>
          <td>Every staff action — sign-ins, views of personal data, downloads, lender and setting changes, replies,
          reminders — written to an append-only audit log with before and after values</td></tr>
    </table>
    <div class="note law"><b>Not legal advice</b>
    This reflects how the product was built against the publicly stated requirements. Have your compliance counsel
    review the flows, the consent wording and the grievance process before launch, and confirm the lender agreements
    match what the app tells customers.</div>''')
    A('</div></div>')

    # ---------------------------------------------------------------- 10 launch
    A('<div class="part" id="launch"><div class="wrap">')
    A('''<div class="part-head"><div class="kicker">Part 10</div><h2>Before this goes live</h2>
      <p>What is real, and what is waiting on you.</p></div>''')
    A('''<div class="note todo"><b>1 · Your lender UTM links — the one thing I could not do</b>
    You mentioned pasting the lender links, but they did not come through in the message, so the app ships with
    <b>12 fictional lenders, each marked “(Demo)”</b>, pointing at <code>example.com</code>. They exist so every screen
    has something to show. To put your real partners in: <b>Admin → Lenders &amp; links → Import CSV</b>. Only two
    columns are required, <code>name</code> and <code>utm_url</code>; “Download template” gives the full list, “Check
    file” dry-runs it. Put <code>{click_id}</code> in the URL where the partner expects our tracking ID. Then pause or
    delete the demo rows.</div>''')
    A('''<table>
      <tr><th>Before launch</th><th>Why</th></tr>
      <tr><td><b>Import real lenders, remove the demo ones</b></td><td>Offers are only as real as the partner list</td></tr>
      <tr><td><b>Set <code>SEED_DEMO_DATA=false</code> and create real staff</b></td><td>The demo logins are development-only and must not reach production</td></tr>
      <tr><td><b>Fill in Settings</b></td><td>Support number, WhatsApp, and the grievance officer's real name and address — customers see these</td></tr>
      <tr><td><b>Have the 9 regional translations reviewed</b></td><td>Financial vocabulary especially; one file per language</td></tr>
      <tr><td><b>Connect the providers</b></td><td>SMS (needs DLT-approved templates), WhatsApp Cloud API, SMTP, push. All are console-logging stubs until configured.</td></tr>
      <tr><td><b>Build the app with a development build</b></td><td>On-device speech recognition needs a native module, so Expo Go is not enough; push needs an EAS project ID</td></tr>
      <tr><td><b>Move to PostgreSQL and set real secrets</b></td><td>SQLite is the development default; <code>JWT_SECRET</code> and <code>POSTBACK_SECRET</code> must be changed</td></tr>
    </table>
    <div class="note ok"><b>What is already real</b>
    The eligibility engine, EMI and APR maths, the resume-link loop with OTP protection on new devices, consent
    recording, the audit log, role-based access with PII masking, lender postbacks, CSV import/export, the ticket system
    with response-time targets, and the Saathi assistant — which runs on Claude when an API key is present and falls
    back to a built-in rules engine, in all 11 languages, when it is not.</div>''')
    A('</div></div>')

    A('''<footer><div class="wrap">
      <b>Credit Paisa</b>
      <p>Built for Bharat · Think for India · Scale for Hindustan<br>
      Walkthrough generated from the running application — every screenshot above is the real app and the real console,
      not a mockup.</p>
    </div></footer>''')

    body = '\n'.join(parts)
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Credit Paisa — layout &amp; journey walkthrough</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;700&family=Mukta:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>{CSS}</style>
</head>
<body>
{body}
</body>
</html>'''


OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(build())
print('wrote', OUT, OUT.stat().st_size // 1024, 'KB')
