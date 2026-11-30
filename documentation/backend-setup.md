# Backend setup

The API stores sponsorship application details in MySQL. It can also submit each
application to a Google Form through the included Apps Script bridge.

## Start the backend

On Windows, run `scripts/windows/start-backend.bat` from the project root. This starts the API
using the `npm start` script in this directory. Node.js 20 or newer and a
configured `backend/.env` file are required; the API also needs its MySQL
database available. Account signup and password reset also require a valid
`BREVO_API_KEY` and a verified `BREVO_SENDER_EMAIL` in `backend/.env`.
Without them, the API cannot send verification or reset codes.

## Local database load test

The worksheet load test is documented in
`testing/jmeter/LEVEL1-LOAD-TEST.md`. It follows Part B of the IT305 testing
worksheet: hold users constant at 3 while increasing synthetic application
rows through 1,000, 10,000, 50,000, 100,000, and 200,000. The JMeter plan
reads the authenticated organizer applications list and dashboard report;
`/api/health` alone only runs `SELECT 1` and does not measure database growth.

Do not seed or run JMeter until the instructor approves the plan and
acceptance criteria. After approval, the all-level runner creates and uses
only a dedicated database whose name begins with
`amity_greens_loadtest_`. It forces `DB_HOST=127.0.0.1`, requires explicit
seed confirmation, and runs the five example data levels. It stops if the
selected API port is occupied or a JMeter sample fails. Run from the
repository root:

```powershell
.\scripts\windows\run-worksheet-load-levels.ps1 `
  -JMeterPath "C:\path\to\apache-jmeter\bin\jmeter.bat" `
  -Port 3001 `
  -DatabaseName "amity_greens_loadtest_my_run"
