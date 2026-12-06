# Eligibility, offers and the lender loop

How a customer's answers become a list of lenders, and how the outcome finds its way back.

## The rules a lender can set

Every lender carries a `criteria` object. All keys are optional; an absent key means the lender does not care about
that dimension. They are edited in **Lenders & links → Edit**, or set from a CSV column of the same name.

| Key | Meaning |
| --- | --- |
| `min_age`, `max_age` | Applicant age |
| `min_monthly_income` | Rupees per month |
| `employment_types` | e.g. `business_owner`, `salaried`, `farmer`, `gig_worker`, `self_employed` |
| `min_work_years` | Years in the current work |
| `min_credit_band` | `750_plus` / `700_749` / `650_699` / `below_650` |
| `allow_new_to_credit` | Accept someone with no credit history. **Default true** — only an explicit `false` rejects them |
| `allow_defaults` | Accept a past default. Default false |
| `states`, `excluded_pincode_prefixes` | Where the lender operates. Empty `states` means all India |
| `city_tiers` | e.g. `[2, 3]` |
| `requires_gst`, `requires_udyam` | Business registration |
| `min_land_acres`, `min_annual_turnover` | Farm and business loans |
| `genders` | For women-only programmes |
| `requires_bank_account` | Default **true** |
| `max_foir` | Share of income that may already go to EMIs. Default `0.5` |

Two defaults are worth repeating because they decide a lot of matches: `allow_new_to_credit` is **true** unless you
say otherwise (a first-time borrower is the normal case in this market), and `max_foir` is **0.5** unless you say
otherwise.

## Running the match

Every active lender is evaluated. Eligible ones get an indicative offer; the rest get **reason codes**, which is what
lets the app show "why some lenders didn't match" in plain words and lets staff see which rule is costing them
volume.

An offer carries the amount the lender would consider, the tenure, the estimated rate, the processing fee, the
monthly EMI and the APR. The rate is estimated from the lender's band and the applicant's risk; it is labelled
**indicative** in the app, because the lender's own underwriting decides the final number.

### Ranking

Offers are sorted by **APR — the true cost to the customer** — and never by `payout_per_lead`. That is not a
preference; the RBI Digital Lending Directions require offers to be presented in an unbiased manner, and a payout-
ranked list is the thing they exist to prevent. The customer can re-sort by EMI or by amount; payout is not an option
in any of them, and the Lenders screen states this under the table.

## The tracked link

Each lender has a `utm_url`. Put a placeholder where the partner expects our tracking ID:

| Placeholder | Replaced with |
| --- | --- |
| `{click_id}` | The click ID (this is the one that matters) |
| `{sub_id}` | Same value, for partners who call it that |
| `{application_ref}` | The application reference, e.g. `CP2612010101` |
| `{amount}` | The offer amount |

If none is present, the server appends `cp_click_id` itself, so a link pasted straight from a partner's dashboard
still tracks. Defaults of `utm_source=creditpaisa`, `utm_medium=app` and `utm_campaign=<slug>` are added when absent.

Every redirect writes a `lender_clicks` row before the browser opens, so a click is recorded even if the customer
never comes back.

## Getting the outcome back

Two routes, and the console shows which one reported each outcome:

**1. The lender's postback** — the reliable one:

```
POST /api/v1/postback/<lender-slug>?secret=<secret>&click_id=<id>&status=applied|approved|disbursed|rejected&amount=<rupees>
```

The secret is per lender, shown on the lender's Edit drawer. Every postback is written to the audit log.

**2. The customer's own answer** — the fallback. A day after a redirect the app asks "did you apply with X?", and
later "what did they say?". Marked as reported by the customer, never mixed up with a lender's confirmation.

Reconcile the two with **Downloads → Lender clicks & outcomes**, which has the click ID, the status and who reported
it.

## Importing your partners

**Lenders & links → Import CSV.** Only `name` and `utm_url` are required. Everything else falls back to a default,
and any `criteria` key above can be a column. List values use `|` as the separator (`business_owner|salaried`,
`2|3`).

- **Download template** gives every column with an example row.
- **Check file** does a dry run and reports each row — created, updated, or the exact error — before anything is written.
- Re-importing updates by slug, so the CSV can stay your source of truth.
- **Export CSV** produces the same shape, so round-tripping works.

After importing, use **Test a profile**: enter a sample customer and see which lenders matched, which did not and
exactly which rule failed. It is the fastest way to catch a criteria typo before a real customer meets it.
