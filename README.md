# Presently

Location-verified workplace attendance tracking with real-time server-side geofence validation.

## Features

- **Check-in desk** — Check in and out against an assigned office with live distance calculation and geofence radar feedback.
- **Server-side geofence validation** — Verifies coordinates, radius, and GPS accuracy on the backend (`verified`, `rejected`, or `low_accuracy`). Supports both live GPS and simulated coordinates.
- **Geofence offices** — View and manage office locations with configurable coordinates, allowed radius, and max GPS accuracy thresholds.
- **Attendance log** — Review timestamped check-in/check-out records along with verification status, distance, accuracy, and source.
- **Team roster (Project Managers)** — Role-based access for project managers to monitor team status (`in_office`, `clocked_out`, `flagged`, `pending`) and manage roster details.
- **Authentication** — Supabase Auth integration (OAuth callback flow) plus quick demo accounts for **Project Manager** and **Developer** roles.
- **Theme support** — Light, dark, and system theme toggle.

## Tech Stack

- **Framework:** Next.js 16 (App Router) & React 19
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4, shadcn/ui, Base UI, Lucide icons
- **Backend & Database:** Next.js Route Handlers, PostgreSQL (`pg`)
- **Auth:** Supabase Auth (`@supabase/ssr`, `@supabase/supabase-js`)

## Pages

| Route | Description | Access |
| --- | --- | --- |
| `/` | Check-in desk with live geofence radar | Authenticated |
| `/history` | Attendance log and verification history | Authenticated |
| `/offices` | Geofence office configurations | Authenticated |
| `/team` | Team roster and live status monitoring | Project Manager |
| `/login` | Sign-in page | Public |

## Getting Started

### Prerequisites

- Node.js 20+
- A PostgreSQL database (e.g., Supabase)

### Installation

```bash
git clone https://github.com/Akashkoiri/presently.git
cd presently
npm install
```

### Environment Variables

Create a `.env.local` file in the project root:

```env
DATABASE_URL="postgresql://[USER]:[PASSWORD]@[HOST]:5432/postgres"
NEXT_PUBLIC_SUPABASE_URL="https://[YOUR-PROJECT-REF].supabase.co"
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="[YOUR-PUBLISHABLE-KEY]"
```

### Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Scripts

- `npm run dev` — Start the development server
- `npm run build` — Build for production
- `npm run start` — Start the production server
- `npm run lint` — Run ESLint

## Project Structure

```text
src/
├── app/
│   ├── api/            # Route handlers (auth, attendance, bootstrap, offices, team)
│   ├── auth/callback/  # OAuth callback handler
│   ├── history/        # Attendance log page
│   ├── login/          # Sign-in page
│   ├── offices/        # Geofence offices page
│   ├── team/           # Team roster page (PM only)
│   └── page.tsx        # Check-in desk
├── components/         # Feature views, shell, radar, UI primitives
└── lib/                # Auth, database, geofence math, store, Supabase clients, types
```
