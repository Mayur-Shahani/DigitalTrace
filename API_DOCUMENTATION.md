# API Documentation ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â DigitalTrace

Base URL (local): `http://localhost:5000/api`
Production: `https://digitaltrace-course.vercel.app/api`

All endpoints are **internal APIs built in this repository**. There are no third-party API integrations. Chart.js is a drawing library, not an API.

---

## 1. Background concepts (viva-ready)

### What is an API?
An **Application Programming Interface** is a defined way for two programs to talk. In this project the React frontend asks the Express backend for data, and the backend answers with JSON.

### What is a REST API?
A **REST API** exposes resources (users, history, analytics) at URLs and uses HTTP methods to act on them:

| Method | Meaning | Example here |
|---|---|---|
| GET | Read data | `GET /api/history` |
| POST | Create or submit data | `POST /api/history/upload` |
| PATCH | Partially update | `PATCH /api/users/profile` |
| DELETE | Remove data | `DELETE /api/history/uploads/3` |

### What is JSON?
**JavaScript Object Notation** is a text format for structured data:

```json
{ "total_visits": "320", "unique_websites": 25 }
```

### What is `fetch()`?
`fetch()` is the browserÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢s built-in function for HTTP requests:

```js
const response = await fetch('http://localhost:5000/api/analytics/summary', {
    headers: { Authorization: `Bearer ${token}` }
});
const data = await response.json();
```

This project uses **Axios** instead of raw `fetch()`. Axios does the same job but adds a base URL, automatic JSON parsing and interceptors.

### How React talks to the backend
`frontend/src/services/api.js` creates one Axios instance. Every service imports it, so the JWT header and base URL are defined once:

```js
const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL ||
        (import.meta.env.PROD ? '/api' : 'http://localhost:5000/api')
});

api.interceptors.request.use((config) => {
    const token = localStorage.getItem('token') || sessionStorage.getItem('token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
});
```

### How the backend talks to PostgreSQL
`backend/config/db.js` creates a `pg` pool from `DATABASE_URL`. Routes call `db.query(...)`; the pool handles SSL and connection reuse.

## Data visibility

All user data endpoints require a valid JWT and return data belonging only to the authenticated user. History, uploads, dashboard totals, charts and analytics are filtered by `req.user.id`. Upload deletion is restricted to the authenticated owner.

---

## 2. Endpoint index

| # | Method | Endpoint | Auth | Main caller |
|---|---|---|---|---|
| 1 | GET | `/health` | No | Browser / deployment check |
| 2 | POST | `/users/register` | No | `Register.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `authService.js` |
| 3 | POST | `/users/login` | No | `Login.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `authService.js` |
| 4 | GET | `/users/profile` | JWT | `Settings.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `authService.js` |
| 5 | PATCH | `/users/profile` | JWT | `Settings.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `authService.js` |
| 6 | GET | `/categories` | No | (available for dropdowns) |
| 7 | GET | `/history` | JWT | `History.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `historyService.js` |
| 8 | GET | `/history/uploads` | JWT | Upload/history management |
| 9 | POST | `/history/upload` | JWT | `Upload.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `api.post` |
| 10 | DELETE | `/history/uploads/:id` | JWT | Upload management |
| 11 | GET | `/analytics/summary` | JWT | `Dashboard.jsx` |
| 12 | GET | `/analytics/categories` | JWT | `Dashboard.jsx`, `Analytics.jsx` |
| 13 | GET | `/analytics/websites` | JWT | `Dashboard.jsx`, `Analytics.jsx` |
| 14 | GET | `/analytics/domains` | JWT | `Analytics.jsx` |
| 15 | GET | `/analytics/activity` | JWT | `Dashboard.jsx`, `Analytics.jsx` |
| 16 | GET | `/analytics/hourly` | JWT | `Dashboard.jsx`, `Analytics.jsx` |
| 17 | GET | `/analytics/hourly-websites` | JWT | `ActivityChart.jsx` |
| 18 | GET | `/analytics/recent` | JWT | `Dashboard.jsx` |
| 19 | POST | /users/forgot-password | No | Password reset |
| 20 | POST | /users/verify-reset-otp | No | Password reset |
| 21 | POST | /users/reset-password | No | Password reset |

