# Resume Pro NC

New site for Resume Pro NC (resumepronc.com), Nancy Turner's resume, LinkedIn and cover letter
writing service. Built by Pixel & Tally as a case study; it replaces a Wix site. The full crawl of
the old site and the rebuild plan: https://claude.ai/artifact/DffaTexyFkzYNM6nd8AM2E

Rule from the rebuild: no feature of the old site may be lost. Look: clean and professional
(Blake, 2026-11-20), "the well-set page": the site is typeset like an excellent resume.

## Two storefronts, one Worker (Blake, 2026-12-14)

- resume-pro.com (and www.) is the same site under Brenda Burtch's name (Nancy's sister, no longer in the business):
  her name, photo (`public/brenda.jpg`), YouTube video, Jacksonville FL phone, Brenda@Resume-Pro.com. `src/lib/brand.ts`
  picks the brand from the host (`resume-pro.localhost:4321` locally) and `src/middleware.ts` renders the page inside it;
  `site` in `src/site.ts` is a Proxy that returns the `pro` overrides on that brand. Prices, hours, turnaround and PayPal
  (ncturner109@gmail.com) stay shared.
- Orders and messages from resume-pro.com go into Nancy's one dashboard with `brand: "pro"` (shown as "via resume-pro.com"),
  her notification subjects start with "[resume-pro.com]", and client emails for those orders are signed by Brenda with
  Reply-To her address. Nancy's Google review link is left out on them.
