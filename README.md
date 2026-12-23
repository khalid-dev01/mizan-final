# MIZAN — Money, in balance

MIZAN is a bilingual (English / Arabic, RTL + LTR) Next.js PWA for a private
personal wallet and shared housing expenses. It covers:

- **Personal wallet** — multi-currency transactions, budgets and charts.
- **Shared spaces** — household bills with fair ceiling-to-0.1 rounding, a fixed
  base currency per space, receipts, two-step settlements, private expenses and
  an immutable audit trail.
- **Mizan Plus** — manual plan activation (MTN MoMo / local transfer / WhatsApp)
  with server-enforced Free limits. No payment gateway and no payment webhook.

## Tech stack

- Next.js 15 App Router, React 19, TypeScript, Tailwind CSS
- Supabase (Postgres, RLS, Auth, Storage, Realtime) via `@supabase/ssr`
- Web Push (`web-push`) with a custom service worker (`public/sw.js`)
- jsPDF for print-ready PDF statements
- Vitest for unit tests

## Security & privacy highlights

- RLS is the only access path: owner-only wallet, member-only spaces.
- Private shared expenses/settlements and their receipts are filtered in RLS,
  triggers and `get_workspace()` (`can_view_expense`, `can_view_settlement`,
  `can_view_receipt`).
- `pin_hash` is never returned by `my_profile()` or `get_workspace()`. PIN checks
  run server-side (scrypt, rate limited in Postgres).
- Expenses and settlements are never hard-deleted; edits keep the previous
  version in the audit trail.
- Plan fields (`profiles.plan`, `profiles.plan_expires_at`) are protected by a
  trigger and column grants: authenticated/anon clients cannot self-upgrade.
- Only `service_role` / SQL Editor can activate Plus through `grant_plus_plan()`.
- Free tier keeps existing spaces readable/editable after expiry or for legacy
  accounts with more than one space; it only blocks creating another space.

## Environment variables

Copy `.env.example` to `.env.local` and fill in. With Supabase values empty the
app runs a fully local demo workspace (no backend).

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Cloud | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Cloud | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server routes | Admin routes (PIN, push, account delete, cron). Never expose to the browser |
| `NEXT_PUBLIC_SUPABASE_RECEIPTS_BUCKET` | No | Private receipts bucket name (default `receipts`) |
| `NEXT_PUBLIC_FX_ENDPOINT` | No | FX endpoint (default Frankfurter). Non-ECB currencies such as SDG, EGP, RWF and SAR fall back to seeded estimates |
| `NEXT_PUBLIC_APP_URL` | Production | Public origin for metadata and OAuth redirects |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | No | Support email fallback |
| `NEXT_PUBLIC_SUPPORT_WHATSAPP` | No | Support WhatsApp (digits with country code). Wins over email |
| `NEXT_PUBLIC_MOMO_NUMBER` | No | Manual MTN MoMo number for Mizan Plus. Blank = guide users to Support |
| `NEXT_PUBLIC_LOCAL_TRANSFER_INFO` | No | Manual local transfer details. Blank = guide users to Support |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Push | Web Push public key |
| `VAPID_PRIVATE_KEY` | Push | Web Push private key (server only) |
| `VAPID_SUBJECT` | Push | `mailto:` or `https:` contact |
| `CRON_SECRET` | Cron | Bearer secret for `/api/cron/alerts` |

Generate Web Push keys once and keep them:

```bash
npx web-push generate-vapid-keys
```

## SQL setup

All files live in `supabase/` and are idempotent (safe to run again), except the
enum note below for existing databases.

### Fresh database (run top to bottom in Supabase SQL Editor)

1. `supabase/schema.sql`
2. `supabase/group_admin_policies.sql`
3. `supabase/group_alerts.sql`
4. `supabase/fix_alerts.sql`
5. `supabase/security_hardening.sql`
6. `supabase/pin_security.sql`
7. `supabase/pin_hash_protection.sql` — removes `pin_hash` from `my_profile()`, keeps `pin_enabled`
8. `supabase/p0_migrations.sql` — `get_workspace()`
9. `supabase/p1_migrations.sql` — `settlement.cancelled` audit action + sender cancel
10. `supabase/partial_settlement.sql`
11. `supabase/private_expenses.sql` — supersedes `settlements_before_write()`, rebuilds `get_workspace()` with private filters
12. `supabase/push_subscriptions.sql`
13. `supabase/settlement_quick_confirm.sql`
14. `supabase/operational_cleanup.sql` — cleanup indexes used by the alerts cron
15. `supabase/mizan_plus_manual.sql` — plan columns, anti-tampering, `upgrade_requests`, `grant_plus_plan()`, `my_profile()` with plan fields, Free space limit in `create_space()` (with per-user lock), direct `groups` INSERT revoked
16. `supabase/custom_shares.sql` — optional split metadata (`share_mode`, `share_note`, `share_input`, `expense_shares.share_count`), deterministic custom split helpers/triggers, and rebuilt `get_workspace()` with the new columns (private filters unchanged)

