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

1. **Begin.** The desk offers the next three problems by number, a box to jump to any number, "Let Pliny choose", and the full list. `pliny_start(number)` opens the correspondence and delivers the opening letter at once.
2. **Write back.** `pliny_send()` saves the student's letter (one at a time) and fixes the arrival time from their chosen post: **leisurely** about five days, **regular** about three, **brisk** the next day. Leisurely and regular arrive about 8 a.m. Toronto time; nothing arrives sooner than about 24 hours.
3. **Recall window.** For three hours the letter sits in the outbox, and `pliny_recall()` hands it back for revision (with any express stamp refunded).
4. **Express stamps.** Each correspondence has three, dealt from the 40-stamp Pliny Post issue in `assets/js/stamps.js` (always the same three for a thread). Hovering, focusing or tapping one opens the full stamp. One stamp brings the next reply in about a day, either ticked when sending or affixed later with `pliny_express()`.
5. **Stuck?** If the student ticks "I'm stuck", a short postcard with one nudge is due the next morning. The full letter still comes on schedule. (No postcard when the letter itself is due within a day.)
6. **Postman.** Every 15 minutes `pg_cron` calls the `pliny-postman` Edge Function. Once the recall window closes it has Claude write any postcard, then the letter, dated for the arrival time already set. Row-level security hides both until then.
7. **In transit.** The desk shows the journey: in your outbox, at Pliny's desk, sealed, on the road to you, with the expected arrival date.
8. **Arrival.** The postman emails when a letter or postcard arrives, and sends one "Still thinking?" note after nine quiet days.

Pliny's voice and rules are in the system prompt in `pliny-postman/index.ts`. The schema is `supabase/pliny.sql` followed by `supabase/pliny_v2.sql`.

## Limits, reports and the postmaster's desk

- **Limits:** each person can send `letters_per_day` letters a day (default 6), and at most `new_members_per_day` new desks open each day (default 40). Both are enforced in the database.
- **Spending ceiling:** the postman logs the tokens and estimated cost of every letter in `pliny_usage`. When the month's estimate reaches `monthly_budget_usd` (default $25), it stops writing (letters wait) and emails `admin_email` once. Prices per million tokens are settings too; check them against Anthropic's current pricing.
- **Reports:** every letter from Pliny has "Something wrong with this letter?". Reports are emailed to the admin and listed on `/admin.html`.
- **Postmaster's desk (`/admin.html`):** for accounts in `pliny_admins`. Shows activity and spending, reports and failed letters; can read only reported or failed correspondences (with the private notes), have Pliny rewrite its latest letter, withdraw an older one, retry a failed one, pause the postman and change every limit.

## Plans (from Cicero)

Pliny reads each person's Cicero plan (`auth.users.raw_app_meta_data.plan`, written by Cicero's Stripe billing). Teaching is the same on every plan.

| | Starter | Pro | Ultra |
|---|---|---|---|
| Correspondences open at once | 1 | 3 | 4 |
| Express stamps per correspondence | 2 | 3 | 4 |
| Brisk post | | yes | yes |
| Stamp odds | standard | standard | better (scarce, rare, very rare) |

Postcards, three photos per letter, recall and the album are for everyone. Limits live in `pliny_plan_limits()`; upgrades link to Cicero's pricing page.

## Personal marks

On first sign-in each member picks one of eight traced coin faces (`assets/img/faces/`) and a ground colour (Pompeian red, lapis, verdigris, ochre, slate or umber; never aubergine, which is Pliny's). The pair is stored in `pliny_members.avatar_face` / `avatar_bg` (`supabase/pliny_v6_avatars.sql`) and shows beside their name and as the seal on their letters. Members who joined earlier are asked once. It can be changed in Settings. The faces carry no names.

## Sharing a problem

"Share this problem" on the desk makes a link (`/problem.html?i=CODE`) that shows the problem and the sender's first name. "Begin" sends the friend to the desk with that number ready to start. `pliny_invites` counts how often each link is opened and begun.

## The 150 problems

Problems are numbered N° 1 to N° 150 and deliberately not labelled by subject. `problems/PROBLEMS.md` lists the numbers, titles and blurbs. The opening letters and **private notes (destinations, answers, hints)** live only in the `pliny_topics` table, never in this public repo: browsers can read every column of that table except `notes`. Keep the full source (Ben has it as `Pliny-150-Problems.md`) somewhere private.

**Testing quickly:** run `insert into pliny_config values ('test_minutes', '5');` in the SQL editor. Letters then arrive about 5 minutes after sending, the recall window is 2 minutes and postcards come after 3. Delete that row for real timing.

## Setup checklist

- **Edge Function secrets** (Supabase → Edge Functions → Secrets, Cicero project): `ANTHROPIC_API_KEY`, `RESEND_API_KEY`. Optional: `PLINY_FROM` (default `Pliny <pliny@notify.fedoruk.ca>`, the notify.fedoruk.ca domain is already verified in Resend), `PLINY_MODEL` (default `claude-sonnet-5-5`). For fast testing see `pliny_config` above.
- **GitHub Pages:** Settings → Pages → Deploy from branch `main`, folder `/`. Custom domain `pliny.fedoruk.ca` (the `CNAME` file sets it), then tick Enforce HTTPS.
- **DNS:** a `CNAME` record for `pliny` pointing to `fedorukben.github.io`.
- **Sign-in codes:** Pliny uses Cicero's email sign-in with a typed code. Cicero's Supabase email template must include the code (`{{ .Token }}`).

## Adding a problem

Insert a row into `pliny_topics` with the next `number` (and `sort` equal to it), a slug, title, blurb, opening letter (with `{name}` where the person's name goes) and private notes. It appears on the desk at once.