Authentication header for every JWT endpoint:

```
Authorization: Bearer <token>
```

Errors always return JSON:

```json
{ "message": "Explanation for the user" }
```

CSV validation errors add an array:

```json
{
  "message": "CSV validation failed: 1 row(s) are invalid.",
  "errors": ["Row 2: \"not-a-url\" is not a valid http(s) URL."]
}
```

---

## 3. Authentication endpoints

### POST `/users/register`

- **Purpose:** create an account.
- **Caller:** `frontend/src/pages/Register.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `registerUser()` in `frontend/src/services/authService.js`.
- **Request body:**

```json
{ "name": "Demo Student", "email": "demo@example.com", "password": "DemoPass123" }
```

- **Validation:** all fields required; name ÃƒÂ¢Ã¢â‚¬Â°Ã‚Â¤ 100 chars; valid email ÃƒÂ¢Ã¢â‚¬Â°Ã‚Â¤ 150 chars; password ÃƒÂ¢Ã¢â‚¬Â°Ã‚Â¥ 8 chars with uppercase, lowercase and a number.
- **Backend:** `backend/routes/userRoutes.js` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ bcrypt hash (10 rounds) ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ insert.
- **SQL:**

```sql
INSERT INTO users (name, email, password)
VALUES ($1, $2, $3);
```

- **Responses:** `201 { "message": "User registered successfully" }`; `400` validation; `409` email exists.
- **Frontend:** success ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `/login` with a green success message.

```js
const response = await api.post('/users/register', userData);
return response.data;
```

### POST `/users/login`

- **Purpose:** verify credentials and issue a JWT.
- **Caller:** `Login.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `loginUser()`.
- **Request:**

```json
{ "email": "demo@example.com", "password": "DemoPass123" }
```

- **Backend:** `userRoutes.js`; rate-limited using the loginAttemptLimit value from System Settings; `bcrypt.compare`; signs `{ id, email }` with `JWT_SECRET`, expiry `1d`.
- **SQL:**

```sql
SELECT id, name, email, password
FROM users
WHERE LOWER(email) = LOWER($1);
```

- **Response:**

```json
{
  "message": "Login successful",
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": "1", "name": "Demo Student", "email": "demo@example.com" }
}
```

- **Frontend:** stores the token in `localStorage` when ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œRemember meÃƒÂ¢Ã¢â€šÂ¬Ã‚Â is checked, otherwise `sessionStorage`, then navigates to `/`.
- **Errors:** `400` missing fields; `401` wrong credentials; `429` too many attempts.

```js
const response = await loginUser({ email, password });
const target = remember ? localStorage : sessionStorage;
target.setItem('token', response.token);
```

### GET `/users/profile`

- **Purpose:** load the signed-in account.
- **Caller:** `Settings.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `getUserProfile()`.
- **SQL:** `SELECT id, name, email, created_at FROM users WHERE id = $1;`
- **Response:** `{ "id": "1", "name": "...", "email": "...", "created_at": "..." }`
- **Frontend:** account card, avatar initial, ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œMember sinceÃƒÂ¢Ã¢â€šÂ¬Ã‚Â date.

### PATCH `/users/profile`

- **Purpose:** update the display name.
- **Request:** `{ "name": "New Name" }`
- **SQL:** `UPDATE users SET name = $1 WHERE id = $2 RETURNING id, name, email, created_at;`
- **Response:** `{ "message": "Profile updated successfully", "user": { ... } }`
- **Frontend:** saves the form and shows a green confirmation.

### Logout

There is no server endpoint, because JWT is stateless. `Settings.jsx` removes the token from both storages and navigates to `/login`. The Axios response interceptor also clears the session automatically on any `401`.

---

## 3. Password reset endpoints

All three endpoints are unauthenticated and mounted under `/api/users`.

### POST `/users/forgot-password`
- Body: `{ email }`.
- Sends a six-digit OTP to an active account's email.
- OTP expires after 5 minutes. Resend cooldown: 60 seconds.
- Rate limit: 3 requests per 15 minutes.
- Returns a generic response to avoid revealing whether an account exists.

- OTP verification allows a maximum of 5 attempts.

### POST `/users/verify-reset-otp`
- Body: `{ email, otp }`.
- OTP must contain exactly six digits.
- On success, returns a reset token valid for 10 minutes.
- Rate limit: 10 requests per 15 minutes.

### POST `/users/reset-password`
- Body: `{ resetToken, password, confirmPassword }`.
- Passwords must match and contain at least 8 characters, including uppercase, lowercase and a number.
- The reset token must be valid and unexpired.
- The new password is hashed using bcrypt. The user's token version is incremented and reset data is cleared.
- Rate limit: 5 requests per 15 minutes.

All three endpoints use rate limiting. The current limiter uses the default in-memory store, so counters are not shared between separate server instances.

---

## 4. History endpoints

### GET `/history`

- **Purpose:** paginated, searchable, date-filtered history shared by the whole team.
- **Caller:** `History.jsx` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `getBrowsingHistory(params)`.
- **Query parameters:**

| Name | Example | Notes |
|---|---|---|
| `page` | `1` | Default 1 |
| `limit` | `25` | Max 100 |
| `search` | `github` | Matches URL, title or hostname |
| `startDate` | `2026-11-10` | `YYYY-MM-DD` |
| `endDate` | `2026-11-23` | Inclusive |

- **Backend:** `backend/routes/historyRoutes.js`; builds `WHERE` clauses with positional parameters (`$1`, `$2`, ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦), never string concatenation.
- **SQL (simplified):**

```sql
SELECT bh.id, bh.website_url, bh.page_title, bh.visit_time,
       bh.visit_count, d.hostname, u.name AS uploader_name,
       wc.category_name