```

The runner starts and stops its own backend process on localhost. It replaces
only the synthetic application rows between levels and leaves the dedicated
database at 200,000 synthetic applications when successful. Each level gets
three JTL files and three HTML reports. Record the results in
`testing/jmeter/Load_Test_Tracker_All_Levels.xlsx`; exclude the one-time
`PRE-TEST` login from response-time calculations. The supplied image's 300,
1,500, and 10,000 maximum-VU values are references only and are not this load
test's data levels or user settings. Plan any stress test separately under
Part C and only after approval; do not conduct UAT as part of this load test.
These measurements describe this local machine and test dataset, not a
universal maximum database capacity. Monitor MariaDB and machine CPU, memory,
and disk usage while running; stop the test if the machine becomes unstable.

## Backend security

- Helmet adds standard HTTP security headers to API responses.
- API requests are limited to 300 per client IP per 15 minutes; authentication
  requests have an additional limit of 20 per client IP per 15 minutes. A
  `429` response means the client should wait before retrying. These limits
  use in-memory storage, so they reset when the server restarts and are not
  shared across multiple backend instances.
- Passwords are bcrypt-hashed, bearer tokens expire after two hours, and
  authentication and role checks protect private endpoints. Verification and
  reset codes are stored as hashes and are time- and attempt-limited.
- Database queries use MySQL parameterized statements, and foreign keys
  enforce referential integrity and related-record cleanup.

For production, configure HTTPS at the hosting platform or reverse proxy. If
the API runs behind a proxy or in multiple instances, configure Express's
trusted proxy and use a shared rate-limit store; do not trust arbitrary
forwarded IP headers. Configure MySQL with a dedicated application account
instead of `root`, a strong password, and only the privileges the API needs.
Keep MySQL off the public internet and use TLS when connecting over a network.
The `.env` file is ignored by Git; never commit production secrets.

## Database setup

`database/schema.sql` creates the tables for a fresh MySQL database.
The API does not create the database or tables on startup; it only connects
using `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` from
`backend/.env`. For an existing database, apply only the migrations required
for its current schema before starting the API, including
`database/migrations/20261018_archive_applications_after_30_days.sql`
for automatic application archiving and
`database/migrations/20261019_add_application_meeting_availability.sql`
for application-specific meeting availability. Apply
`database/migrations/20261111_delete_unverified_accounts_after_24_hours.sql`
to existing databases for the unverified-account cleanup index, and apply
`database/migrations/20261116_limit_email_otp_attempts.sql` for email
verification and password-reset attempt limits. Do not apply the obsolete
single-day scheduling migration described below.
`database/sample-data.sql` is optional demo data and should not be
loaded into production.

## Application retention and history

- Pending applications are flagged and archived after 30 days from submission.
- Approved and rejected applications are archived 30 days after their latest
  decision. Archiving removes them from the default active application list;
  it does not delete or change the application or its status history.
- The Applications page includes active, archived, and all-application views.
  Expired pending applications are labelled as flagged; accepted and rejected
  records remain viewable in history.
- Uploaded supporting documents can be previewed from each application's review
  page and the sponsor's application history. PDF and image files use the
  browser's native viewer; other file types download directly. Any file up to
  5 MB can be uploaded.
- The backend runs the archive check at startup, every six hours, and when
  application or dashboard history is requested. Existing databases need the
  migration above; a fresh database gets the archive columns from `schema.sql`.
- Unverified accounts are deleted once they are at least 24 hours old. The
  backend checks at startup and hourly; deleting an account also removes its
  related verification tokens through the database foreign key.

## Calendar scheduling updates

- The organizer dashboard reads its monthly charts and recent sponsorship
  history from MySQL through the organizer-only `/api/dashboard/report` API.
  Approval rate is approved applications divided by decided applications
  (approved plus rejected) for each submission month; pending applications
  are not included in that rate. The activity chart shows monthly submissions
  split by current status.
- **Download Excel report** exports a real `.xlsx` workbook with a 12-month
  dashboard summary and all sponsorship application records in separate
  worksheets. It uses the same live database, so no separate workbook sync or
  manual spreadsheet updates are needed.
- The organizer's embedded date grid supports inclusive start/end date ranges.
  Month navigation and clickable date buttons select the range; click one date
  twice for a single-day schedule. Past dates are disabled.
- All new sponsor meetings originate from an accepted application’s **Review
  Application** page. The Calendar tab displays confirmed meetings but does not
  create or reschedule them.
- After acceptance, the organizer publishes application-specific availability
  from `frontend/organizer-pov/schedule-availability.html`. Each selected start time
  creates a one-hour slot on every date in the selected inclusive range.
  Organizers choose the location; publishing replaces that application's
  future, unbooked availability and notifies its sponsor.
- Sponsors choose a specific published slot from
  `frontend/sponsor-pov/scheduling-meeting.html`; the sponsor can only see availability
  for an approved application they own. Booking atomically confirms the slot,
  notifies the sponsor, and prevents a second meeting for that application.
  Confirmed meetings can be canceled from the organizer's application
  availability page, which notifies the sponsor.
- Meetings and availability must be in the future, Monday through Thursday,
  and finish by 6:00 PM Asia/Manila. All-day events block every occupied date,
  and overlapping calendar entries are rejected. Google Calendar is optional;
  when connected, a confirmed slot is added to the organizer's Google Calendar.
- Budget plans and all-day calendar events also support inclusive date ranges.
  Their stored `ends_at` is exclusive (midnight after the final selected day),
  matching the Google Calendar all-day event convention. Creating or moving
  an all-day event or budget entry is rejected if its date range overlaps any
  existing meeting, availability slot, or event.
- All-day event dates block meeting creation and sponsor bookings; timed
  meetings and availability also block overlapping time ranges. The API
  rechecks conflicts when saving or booking, and an application can have only
  one scheduled meeting at a time.
- The calendar shows multi-day timed and all-day events on every date they
  occupy. An event ending exactly at midnight does not occupy the following
  date. A legend, colored counts, event labels, and selected-day details
  distinguish meetings (navy/teal) from other events (dark cream).
- `database/migrations/20261018_restrict_schedules_to_single_day.sql`
  is obsolete and must not be run: it shortens existing multi-day records.
  If it was already applied, the original date ranges cannot be reconstructed
  from the database; restore them from a backup if available. Google Calendar
  events were not changed by that migration.

### Where the calendar behavior lives

- `frontend/organizer-pov/schedule-availability.html` and
  `frontend/shared/js/organizer.js` provide the accepted-application range picker and
  batch availability publisher, plus confirmed-meeting cancellation.
- `backend/src/server.js` validates meeting days and slot duration, checks
  calendar conflicts, publishes application-scoped availability, and confirms
  sponsor bookings.
- `frontend/organizer-pov/Calendar.html`, `frontend/shared/js/organizer.js`, and
  `frontend/organizer-pov/admin-perspective.css` provide the read-only meeting view and
  add the Meeting/Event legend, distinct
  navy/teal and dark-cream date markers, and matching labels on event details.
  The UI classifies an event with an application as a meeting; other calendar
  entries are displayed as events.
- `frontend/organizer-pov/Dashboard.html` and `frontend/shared/js/organizer.js` render the
  database-backed monthly charts, recent application history, and Excel
  download control. The backend builds the `.xlsx` workbook with ExcelJS.
- `frontend/shared/js/sponsor.js` books an organizer-published slot. The API checks
  the slot again at booking time.

## Google Forms submission

The Google Forms REST API supports reading responses but does not provide a
response-submission endpoint. To submit responses programmatically:

1. In the target Google Form, use questions titled exactly as follows:
   `Company/Sponsor Name`, `Representative's First Name`, `Last Name`,
   `Email Address`, `Phone Number`, `Sponsorship Category`, `Details`,
   `Proposed Sponsorship Amount (PHP)`, and `Budget Outline`.
