# ContractFlow — Corporate Housing Contract Management

A full-stack contract management platform built with Next.js, Supabase, and Resend.
  
---

## Stack
- **Frontend**: Next.js 14 (App Router) + TypeScript
- **Database**: Supabase (Postgres)
- **Auth**: Supabase (team login)
- **Email**: Resend
- **File Storage**: Supabase Storage
- **Hosting**: Vercel

---

## Deployment Steps

### 1. Set up Supabase Database

1. Go to https://supabase.com → your project → **SQL Editor**
2. Paste the entire contents of `supabase/schema.sql`
3. Click **Run**
4. Go to **Storage** → Create a new bucket called `contract-files` → set to **Public**

### 2. Configure Resend

1. Go to https://resend.com → **Domains** → Add your sending domain
2. Follow DNS verification steps (add the provided TXT/MX records to your domain registrar)
3. Once verified, update `lib/emails.ts` line 5:
   ```
   const FROM = 'ContractFlow <contracts@YOURDOMAIN.com>'
   ```

### 3. Push to GitHub

```bash
cd contractflow
git init
git add .
git commit -m "Initial ContractFlow deployment"
git branch -M main
git remote add origin https://github.com/YOURUSERNAME/contractflow.git
git push -u origin main
```

### 4. Deploy to Vercel