FROM browser_history bh
INNER JOIN uploaded_files uf ON bh.upload_id = uf.id
INNER JOIN users u ON uf.user_id = u.id
LEFT JOIN domains d ON bh.domain_id = d.id
LEFT JOIN website_categories wc ON d.category_id = wc.id
WHERE bh.user_id = $1
  AND bh.visit_time >= $2::date
  AND bh.visit_time < ($3::date + INTERVAL '1 day')
ORDER BY bh.visit_time DESC, bh.id DESC
LIMIT $4 OFFSET $5;
```

- **Response:**

```json
{
  "records": [
    {
      "id": "1",
      "website_url": "https://www.google.com/search?q=mysql+join+examples",
      "page_title": "mysql join examples - Google Search",
      "visit_time": "2026-11-23 23:38:02",
      "visit_count": 1,
      "hostname": "google.com",
      "uploader_name": "Current User",
      "category_name": "Technology"
    }
  ],
  "pagination": { "page": 1, "limit": 25, "total": 320, "totalPages": 13 }
}
```

- **Frontend:** table rows, total count, ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œPage X of YÃƒÂ¢Ã¢â€šÂ¬Ã‚Â, search debounce and date buttons.

### GET `/history/uploads`

- **Purpose:** list uploaded files belonging only to the authenticated user, with import statistics.
- **SQL:** `SELECT uf.*, u.name AS uploader_name, (uf.user_id = $1) AS can_delete FROM uploaded_files uf JOIN users u ON uf.user_id = u.id WHERE uf.user_id = $1 ORDER BY uf.upload_date DESC;`
- **Response:** array of upload objects with `uploader_name` and `can_delete`. `visit_count` is a decimal string because the database column is `BIGINT`.
- **Frontend:** `Upload.jsx` renders the authenticated user uploaded files.

### POST `/history/upload`

- **Purpose:** parse and import a Chromium CSV.
- **Caller:** `Upload.jsx` (direct `api.post` because it sends `FormData`).
- **Request:** `multipart/form-data` with field `file`.
- **Frontend code:**

```js
const formData = new FormData();
formData.append('file', selectedFile);
const response = await api.post('/history/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
});
```

- **Backend processing:**
  1. Multer stores the file in memory. Maximum size is controlled by maxUploadSizeMb in System Settings., `.csv` only.
  2. `backend/services/csvParser.js` detects headers, parses timestamps, validates URLs and collects row errors.
  3. Transaction starts.
  4. Each hostname is inserted into `domains` with `ON CONFLICT (hostname) DO UPDATE`.
  5. History rows are inserted in chunks with `ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`, so duplicates are skipped.
  6. `uploaded_files` is updated with row, visit and duplicate counts.
  7. Commit.
- **SQL (core):**

```sql
INSERT INTO domains (hostname, category_id)
VALUES ($1, $2)
ON CONFLICT (hostname)
DO UPDATE SET category_id = COALESCE(domains.category_id, EXCLUDED.category_id)
RETURNING id;

