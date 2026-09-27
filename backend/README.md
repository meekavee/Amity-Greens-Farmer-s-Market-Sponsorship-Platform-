# Amity Greens backend

This is the first backend foundation for the sponsorship platform. It provides a Node.js + Express API backed by MySQL.

## Setup

1. Install Node.js 20 or newer and MySQL.
2. Open a terminal in this `backend` folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env` and set the MySQL password and a strong `JWT_SECRET`.
5. Run `database/schema.sql` in MySQL.
6. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` in `.env`. The Gmail account must have 2-Step Verification enabled and use a Google App Password.
7. Start the API with `npm.cmd start` in Windows PowerShell, or `npm start` in other shells.

## Development sample data

To load 20 representative sponsorship applications for local development, run
`database/sample-data.sql` after `database/schema.sql`. The seed is repeatable
and creates verified demo users so the organizer and sponsor workflows can be
previewed without sending email. All demo accounts use the password
`DemoOnly-2026!`; sponsor emails range from
`demo.sponsor.01@example.invalid` through `demo.sponsor.10@example.invalid`, and
the organizer is `demo.organizer@example.invalid`. Do not run this seed in
production or use the demo password outside a disposable development database.

The API starts on `http://localhost:3000` by default.

## Routes

- `GET /api/health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/resend-verification`
- `POST /api/auth/verify-email`
- `GET /api/me`
- `GET /api/profile`
- `PUT /api/profile`
- `POST /api/applications`
- `GET /api/applications`
- `GET /api/applications/:id`
- `GET /api/applications/:id/history`
- `PATCH /api/applications/:id/status` (organizer only)
- `GET /api/calendar/connect` (organizer only)
- `GET /api/calendar/status` (organizer only)
- `GET /api/calendar/oauth2callback` (Google OAuth callback)
- `GET /api/calendar/events` (authenticated users)
- `POST /api/calendar/events` (organizer only)

Send the JWT returned by register/login in the header:

```text
Authorization: Bearer <token>
```

The current frontend still performs browser redirects, so frontend API integration is the next step after this backend is running.

## Email verification

Registration creates a one-time six-digit verification code that expires after
30 minutes and sends it through Gmail. Codes are stored only as SHA-256 hashes in
`email_verification_tokens`. Never put the Gmail password in source code or
commit the `.env` file.

For local development only, set `EMAIL_VERIFICATION_MODE=development` while
`NODE_ENV` is not `production`. The API returns the random OTP and the
verification page displays it instead of sending email. Never enable this mode
in production; the OTP is intentionally exposed to the local user for testing.

## Google Calendar

Enable the Google Calendar API in Google Cloud and create OAuth 2.0 Web
Application credentials. Add
`http://localhost:3000/api/calendar/oauth2callback` as an authorized redirect
URI in the Google Cloud credential. Set `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` in `backend/.env`, then open
Schedule Availability while signed in as the organizer and choose **Connect
Google Calendar**. After Google consent, choose a date, location, and one or
more one-hour slots, then choose **Save Selected Availability**. The slots are
created as transparent events on the organizer's primary calendar so they do
not mark the organizer busy.
