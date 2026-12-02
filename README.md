# LETA — Law Enforcement Training

A multi-agency training platform. Each agency gets its own private site with two halves built on its
own library of policy, forms and law:

- **Learn**: lessons on report writing, form completion, procedure, statutes and case law.
- **Test**: body-cam (YouTube or agency-uploaded) and written scenarios, graded by FTOs and admins
  with AI assistance.

Roles: **platform admin** (runs the platform, can't see agency training data), and per agency
**admin**, **FTO** and **trainee**. Sign-in is invite-only.

## Status

| Phase | Scope | State |
|---|---|---|
| 0 | Scaffold: Next.js 16, Tailwind 4, shadcn/ui, Supabase clients | Done |
| 1 | Agencies, memberships, invites, roles, FTO pairings, cohorts, RLS, platform admin | Built; schema live; RLS checks pass |
| 2a | Library: fillable form builder (upload, page rendering, PDF field import, layout editor, versions, preview), documents, procedures, policy rules, categories & events, objectives | Built; schema live; RLS checks pass; tried end to end signed in |
| 2b | AI: field detection on scanned forms, document ingestion, proposed templates, rubrics and rules | Next (needs AI Gateway) |
| 3–9 | Legal library & tutor, Learn, demo org & public links, Test, review, audit, dashboards | Planned |

## Stack

- **Next.js 16** (App Router, Cache Components on, `src/proxy.ts` instead of middleware). Read the
  docs bundled in `node_modules/next/dist/docs/` before changing framework code (see `AGENTS.md`).
- **Supabase**: Postgres, Auth, Storage, `pgvector`. Row-level security enforces tenant isolation
  and roles.
- **shadcn/ui** (Base UI primitives) and Tailwind CSS 4.
- **Vercel** for hosting; Vercel AI Gateway with Claude models from phase 2.

## Set up

1. **Create a Supabase project**, then copy `.env.example` to `.env.local` and fill in the URL,
   publishable key and secret key (Project Settings → API Keys).

2. **Apply the schema and auth settings.**

   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push        # runs supabase/migrations
   npx supabase config push    # invite-only sign-up, password rules, email templates
   ```

   **Email templates need custom SMTP first.** On the free plan Supabase rejects template changes
   while the project uses its built-in sender, and that sender only delivers to members of your
   Supabase organization, a few emails an hour. Invites to anyone else need custom SMTP (e.g.
   Resend) under Authentication → Emails → SMTP Settings. Then uncomment the `template` block in
   `supabase/config.jsonc` and run `config push` again. Until then, invite links don't land on
   `/auth/confirm` and won't sign people in.

   `config push` also pushes `auth.site_url` from `supabase/config.jsonc`, which is
   `http://localhost:3000` for local work. Before pushing to a shared project, change it to your
   deployed URL (email links are built from it), and add `http://localhost:3000/**` to
   `additional_redirect_urls` if you also develop against that project. Configure custom SMTP
   (e.g. Resend) before inviting real users: Supabase's built-in sender is heavily rate-limited.

3. **Make yourself a platform admin.**

   ```bash
   npm run bootstrap:admin -- --email you@example.com --name "Your Name"
   ```

4. **Run it.**

   ```bash
   npm run dev
   ```

   Sign in at http://localhost:3000/login, open **Platform admin**, create an agency and invite
   its first admin.

## Tests

```bash
npm test             # unit tests (Vitest)
npm run typecheck
npm run lint

# Row-level security checks against a DEVELOPMENT project:
ALLOW_DEV_SEED=1 npm run seed:dev      # test agencies + @leta.test accounts
npm run test:rls                       # signs in as each role and checks isolation
ALLOW_DEV_SEED=1 npm run seed:dev -- --clean
```

`seed:dev` writes random passwords for the test accounts to `.dev-credentials.json` (git-ignored).
Never run it against production.

`fixtures/forms/` holds a fictional sample storage form, fillable and flat, used by the PDF import
tests and for trying the form builder. Regenerate it with `node scripts/make-sample-forms.mts`.

Don't run `npm run build` while `npm run dev` is running: they share `.next/`, and the dev server's
render worker can crash.

## How tenancy works

- Every agency-owned table has `agency_id NOT NULL`. RLS policies call `SECURITY DEFINER` helpers
  in the non-exposed `private` schema: `is_member`, `has_role`, `is_fto_of`, `is_platform_admin`,
  `has_support_grant`.
- Server code always goes through `requireMembership(slug, roles)` (`src/lib/tenant/guards.ts`)
  and uses the signed-in user's Supabase client, so the database checks permissions a second time.
  The secret-key client (`src/lib/supabase/admin.ts`) is only for auth-admin calls (invites) and
  writing audit and usage rows.
- Platform admins see agency names, admins and counts, never trainees or training content. An
  agency admin can grant time-limited support access (enforced in RLS; UI comes in a later phase).
- Each agency keeps at least one enabled admin (database trigger). Only a platform admin can change
  an agency's slug, status, demo flag or AI budget.

## Cache Components

Reading the session or route params is request-time data, so it must sit behind `<Suspense>`:
agency pages are wrapped by `src/app/a/[agency]/loading.tsx`, and layouts put their dynamic parts
(header, user menu) in their own `<Suspense>` boundaries. Don't `await` the session at the top of a
layout.