### Existing database (already running MIZAN)

1. Confirm `supabase/pin_hash_protection.sql` has been applied (`my_profile()` must not return `pin_hash`).
2. Confirm `supabase/private_expenses.sql` has been applied (private expense filters, `settlements_before_write()`, `get_workspace()`).
3. Run `supabase/operational_cleanup.sql` if not applied yet.
4. Re-run `supabase/mizan_plus_manual.sql` (includes the hardened trigger, `groups` INSERT guard, and the `create_space()` per-user lock).
5. Run `supabase/custom_shares.sql` last.

Notes:

- Production already has the `audit_action` value `'settlement.cancelled'`. Do
  not modify or re-add enum values.
- `mizan_plus_manual.sql` does **not** touch `settlements_before_write()`,
  `audit_action` or private-expense filtering.
- `custom_shares.sql` keeps `expense_shares.amount` as the ledger source of truth
  and adds optional split metadata only. It rebuilds `get_workspace()` with the
  new columns but keeps every `can_view_expense()` / `can_view_settlement()`
  filter, and does not touch `settlements_before_write()` or `audit_action`.
- `mizan_plus_manual.sql` drops and recreates `my_profile()` because its return
  columns change. `get_workspace()` embeds `to_jsonb(my_profile())`, so it picks
  up `plan`, `plan_expires_at` and `is_plus` without being redefined.

### Manual activation (Mizan Plus)

When a user pays by MTN MoMo / local transfer / WhatsApp, find their profile and
grant Plus from the SQL Editor (or a trusted server process using the service
role key):

```sql
-- By user id (uuid):
select public.grant_plus_plan('<profile-uuid>'::uuid, 30);

-- Or by login email:
select public.grant_plus_plan(p.id, 30)
from auth.users u
join public.profiles p on p.id = u.id
where u.email = 'user@example.com';
```

`grant_plus_plan()` sets `plan = 'plus'`, extends `plan_expires_at` from
`GREATEST(existing expiry, now())` by the number of days (default 30), and marks
that user's `pending` upgrade requests as `approved`.

Review pending requests:

```sql
select id, user_id, method, reference_code, note, status, created_at
from public.upgrade_requests
order by created_at desc;
```

Reject a request manually (SQL Editor only; clients have no UPDATE policy):

```sql
update public.upgrade_requests set status = 'rejected' where id = '<request-uuid>';
```

## Local development & tests

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck  # tsc --noEmit
npm run test       # vitest run
npm run build      # production build
npm run start      # serve the production build
```

### Service worker & offline behavior

- In development (`npm run dev`) `/sw.js` is **not** registered; any stale
  `mizan-*` worker/cache from earlier sessions is removed automatically. The
  worker's fetch handler also bypasses `localhost` / `127.0.0.1`.
- Offline fallback and push notifications run in production builds
  (`npm run build && npm start`, or on HTTPS). Test push there.
- Server errors (`5xx`) are returned as-is, never replaced by the "You are
  offline" page. Only a real network failure falls back to `/offline.html`.

### Live Demo Mode

- Demo data lives only in `localStorage` under `mizan.demo.v2` (bumped from
  `mizan.demo.v1`, which used EGP, so old cached demo state is ignored).
- The demo shared apartment and primary wallet use **SDG**; RWF wallet entries
  stay to show multi-currency support.
- Demo exports are enabled as a clearly labelled Plus preview. Upgrade request
  submission is preview-only in demo mode.

## Vercel + Google OAuth launch checklist

1. **Supabase**: create/confirm the project, run the SQL order above, create the
   private `receipts` storage bucket (created by `schema.sql`), and verify RLS
   is enabled on all public tables.
2. **Environment variables** (Vercel → Project → Settings → Environment
   Variables): set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL` (production domain),
   `NEXT_PUBLIC_SUPPORT_EMAIL`, optional `NEXT_PUBLIC_SUPPORT_WHATSAPP`,
   optional `NEXT_PUBLIC_MOMO_NUMBER` / `NEXT_PUBLIC_LOCAL_TRANSFER_INFO`,
   `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`,
   `CRON_SECRET`. Never commit `.env.local`.
3. **Supabase Auth URLs**: set Site URL to `https://your-domain` and add
   redirect URLs `https://your-domain/auth/callback` and
   `https://your-domain/auth/update-password`.
4. **Google OAuth**: in Google Cloud Console create an OAuth client (Web) with
   authorized redirect URI
   `https://<project-ref>.supabase.co/auth/v1/callback`. Enable the Google
   provider in Supabase → Authentication → Providers and paste the client id
   and secret.
5. **Cron**: confirm `vercel.json` schedules `/api/cron/alerts` and that
   `CRON_SECRET` matches the route's `Authorization: Bearer` check.
6. **Deploy**: push to the production branch, run `npm run build` once locally
   to catch type errors, then smoke-test sign-up, demo mode, space creation
   limits, exports, push registration and PIN lock on the live HTTPS domain.
