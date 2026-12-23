# DigitalTrace

**Your Data, Decoded.**

DigitalTrace is a browser-history analytics web application that converts browser-history CSV exports into useful visual insights. Users can upload their browsing history, explore activity patterns, review frequently visited websites, and understand how their browsing time is distributed.

Each user's uploads, browsing records, and analytics are private to their own account.

**Live application:** https://digitaltrace-pi.vercel.app/

---

## Features

| Area | Features |
|---|---|
| Authentication | User registration, login, password hashing, JWT authentication, session-only login |
| Dashboard | Total visits, unique websites, uploaded files, most-visited website, recent activity |
| CSV Import | Browser-history CSV upload, flexible column recognition, timestamp parsing, validation and import summary |
| Analytics | Daily, weekly and monthly activity, category breakdown, popular websites and hourly activity |
| Browsing History | Search, date filtering, pagination and browsing-record details |
| Upload Management | View uploaded files and delete your own uploads |
| Profile | View account details and update display name |
| User Privacy | Each account can access only its own browsing records and uploads |
| Interface | Responsive dashboard, charts and navigation |

---

## Technology Stack

**Frontend**

- React 19
- Vite 8
- React Router
- Axios
- Chart.js
- Lucide React
- CSS

**Backend**

- Node.js
- Express 5
- PostgreSQL client (`pg`)
- JSON Web Tokens (`jsonwebtoken`)
- bcrypt
- Multer
- csv-parser
- Helmet
- CORS
- express-rate-limit

**Database**

- PostgreSQL
- Neon PostgreSQL for production

---

## Project Structure

```text
DigitalTrace/
├── api/
│   └── index.js
├── backend/
│   ├── app.js
│   ├── server.js
│   ├── config/
│   ├── middleware/
│   ├── routes/
│   ├── scripts/
│   ├── services/
│   ├── test/
│   └── utils/
├── database/
│   ├── schema.postgres.sql
│   └── migrations/
├── frontend/
│   ├── public/
│   └── src/
│       ├── components/
│       ├── pages/
│       ├── services/
│       └── assets/
├── vercel.json
├── package.json
└── README.md
```

---

## Getting Started Locally

### Requirements

- Node.js 20.19+ or 22.12+
- npm
- Git
- A PostgreSQL database

### 1. Clone the repository

```bash
git clone https://github.com/Mayur-Shahani/DigitalTrace.git
cd DigitalTrace
```

### 2. Install dependencies

```bash
npm run install:all
```

### 3. Configure the backend

Create a local environment file:

```powershell
Copy-Item .\backend\.env.example .\backend\.env
```

Open `backend/.env` and configure the following variables:

```env
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
DATABASE_URL=your_postgresql_pooled_connection_string
DIRECT_URL=your_postgresql_direct_connection_string
JWT_SECRET=your_long_random_secret
```

Use your own PostgreSQL connection details. Never commit `.env` files or share database credentials.

### 4. Set up the database

Run the database migration command:

```bash
npm run db:migrate
```

Use this only with a database you own or are authorized to manage.

### 5. Start the backend

```bash
npm run dev:backend
```

### 6. Start the frontend

Open another terminal in the project root:

```bash
npm run dev:frontend
```

