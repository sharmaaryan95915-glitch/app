# Compliance

Credit Paisa is a **Lending Service Provider (LSP)** and a digital lending platform: it introduces customers to
regulated lenders and never lends on its own book. In India that makes the **RBI Digital Lending Directions** the
document that shapes the product — not just its legal page.

**Primary source:** Reserve Bank of India, *Digital Lending Directions, 2025* —
<https://rbi.org.in/scripts/NotificationUser.aspx?Id=12848&Mode=0>

> **This is not legal advice.** It records how the software was built against the publicly stated requirements. Have
> your compliance counsel review the flows, the consent wording and the grievance process before launch, and confirm
> your lender agreements match what the app tells customers.

## Requirement → where it lives

### Disclose the lenders

An LSP must name the regulated entities behind the loans, not present itself as the lender.

- **Partner lenders** screen in the app, reachable from home without signing in, listing every active partner with its
  entity type and RBI registration number
- The same list is served publicly at `GET /api/v1/lenders` and on the `/legal/partners` page
- Each offer card names the lender; the redirect interstitial names it again before leaving the app
- Settings holds the company identity shown throughout; it is edited, not hardcoded

### Key facts before commitment

Rate, fees, tenure and total repayment — not just a monthly figure.

- Offer detail shows the indicative rate, processing fee, tenure, EMI, **APR** and **total repayment**
- The rate is labelled **indicative**, because the lender's own underwriting sets the final number
- Offers are ranked by **APR, the cost to the customer**. `payout_per_lead` is stored for reconciliation and is
  excluded from every sort — this is the directions' "unbiased manner" requirement, and the Lenders screen states it
  under the table so staff cannot quietly change it

### Explicit, granular, revocable consent

- Six separate consents — share with lenders, bureau check, WhatsApp, reminders, marketing, processing — each its own
  switch, all **off by default**
- Each stored with its timestamp and the **method**: tapped, or spoken (a voice consent records what was said)
- All revocable from Profile; the full consent history is on the customer record in the console
- Nothing is sent to a lender before `share_with_lenders` is given

### Grievance redressal

- The **Help** tab carries the grievance officer's name, email, phone and postal address, and states the **30-day**
  escalation to the RBI Ombudsman
- Those details are a Setting, edited in the console, so they can be kept current without a release
- Complaints become tickets with a response-time target per category — complaint 24 h, grievance 72 h, lender issue
  48 h, data privacy 72 h — and overdue ones surface on the Overview
- Complaints mentioning upfront fees are auto-escalated to high priority, because that pattern is how fraud reaches
  customers in this market

### Data rights

- **Download my data** and **Delete my account** in Profile, both working
- A deletion request is recorded and shown prominently on the customer record for staff to action
- PII is stripped from analytics events on the way in; OTP bodies are stored masked
- Roles without the `pii` permission see `98XXXXXX10` everywhere, downloads included

### No hidden fees

- Stated on the redirect interstitial every time: Credit Paisa never charges the customer a fee
- Repeated on the home screen's trust strip and in the FAQs

### Auditability

Every staff action is written to an append-only audit log with actor, timestamp, IP and before/after values:
sign-ins and failed sign-ins, views of personal data, downloads, lender changes, setting changes, replies, takeovers,
reminders, and customer blocks.

## Things to settle before launch

- **SMS templates need DLT registration.** Transactional SMS in India must use templates registered on the DLT
  platform. The MSG91 adapter takes template IDs; register the OTP and resume-link templates first.
- **WhatsApp needs approved templates and opt-in.** Business-initiated messages use the WhatsApp Cloud API's approved
  templates, and the app records the customer's WhatsApp consent separately.
- **Lender agreements.** Confirm each partner is a regulated entity, that the registration number shown is correct,
  and that the agreement permits the disclosures the app makes.
- **Data localisation.** Customer data must stay in India. The database, backups and logs need to live in an Indian
  region, and third-party processors chosen accordingly.
- **Review the translations.** Consent wording is the text that most needs a native speaker's eye.