1. Go to https://vercel.com → **New Project** → Import your GitHub repo
2. Add these **Environment Variables** in Vercel dashboard (Settings → Environment Variables):

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (Settings → API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (Settings → API). Safe to expose to the browser. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key. Server only. Rotate if it was ever committed. |
| `ASSISTANT_API_KEY` | Long random string. The assistant sends it as `x-api-key`. |
| `RESEND_API_KEY` | Resend API key. Rotate if it was ever committed. |
| `NEXT_PUBLIC_APP_URL` | `https://your-app.vercel.app` (update after first deploy) |

3. Click **Deploy**
4. Once deployed, copy your Vercel URL and update `NEXT_PUBLIC_APP_URL` to match

### 5. Update App URL

After your first Vercel deployment, you'll get a URL like `https://contractflow-abc123.vercel.app`.
- Go to Vercel → Settings → Environment Variables
- Update `NEXT_PUBLIC_APP_URL` to your actual URL
- Redeploy

---

## How It Works

### Internal Team (your app URL)
- Dashboard shows all contracts, stats, filters
- Create new contracts with full client/booking details
- Manage each contract through 9 stages
- Apply signatures, upload contract documents
- Mark team handoff stages complete
- Full audit trail on every contract

### Client Portal (`/client/[token]`)
- Each contract has a unique, secure URL
- Copy the link from any contract and send to your client
- Client sees their quote, can approve or request changes
- Client signs the contract digitally
- No login required — token-based access

### Email Triggers (automatic)
| Stage | Email Sent |
|-------|-----------|
| Stage → 1 (Quote Sent) | Quote email to client |
| Stage → 3 (Confirmed) | Confirmation + payment details |
| Both signatures applied | Fully executed confirmation |

---

## Assistant API

These routes require a staff session (cookie or `Authorization: Bearer`) or the `x-api-key` header set to `ASSISTANT_API_KEY`. Do not build Gmail, LinkedIn, or Calendar sync in the app — an external assistant pushes events here.

### `POST /api/ingest`

Log a conversation. Find the contact by `contact_id`, `email`, or `linkedin_url`, and create the contact when none matches. `type` is `call`, `text`, `email`, `meeting`, `in_person`, `voicemail`, `linkedin`, or `other`. Send `source` and `external_id` together; a repeat of that pair returns the existing row (`deduped: true`) instead of inserting again. Optional `outcome`, `next_step`, and `next_step_date` update the contact.

### `GET /api/targets?date=YYYY-MM-DD`

Call list for that day (`call_date`), ordered by priority (1 first). The date defaults to today in `America/Vancouver`. The response also includes `follow_ups` due on or before that day and a `summary` of counts by contact status, outcome, and project status.

### `POST /api/targets/bulk`

Body: `{ "targets": [ { "name", "email", "company", ...sales fields } ] }`. Upserts up to 500 contacts. A row matches an existing contact on email, otherwise on name + company. Fields you omit are left as they are.

### Project-first outbound CRM

Run `supabase/migrations/025_project_crm.sql` in the Supabase SQL editor before using Projects. Then run `supabase/migrations/026_signal_ranking.sql` for signal ranking, strike windows, follow-up drafts, and Calendar. Then run `supabase/migrations/027_linkedin_outreach.sql` for LinkedIn drafts and the daily outreach log. Then run `supabase/migrations/028_quote_schedule.sql` before saving tender quotes. Paste the **file contents** into the SQL editor, not the filename. Existing contacts, Quotes, Contracts, and `/api/targets` stay unchanged.

- `/dashboard/projects` — Projects Hub (also `/projects`)
- `/dashboard/projects/[id]` — company groups and person cards
- `/dashboard/calendar` — strike windows, calls, daily outreach outputs, follow-up drafts, meetings
- `/dashboard/funnel` — Calls → Quotes → Contracts conversion

### `GET /api/projects`

Lists projects. Query: `province`, `sector`, `stage`, `housing_need`, `tier`, `q`, `sort=tier|score`.

### `POST /api/projects` and `PATCH /api/projects`

Create a project, or patch one by sending `{ "id", ...fields }`. `PATCH /api/projects/[id]` does the same.

### `POST /api/projects/bulk`

Body: `{ "projects": [ ... ] }` upserts up to 500 projects on `external_id`. `{ "seed": true }` loads the 80 verified BC & Alberta projects and links the 55 priority contacts, matching existing call targets instead of duplicating them.

### `POST /api/touchpoints/ingest`

Staff session or `x-api-key`. Ingests email, phone, text, LinkedIn, coffee, lunch & learn, or meeting events for later email/phone sync. Repeat `source` + `external_id` returns the existing row. Optional `signal` / `signals`, `next_step`, and `next_step_date` write ranking signals and next steps. Live Gmail or phone sync is not wired yet.

### `GET /api/call-plan?date=YYYY-MM-DD`

Suggested daily call order: strike-zone projects, then pre-strike, travelling crews ahead of local, plus follow-ups due. Does not change `/api/targets`.

### `GET /api/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD`

Strike windows, scheduled calls, daily outreach outputs (call result, email sent, LinkedIn connected, LinkedIn message sent), follow-up drafts, and meetings. `POST /api/calendar` adds a meeting or presentation. If `026_signal_ranking.sql` is missing, this route still returns 503 asking for that file.

### Follow-up drafts

`GET /api/follow-up-drafts` lists drafts. `PATCH /api/follow-up-drafts/[id]` edits or approves a draft. Approving does not send email.

### Outreach follow-up

After a logged call outcome, `POST /api/outreach` prepares a LinkedIn message draft and, when the contact has an email, a follow-up email draft. `PATCH /api/outreach/[id]` saves email or LinkedIn details and marks email sent, LinkedIn connected, or LinkedIn message sent. Marking sent is tracking only. Nothing is emailed or posted to LinkedIn. Run `027_linkedin_outreach.sql` after `026_signal_ranking.sql`.

### `GET /api/activity?from=YYYY-MM-DD&to=YYYY-MM-DD&granularity=day|week|month`

Activities in that Vancouver date range, plus counts (calls, connected, voicemails, no answer, meetings, quotes, emails, LinkedIn messages, replies, connect rate) and an 8-period trend. Dates bucket in `America/Vancouver`.

### `POST /api/calls`

Creates a call conversation and returns a signed upload URL for the private `call-recordings` bucket. Body: `contact_id`, optional `summary`, `outcome`, `duration_sec`, `script_checks`, `filename`, `content_type`.

### `POST /api/calls/[conversationId]/audio`

Uploads audio and runs transcription plus analysis. Send multipart field `file` (up to 25MB; Vercel’s request limit may be lower, so large files should use the signed URL) or JSON `{ "storage_path", "duration_sec" }` after that upload. Requires `OPENAI_API_KEY`. `OPENAI_MODEL` is optional and defaults to `gpt-4o-mini`.

### `GET /api/tasks?assignee=Heather`

Open tasks whose staff name matches. `PATCH /api/tasks/[id]` with `{ "status": "done" }` updates one. Heather’s scheduling tasks are created from the call detail page.

## Calls

`/dashboard/calls` is the activity dashboard. `/dashboard/call/[contactId]` is the call screen (Record, upload, script, notes). After an outcome is logged, that screen shows email and LinkedIn details plus copyable drafts. `/dashboard/calls/script` edits the shared script. `/dashboard/today` is still the page after login.

## Today

## Quotes and offers

On a contract Quote tab, download the workforce housing offer first, then build the tender quote from bedroom rates, pricing lines, and the monthly labour curve. Quote PDFs use calendar-night billing: activated units × nightly unit rate × actual calendar days. Existing monthly-rate quotes keep the previous PDF until a tender schedule is saved.

`/dashboard/today` is the page you land on after login. It lists a suggested call order from project ranking, the day's targets, click-to-call / email / LinkedIn, the opener and voicemail script, one-tap outcome logging, follow-ups, and pipeline counts. `/api/targets` still returns the dated call list ordered by contact priority.

## Projects

`/dashboard/projects` is the upstream sales hub. Rank jobs by Tier and Fit / Urgency / Pain / Likelihood, then open a project to work Owner, Primary GC, and Sub-trade people as cards. Company milestone strips track Lunch & Learn, Presentation, Quote, and Contract into the existing Quotes & Contracts pipeline. Activity signals update those scores and keep a short ranking reason. A manual tier or score change is stored as an override and is not overwritten by the next signal. Each project can carry an outreach start date and crew-arrival date. Tendering and planning are pre-strike; pre-award, trades acquiring, mobilizing, and awarded jobs still lining up crews are strike zone.

## Local Development

```bash
npm install
cp .env.example .env.local
# Fill in your keys in .env.local
npm run dev
```

Open http://localhost:3000

---

## Project Structure

```
contractflow/
├── app/
│   ├── page.tsx              # Main dashboard (internal)
│   ├── client/[token]/       # Client portal
│   ├── api/
│   │   ├── contracts/        # GET all, POST new
│   │   ├── contracts/[id]/   # PATCH contract
│   │   ├── contracts/[id]/upload/  # File upload
│   │   └── client/[token]/   # Client portal API
│   ├── layout.tsx
│   └── globals.css
├── components/
│   ├── ContractDetail.tsx    # Full contract management UI
│   └── NewContract.tsx       # New contract form
├── lib/
│   ├── supabase.ts           # Supabase client
│   ├── types.ts              # TypeScript types + helpers
│   └── emails.ts             # Resend email templates
├── supabase/
│   └── schema.sql            # Run this in Supabase SQL editor
└── .env.local                # Your credentials (never commit)
```