INSERT INTO browser_history
    (upload_id, user_id, domain_id, website_url, page_title, visit_time,
     visit_count, record_type, source_visit_id, referring_visit_id,
     transition, dedupe_key)
VALUES (...)
ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
RETURNING visit_count, record_type;
```

- **Response:**

```json
{
  "message": "Browser history uploaded successfully",
  "file_id": "5",
  "total_records": 320,
  "imported_records": 320,
  "duplicates": 0,
  "total_visits": 320,
  "import_format": "visit_event",
  "imported_visit_events": 320,
  "imported_legacy_aggregates": 0,
  "timestamp_accuracy": "individual_visit_events"
}
```

The upload response's `total_visits` is calculated in JavaScript and remains a JSON number; the parser's maximum supported import total is within JavaScript's safe integer range.

Re-uploading the same file returns `imported_records: 0` and `duplicates: 320`.

- **Frontend:** success message shows rows/imported/duplicates; failures show row-level errors from `errors`.

### DELETE `/history/uploads/:id`

- **Purpose:** delete one upload and all its history rows.
- **Backend:** transaction; ownership check with `FOR UPDATE`; delete the upload row; foreign key `ON DELETE CASCADE` removes history.
- **SQL:**

```sql
SELECT id FROM uploaded_files
WHERE id = $1 AND user_id = $2
FOR UPDATE;

DELETE FROM uploaded_files WHERE id = $1;
```

- **Responses:** `200`, `400` invalid ID, `404` not owned/found.

---

## 5. Analytics endpoints

Analytics endpoints accept `startDate` and `endDate` (`YYYY-MM-DD`). Browsing-history queries are restricted to the authenticated user through `req.user.id`, in addition to the requested date range.

**Timestamp accuracy:** rows with `record_type='visit_event'` are individual
visits with a verified timestamp. Legacy aggregate rows are preserved and
reported through `legacy_visit_count` / `legacy_recorded_visits`, but their
`visit_count` is never assigned to the hour/day/week/month of their single
recorded `last_visit_time`. Therefore `/activity`, `/hourly` and
`/hourly-websites` return `total_visits` for individual events only, plus
the separate legacy fields. Summary/category/website/domain totals remain
recorded totals and include an accurate/legacy breakdown.

### GET `/analytics/summary`

- **Purpose:** dashboard KPI cards.
- **SQL:**

```sql
SELECT COALESCE(SUM(bh.visit_count), 0) AS total_visits,
       COUNT(DISTINCT bh.domain_id)::int AS unique_websites
FROM browser_history bh;

SELECT COUNT(*)::int AS total_files
FROM uploaded_files;

SELECT d.hostname AS website_url,
       COALESCE(SUM(bh.visit_count), 0) AS total_visits
FROM browser_history bh
JOIN domains d ON bh.domain_id = d.id
GROUP BY d.hostname
ORDER BY total_visits DESC
LIMIT 1;
```

- **Response:** `{ total_visits, unique_websites, total_files, most_visited_website }`.

Visit aggregates are returned as decimal strings: PostgreSQL `SUM(INTEGER)` produces `BIGINT`, which the `pg` driver returns as a string to preserve precision. Count fields such as `unique_websites` remain numbers.

### GET `/analytics/categories`

- **Purpose:** doughnut chart of categories.
- **SQL:** joins `domains` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `website_categories`, groups by category, sums `visit_count`.
- **Response:** `[{ "category_name": "Technology", "total_visits": "93" }]`.

### GET `/analytics/websites`

- **Purpose:** top-domain bar chart.
- **SQL:** groups by `d.hostname`, orders by summed visits.
- **Response:** `[{ "website_url": "github.com", "total_visits": "33" }]`.

### GET `/analytics/domains`

- **Purpose:** domain breakdown table with category and URL count.
- **SQL:**

```sql
SELECT d.hostname,
       COALESCE(wc.category_name, 'Uncategorized') AS category_name,
       COUNT(DISTINCT bh.website_url)::int AS unique_urls,
       COALESCE(SUM(bh.visit_count), 0) AS total_visits
