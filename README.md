# EVENTHUB Backend

Node.js + Express + SQLite backend for the EVENTHUB event management college project.

## Features

- Email/password registration and login
- Customer and admin roles
- Admin event creation
- Customer QR ticket registration
- Manager/customer messaging
- Admin statistics API
- Google login wiring through OAuth environment variables
- Serves the frontend from `../frontend`

## Setup

```bash
cd backend
npm install
copy .env.example .env
npm run dev
```

Open:

```text
http://localhost:5000
```

## Demo Accounts

The first run creates these users automatically:

```text
Admin:
email: admin@eventhub.com
password: Admin@12345

Customer:
email: customer@eventhub.com
password: Customer@12345
```

## Google Login

Google login needs OAuth credentials from Google Cloud Console.

Set these values in `.env`:

```text
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_CALLBACK_URL=http://localhost:5000/api/auth/google/callback
```

Until those values are added, `/api/auth/google` returns a setup message instead of starting login.

## Main API Routes

```text
POST /api/auth/register
POST /api/auth/login
GET  /api/auth/me
GET  /api/auth/google
GET  /api/events
POST /api/events
POST /api/tickets/register
GET  /api/tickets/my
GET  /api/admin/tickets
POST /api/messages
GET  /api/messages/:otherUserId
GET  /api/admin/stats
```

For protected routes, send:

```text
Authorization: Bearer YOUR_TOKEN
```

## Deployment Later

For deployment, change these in `.env`:

```text
JWT_SECRET=long-random-production-secret
SESSION_SECRET=long-random-production-secret
FRONTEND_URL=https://your-deployed-site.com
GOOGLE_CALLBACK_URL=https://your-deployed-site.com/api/auth/google/callback
```

SQLite is fine for a college project. If you later need many real users, move the same tables to PostgreSQL.
