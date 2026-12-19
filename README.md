# GDG on Campus AASTU — Live QR Attendance Web App

Mobile-first **20-second Rotating QR Attendance Website** built with **Next.js + Supabase + Google Sheets Batch Sync** for your Beginner Web Track cohort (`156` registered students + live unlisted walk-in support).

## Features
- **Rotating QR + 6-Digit Backup PIN (`/mentor`):** Rotates every `20s` (accepting only the current + 1 previous slot, ~40s max) to stop forwarded Telegram screenshots.
- **Mobile Self Check-In (`/checkin`):** Built-in live camera QR scanner plus 6-digit backup PIN fallback, normalizes Student IDs (`ETS 0056/18`, `ETS-0057-19`, `0323/18`), previews Name & Group before confirming, and locks 1 submission per phone/browser per week without blocking shared classroom Wi-Fi IPs.
- **Mentor Walk-In / Add Student Flow (`/mentor`):** Add unlisted students on the spot (Name, ETS ID, Group 1–5) — saves to Supabase **and** inserts a formatted row right above that group's Summary row in both `Attendance Tracker` and `Group X Submissions` in Google Sheets.
- **Batched Google Sheets Sync:** Decouples live scans from Google Sheets API rate limits, syncing all Present checkmarks + `WEEK HELD?` checkboxes (`G..Q`) in one batch call.

---

## Setup Guide (Production: Supabase + Google Sheets + Vercel)

### 1. Supabase Database
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste and run `supabase/schema.sql`, then paste and run `supabase/seed.sql` (loads Weeks 1–11 topics, all **156 students**, and **77 Week 1 check-ins**).
3. Copy your **Project URL**, **anon public key**, and **service_role key** from **Project Settings → API**.

### 2. Google Service Account (Automatic Sheet Sync)
1. In [Google Cloud Console](https://console.cloud.google.com), enable the **Google Sheets API**.
2. Create a **Service Account** → create & download a JSON key.
3. Open your Google Sheet (`14nmc2vj8S4wl8znXFhv3o3shpLlQo01T9srWY3L-dQg`), click **Share**, and share **Editor** access with the service account's `client_email` (`...@...iam.gserviceaccount.com`). *(If you keep `Attendance Tracker` protected, also add that `client_email` to the `Attendance Tracker` protected sheet editors list!)*

### 3. Environment Variables (`.env.local` / Vercel)
Copy `.env.example` to `.env.local` and fill in:
```env
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
QR_SIGNING_SECRET=<random 32+ char string>
MENTOR_PIN=<your secret mentor PIN>
GOOGLE_SPREADSHEET_ID=14nmc2vj8S4wl8znXFhv3o3shpLlQo01T9srWY3L-dQg
GOOGLE_CLIENT_EMAIL=...
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

### 4. Local Run & Deploy
```bash
npm install
npm run test
npm run dev
```
*(Without Supabase/Google env vars configured yet, the app runs automatically in **Local Demo Store** mode using `src/data/initial-roster.json` so you can test the whole `/mentor` and `/checkin` flow immediately with default PIN `2026`.)*