FROM browser_history bh
JOIN domains d ON bh.domain_id = d.id
LEFT JOIN website_categories wc ON d.category_id = wc.id
GROUP BY d.hostname, wc.category_name
ORDER BY total_visits DESC;
```

- **Frontend:** `Analytics.jsx` renders the top 15 rows.

### GET `/analytics/activity?period=daily|weekly|monthly`

- **Purpose:** trend chart.
- **Backend:** maps the period to a PostgreSQL unit (`day`, `week`, `month`) and validates the whitelist.
- **SQL:**

```sql
SELECT to_char(date_trunc($1::text, bh.visit_time), 'YYYY-MM-DD') AS bucket,
       COUNT(*)::int AS record_count,
       COALESCE(SUM(CASE WHEN bh.record_type = 'visit_event' THEN 1 ELSE 0 END), 0) AS total_visits,
       COALESCE(SUM(CASE WHEN bh.record_type = 'legacy_aggregate' THEN bh.visit_count ELSE 0 END), 0) AS legacy_recorded_visits
FROM browser_history bh
GROUP BY 1
ORDER BY 1;
```

- **Response:** `{ "period": "weekly", "buckets": [{ "bucket": "2026-11-09", "record_count": 12, "total_visits": 10, "legacy_recorded_visits": 400 }] }`.
- **Meaning:** `total_visits` counts only individual visit events in the bucket. It is deliberately NOT `SUM(visit_count)`: a legacy record's lifetime total did not all happen in its last-visit day/week/month, so legacy totals are reported separately as `legacy_recorded_visits`. `record_count` is the number of imported rows in the bucket.

### GET `/analytics/hourly`

- **Purpose:** individual visits per hour of day.
- **SQL:** `generate_series(0, 23)` left-joined to records on `EXTRACT(HOUR FROM bh.visit_time)::int`, so all 24 hours are always returned, zero-filled.
- **Response:** `[{ "activity_hour": 0, "record_count": 3, "total_visits": 2, "legacy_recorded_visits": 4135 }, ...]` (24 rows).
- **Meaning:** each bar counts individual visit events in that hour. Legacy aggregate lifetime totals are excluded from `total_visits` and shown separately.

### GET `/analytics/hourly-websites`

- **Purpose:** tooltip detail for the hourly chart.
- **SQL:** groups by hour and hostname; `total_visits` counts individual visit events, `record_count` counts imported rows, legacy totals separate. The frontend filters by the hovered hour.

### GET `/analytics/recent?limit=5`

- **Purpose:** latest browsing visits belonging to the authenticated user..
- **SQL:** same joins as history, `ORDER BY bh.visit_time DESC, bh.id DESC LIMIT $1`.
- **Frontend:** `Dashboard.jsx` renders recent visits with hostname, title, category and time., title, category, time and uploader.

---

## 6. Health endpoint

### GET `/health`

Runs `SELECT 1` through the pool.

- **Success:** `200 { "status": "success", "message": "Backend server is working", "database": "connected" }`
- **Database down:** `503 { "status": "error", "database": "unavailable" }`

This is the first endpoint to check after deployment.

---

## 7. Internal vs external APIs

| Type | Meaning | In this project |
|---|---|---|
| Internal API | Endpoints we wrote and host | All 18 routes above |
| External API | A third-party service we call | **None** |

The app does not call a weather, AI, payment or maps API. Charts are rendered locally by Chart.js from our own database results.

---

## 8. Full request example

```powershell
# 1. Login and copy the token
$login = Invoke-RestMethod -Method Post `
  -Uri http://localhost:5000/api/users/login `
  -ContentType "application/json" `
  -Body '{"email":"demo@digitaltrace.test","password":"DemoPass123"}'

# 2. Use the token
$headers = @{ Authorization = "Bearer $($login.token)" }

Invoke-RestMethod -Uri "http://localhost:5000/api/analytics/summary" -Headers $headers

# 3. Upload a CSV
curl.exe -H "Authorization: Bearer $($login.token)" `
  -F "file=@frontend/public/sample-browser-history.csv;type=text/csv" `
  http://localhost:5000/api/history/upload
```