- Nancy's testimonials never show on resume-pro.com (`clientQuotes()` returns none): that would be fake reviews.
- `/admin` on resume-pro.com redirects to www.resumepronc.com (Settings under Brenda's brand would show her details).
  `/admin/send-link/` sends resumepronc.com links only, for now. `tests/brand.test.ts` covers all of this.
- December 2026 wording and the questionnaire-only order form show on resume-pro.com first (Blake, 2026-12-23): `refreshed()` in
  `src/lib/brand.ts` switches them. There `/order/` is "Questionnaire Form": services by name, no prices, total or checkout, and the
  confirmation email says nothing about payment. Nancy talks to the client, then clicks "Send payment link" on the order
  (`paymentLink` on the record; those orders get no automatic payment reminder). Once Blake approves, make `refreshed()` true for both and remove the old wording.

## Stack

- Astro 5 static site, Tailwind 4 (CSS-first tokens in `src/theme.css`), TypeScript strict.
- Cloudflare Workers free plan (`@astrojs/cloudflare`, `wrangler.jsonc`, entry `src/worker.ts`, headers in
  `public/_headers`; moved off Netlify 2026-11-21). Every page runs in the Worker (`output: "server"`, only `404`
  is prerendered; the sitemap's page list is built in `astro.config.mjs`) so Nancy's dashboard Settings show up right away. Env vars come from `process.env` (filled by `nodejs_compat`). They email Nancy through Resend (env: `RESEND_API_KEY`, `CONTACT_TO_EMAIL`,
  optional `CONTACT_FROM_EMAIL`). Validation lives in `src/lib/forms.ts`, emails in `src/lib/mail.ts`.
- Forms: order (services + questionnaire + resume upload, replaces PayPal buttons + BoomForm),
  free resume review (upload), contact with an optional free phone consultation picker
  (`src/lib/schedule.ts`, ported from Pixel & Tally; no database, Nancy confirms by reply).
- Nancy's dashboard (`/admin/`, server-rendered): password login (env `ADMIN_PASSWORD`, signed cookie,
  `src/lib/auth.ts`). Every order, message, call request and free review is saved to Workers KV
  (`STORE` binding, `src/lib/store.ts`; in-memory in local dev) as records in `src/lib/records.ts`. Order steps: waiting on
  payment, queued (paid, draft due `draftDays` business days later), writing, draft sent, delivered. Client emails
  (`src/lib/client-mail.ts`) are Nancy's own wording from her real emails, keep it: questionnaire received + payment
  link (automatic), Resume Information (inquiry reply, editable), Received Payment, Resume Draft, final Word + PDF
  with her ATS advice and `reviewRequestUrl`. Sent as text + simple HTML with her signature. Saving never blocks a form: the email to Nancy still has everything.
- Dashboard home is "Today" (`src/lib/desk.ts`): overdue and due drafts, unconfirmed calls, unanswered messages, unpaid orders,
  quiet drafts and a 30-day "how's the search going?" check-in, each with Call / Text / Open, plus this month's numbers.
  Clients tab and `/admin/clients/<email>/` join every order, message, file and note per email. Weekday 7 AM ET
  `src/morning-run.ts` (Cloudflare cron trigger in `wrangler.jsonc`, free) emails Nancy the Today list and sends ONE automatic payment reminder
  per order unpaid `autoPaymentReminderDays` (site.ts; 0 = off). Everything else to clients stays Nancy's click.
- Payment: "Check out" on the order form saves the order, then sends the client to PayPal for the exact total
  (`paypalEmail` in `src/site.ts`, ncturner109@gmail.com, Nancy's PayPal login), with the order id as `custom`. PayPal reports the payment to
  `/api/paypal-ipn` (`src/lib/paypal.ts`), which verifies it, marks the order paid and sends "Received Payment".
  After a phone call Nancy sends the order link from `/admin/send-link/` (email, or a one-tap text). Empty `paypalEmail` switches all copy to "I email an invoice".
- Order form questions and intake.md: `questionnaire` in `src/lib/forms.ts` drives the form, the server checks, Nancy's email and the
  dashboard. Everything is required except publications, community and volunteer activities, the resume upload and job posting
  links (Nancy, 2026-12-10); a required box that doesn't apply takes "N/A". Name is two boxes (`firstName`, `lastName`). Every order
  email carries `<First> <L> - intake.md` (`src/lib/intake.ts`): answers only, with email, phone, street, ZIP, links, passwords and
  the last name scrubbed (job posting links kept). The street address and other contact details go only in the email body.
  The form saves a draft in the visitor's browser (localStorage) and clears it after a successful order.
- Pickup for the Resume Helper (Nancy's laptop script, `prep.py inbox`): on each order, `src/lib/pickup.ts` keeps `<First> <L> - intake.md`,
  `- name.txt` and `- current resume.<ext>` under `pickup/<order id>/` in the same KV namespace (30-day auto-delete). The laptop uses
  `GET /api/pickup`, `GET` and `DELETE /api/pickup/file?id=...` with `Authorization: Bearer <PICKUP_TOKEN>` (Worker secret; 401 without
  it). Written before the dashboard save and the email, so it works even if either fails. Astro's `checkOrigin` is off and
  `src/lib/origin.ts` (in `src/middleware.ts`) applies the same cross-site form check to everything except `/api/pickup*` and `/api/paypal-ipn` (PayPal's payment notices), because a
  script sends no Origin header.
- Blog ("Career Tips"): Markdown in `src/content/blog/`. `public/_redirects` maps every old Wix URL
  (pages and all 40 `/single-post/` links) to the new pages; `tests/redirects.test.ts` checks them.
- Node 22. `npm run dev`, `npm run verify` (astro check + vitest + build). To run a build locally
  on Cloudflare's runtime: `npm run build && npx wrangler dev` (secrets in `.dev.vars`).

## Rules

- `npm run verify` must pass before every commit; CI runs the same thing.
- No em dashes in user-facing copy. `tests/no-em-dash.test.ts` enforces it.
- Never show fake reviews, stats or client names. Testimonials are the real ones from the old site.
- Leave unknown facts empty in `site.ts` rather than guessing; pages hide empty fields.
- Every form field gets a label, `autocomplete`, and an inline error; on failure, focus the
  first bad field and show a form-level message (`src/scripts/form.ts`).
- Colors and type come only from theme tokens, never raw hex.
- Prices live only in `src/site.ts`; `tests/site.test.ts` pins them. Update both together. Those are the starting
  values: Nancy's Settings (`/admin/settings/`, `src/lib/settings.ts`, KV `settings`) override prices, phones, email,
  form inbox (over `CONTACT_TO_EMAIL`), call hours, turnaround, PayPal and review links, morning email and her
  password (KV `settings:password`, over `ADMIN_PASSWORD`). `src/middleware.ts` lays them over site.ts each request,
  so copy that uses them must read them at render time (see the getters in `steps` and `faqs`).
- Voice: Nancy in first person ("I"). Plain, warm, professional. No all-caps shouting.
- Images still load from Wix (`static.wixstatic.com`). Copy them into `public/` before the Wix plan ends.
- Commit messages say what changed for the visitor, in plain English.