Open [http://localhost:5173](http://localhost:5173).

Register an account and sign in to use DigitalTrace.

---

## Environment Variables

| Variable | Purpose |
|---|---|
| `PORT` | Local backend server port |
| `CLIENT_ORIGIN` | Allowed frontend origin or comma-separated origins |
| `DATABASE_URL` | PostgreSQL pooled connection string used by the API |
| `DIRECT_URL` | Direct PostgreSQL connection string used by migrations |
| `JWT_SECRET` | Secret used to sign and verify authentication tokens |
| `PGSSL` | Optional PostgreSQL SSL configuration for local database setups |
| `TRUST_PROXY` | Optional Express proxy trust configuration |

Do not publish actual environment variable values.

For production, configure the required values in the hosting provider's environment settings.

---

## Browser History CSV Import

DigitalTrace accepts browser-history CSV files.

### Recommended Chrome extension

For the Chrome import workflow, use:

[Quick Chrome History Export - Chrome Web Store](https://chromewebstore.google.com/detail/quick-chrome-history-expo/acjbkgbpefalkaebgodhnbdgjbignonj)

The extension exports browser-history information into CSV format.

### Required and optional columns

| Column | Requirement |
|---|---|
| URL | Required |
| Visit Time | Required, or provide both Date and Time |
| Date | Required when using a separate Date and Time format |
| Time | Required when using a separate Date and Time format |
| Title | Optional |
| visit_id | Required for verified individual-visit analytics |
| record_type | `visit_event` for one row per actual visit |
| referring_visit_id | Optional |
| transition | Optional |
| Visit Count | Legacy aggregate files only |

### Accurate individual-visit format

```csv
url,title,visit_time,visit_id,referring_visit_id,transition,record_type
https://example.com/,Example,2026-12-23T09:00:00.000Z,101,,typed,visit_event
https://example.com/,Example,2026-12-23T14:00:00.000Z,102,101,link,visit_event
```

The existing Quick Chrome History Export source is not in this repository.
`extension/exporter.js` contains the compatible exporter to merge into it:
`chrome.history.search()` finds URLs and `chrome.history.getVisits()`
expands each URL into individual visits. Legacy aggregate CSVs remain
supported, are marked `legacy_aggregate`, and are not assigned to hourly
or daily buckets as if all visits happened at `last_visit_time`.

Column names are normalized, and supported aliases are recognized by the CSV parser.

### Import limits

- CSV files only.
- Maximum file size: Configured by the administrator in System Settings.
- Maximum rows: 50,000 by default (administrator-configurable).
- Only valid HTTP and HTTPS URLs are accepted.
- Invalid rows produce validation errors.
- Duplicate visits are skipped and reported.
- Imports are processed using database transactions.

After uploading, users can review the import summary and explore their browsing analytics.

---

## API Overview

The backend exposes REST API endpoints under `/api`.

| Endpoint group | Purpose |
|---|---|
| `/api/users` | Registration, login and profile |
| `/api/history` | Browsing history, CSV uploads and upload management |
| `/api/analytics` | Dashboard and browsing analytics |
| `/api/categories` | Website categories |
| `/api/health` | Backend and database health check |

Protected endpoints require a valid JWT access token.

---

## Testing

Run backend tests:

```bash
cd backend
npm test
```

Run frontend lint checks:

```bash
cd frontend
npm run lint
```

Build the frontend:

```bash
npm run build
```

Or run the frontend build from the repository root:

```bash
npm run build
```

---

## Deployment on Vercel

DigitalTrace is configured for deployment as a single Vercel project using the repository root.

The root `vercel.json` configures:

| Setting | Configuration |
|---|---|
| Framework | Vite |
| Install command | `npm --prefix backend install && npm --prefix frontend install` |
| Build command | `npm --prefix frontend run build` |
| Output directory | `frontend/dist` |
| API entry | `api/index.js` |
| API route | `/api/*` |
| Frontend routes | Rewritten to `/index.html` |

### Production environment variables

Configure these in Vercel:

- `DATABASE_URL`
- `DIRECT_URL`
- `JWT_SECRET`
- `CLIENT_ORIGIN`

`PORT` is not required for the Vercel deployment.

Set `CLIENT_ORIGIN` to the actual production frontend origin. Configure the appropriate values for Production and Preview environments.

After deployment, verify:

1. The website loads.
2. Registration and login work.
3. CSV uploads complete successfully.
4. Dashboard analytics display correctly.
5. User data remains isolated.
6. Protected routes require authentication.

---

## Security and Privacy

DigitalTrace includes the following protections:

- Passwords are hashed using bcrypt.
- JWT authentication protects private API routes.
- Browsing records and uploads are scoped to the authenticated user's account.
- Users cannot access or delete another user's uploads through the protected API.
- Login attempts are rate-limited.
- Helmet provides HTTP security headers.
- CORS uses configured allowed origins.
- JSON request bodies have a 10 KB limit.
- CSV upload size is controlled by the administrator through System Settings.
- Database operations for CSV imports and upload deletion use transactions.
- Authentication tokens are stored in session storage by the frontend.
- Environment files containing credentials are excluded from Git.

**Privacy principle:** Users control their own uploaded browsing-history data. DigitalTrace does not provide a shared team browsing-history dashboard.

---

## Documentation

Additional project documentation is available in the repository:

- `API_DOCUMENTATION.md`
- `DATABASE_DOCUMENTATION.md`
- `RUNNING_IN_VSCODE.md`
- `VIVA_PREPARATION.md`

---

## Project Context

DigitalTrace was developed as part of a Full Stack Development group project.
