# Backend setup

The API stores sponsorship application details in MySQL. It can also submit each
application to a Google Form through the included Apps Script bridge.

## Start the backend

On Windows, run `start-backend.bat` from the project root. This starts the API
using the `npm start` script in this directory. Node.js 20 or newer and a
configured `backend/.env` file are required; the API also needs its MySQL
database available.

## Database setup

`backend/database/schema.sql` creates the tables for a fresh MySQL database.
`backend/database/setup.js` creates the configured database and applies that
schema only when the database has no tables. For an existing database, setup
preserves its data and applies pending migrations. Applied migrations are
tracked in `schema_migrations`; the backend runs migrations before startup, so
pulling a branch with new migrations does not require manually applying them.
Migration files that have already run must not be edited; add a new migration
for later changes. Do not apply the obsolete single-day scheduling migration.
The Google Forms metadata removal migration is deferred by default because it
deletes columns; review it and explicitly run
`npm run db:migrate -- --allow-destructive` if you intend to remove those
columns. `backend/database/sample-data.sql` is optional demo data and should
not be loaded into production.

For a local MySQL installation, configure `backend/.env`, then run
`npm run db:setup` from `backend`. On Windows, `start-backend.bat` runs setup
before starting the API. The frontend is served by the API at
`http://localhost:3000/`; Visual Studio Code Live Server on port 5500 remains
supported for development.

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
  from `organizer-pov/schedule-availability.html`. Each selected start time
  creates a one-hour slot on every date in the selected inclusive range.
  Organizers choose the location; publishing replaces that application's
  future, unbooked availability and notifies its sponsor.
- Sponsors choose a specific published slot from
  `sponsor-pov/scheduling-meeting.html`; the sponsor can only see availability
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
- `backend/database/migrations/20261018_restrict_schedules_to_single_day.sql`
  is obsolete and must not be run: it shortens existing multi-day records.
  If it was already applied, the original date ranges cannot be reconstructed
  from the database; restore them from a backup if available. Google Calendar
  events were not changed by that migration.

### Where the calendar behavior lives

- `organizer-pov/schedule-availability.html` and
  `redirectory/organizer.js` provide the accepted-application range picker and
  batch availability publisher, plus confirmed-meeting cancellation.
- `backend/src/server.js` validates meeting days and slot duration, checks
  calendar conflicts, publishes application-scoped availability, and confirms
  sponsor bookings.
- `organizer-pov/Calendar.html`, `redirectory/organizer.js`, and
  `organizer-pov/admin-perspective.css` provide the read-only meeting view and
  add the Meeting/Event legend, distinct
  navy/teal and dark-cream date markers, and matching labels on event details.
  The UI classifies an event with an application as a meeting; other calendar
  entries are displayed as events.
- `organizer-pov/Dashboard.html` and `redirectory/organizer.js` render the
  database-backed monthly charts, recent application history, and Excel
  download control. The backend builds the `.xlsx` workbook with ExcelJS.
- `redirectory/sponsor.js` books an organizer-published slot. The API checks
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

Organizers publish sponsor availability from `organizer-pov/schedule-availability.html`.
Each published slot is stored in the application calendar, with its location
chosen by the organizer; Google Calendar is not required to publish it.
Authenticated sponsors can view open slots at `sponsor-pov/scheduling-meeting.html`
and book one only for an approved application they own. Booking atomically marks
the slot as a meeting and sends the sponsor a notification. A legacy slot that
was already synced to Google Calendar is updated there after booking; failures
are reported without undoing the platform booking.
