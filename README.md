# Pliny

Slow-mail mathematics. A correspondent writes to you every few days; you think in between. A Fedoruk product, at **https://pliny.fedoruk.ca**.

Plain HTML, CSS and JavaScript on GitHub Pages (no build step). Accounts, letters and the scheduler live in the **Cicero** Supabase project: people sign in to Pliny with their Cicero account.

## What's here

```
index.html          Landing page
desk.html           The writing desk: sign in with Cicero, set up, read letters, write back, enclose photos
collection.html     A correspondence printed as a bound collection (print or save as PDF)
privacy.html        Privacy note
assets/css/pliny.css     Brand styles (aubergine #2E1630, off-white #E8DCCB, Cinzel + EB Garamond)
assets/js/config.js      Supabase URL and publishable key (safe to publish; row-level security protects letters)
assets/js/desk.js        The desk app
assets/img, assets/fonts Logo files and self-hosted Cinzel (OFL)
supabase/pliny.sql       Tables (all prefixed pliny_), row-level security, functions, photo bucket, schedule
supabase/seed_topics.sql The three correspondences: opening letters and Pliny's private notes
supabase/functions/pliny-postman/index.ts   The postman (Edge Function)
```

## How a letter moves

1. **Begin.** `pliny_start()` opens a correspondence and delivers Pliny's opening letter at once.
2. **Write back.** `pliny_send()` saves the student's letter. It only accepts one when Pliny's last letter has arrived, so the exchange stays one letter at a time.
3. **Postman.** Every 15 minutes `pg_cron` calls the `pliny-postman` Edge Function. It has Claude write Pliny's reply to any waiting letter and dates it to arrive **two to four days later at about 8 a.m. Toronto time**. Row-level security hides a reply until that time.
4. **Arrival.** When the time passes, the postman emails "A letter has arrived" through Resend. After nine quiet days it sends one "Still thinking?" note.

Pliny's voice and rules (never gives answers or proofs, follows the student's reasoning, one question per letter) are in the system prompt in `pliny-postman/index.ts`. Each correspondence's private destination and hints are the `notes` column in `seed_topics.sql`.

## Setup checklist

- **Edge Function secrets** (Supabase → Edge Functions → Secrets, Cicero project): `ANTHROPIC_API_KEY`, `RESEND_API_KEY`. Optional: `PLINY_FROM` (default `Pliny <pliny@notify.fedoruk.ca>`, the notify.fedoruk.ca domain is already verified in Resend), `PLINY_MODEL` (default `claude-sonnet-5-5`), `PLINY_DELAY_MINUTES` (testing only: replies arrive after this many minutes instead of days; delete it for real use).
- **GitHub Pages:** Settings → Pages → Deploy from branch `main`, folder `/`. Custom domain `pliny.fedoruk.ca` (the `CNAME` file sets it), then tick Enforce HTTPS.
- **DNS:** a `CNAME` record for `pliny` pointing to `fedorukben.github.io`.
- **Sign-in codes:** Pliny uses Cicero's email sign-in with a typed code. Cicero's Supabase email template must include the code (`{{ .Token }}`).

## Adding a correspondence

Add a row to `seed_topics.sql` (slug, title, subject, blurb, opening letter with `{name}`, private notes, sort) and run it in the SQL editor. It appears on the desk at once; also add a card to `index.html`.