2. Use short answer, paragraph, multiple-choice, or dropdown question types.
   Mark proposed amount optional. Set `Budget Outline` to short answer: Apps
   Script stores the uploaded document in Drive and submits its URL as the
   answer; Google Forms file-upload questions cannot be submitted this way.
3. Create a Drive folder for uploaded sponsor documents. Create an Apps Script
   project, copy in `google-forms-bridge.gs`, and set `FORM_ID`,
   `UPLOAD_FOLDER_ID`, and a long random `SHARED_SECRET` in **Project Settings >
   Script Properties**. Run/deploy the script and grant its requested Forms and
   Drive access as the form owner.
4. Deploy the script as a web app that executes as the form owner. Set access to
   anyone so the backend can call it; the shared secret protects submissions.
5. Put the deployed web app URL and the same shared secret in
   `backend/.env` as `GOOGLE_FORMS_WEB_APP_URL` and
   `GOOGLE_FORMS_SHARED_SECRET`, then restart the API.

Applications and their selected budget outlines (up to 5 MB) are saved to
MySQL first. Organizers can download uploaded outlines from the application
review screen. A Google Forms sync failure does not discard the application:
the response reports the sync state and the backend logs the failure. The sync
state and any returned Google Form response ID are also saved with the
application.

Profile images are stored in MySQL and support JPEG, PNG, or WebP files up to
2 MB.

Organizer meeting and availability saves reject overlapping calendar entries
with HTTP 409 and identify the conflicting event and time. All-day events block
every occupied date, including meeting and availability time ranges.

Organizers publish sponsor availability from `frontend/organizer-pov/schedule-availability.html`.
Each published slot is stored in the application calendar, with its location
chosen by the organizer; Google Calendar is not required to publish it.
Authenticated sponsors can view open slots at `frontend/sponsor-pov/scheduling-meeting.html`
and book one only for an approved application they own. Booking atomically marks
the slot as a meeting and sends the sponsor a notification. A legacy slot that
was already synced to Google Calendar is updated there after booking; failures
are reported without undoing the platform booking.
