# Backend setup

The API stores sponsorship application details in MySQL. It can also submit each
application to a Google Form through the included Apps Script bridge.

## Start the backend

<<<<<<< HEAD
On Windows, run `start-backend.bat` from the project root. This starts the API
using the `npm start` script in this directory. Node.js 20 or newer and a
configured `backend/.env` file are required; the API also needs its MySQL
database available. To stop the current Node backend on its configured port
and start it again, run `restart-backend.bat` from the project root.

## Email verification

Email verification uses a six-digit, 30-minute OTP delivered through Brevo.
Set `BREVO_API_KEY` in `backend/.env` to a Brevo API key. The sender address
must be verified in Brevo; set it with `BREVO_SENDER_EMAIL`, or leave that
variable empty to use `amitygreens.org@gmail.com`. `BREVO_SENDER_NAME` defaults
to `AMITY Greens`. Verification emails use the subject “AMITY Greens – Email
Verification Code” and include the six-digit code, its 30-minute expiry, and a
reminder not to share it. Codes are always emailed; there is no local
development-code bypass. Login does not require a separate OTP. The
`email_verification_tokens` table stores only SHA-256 token hashes and their
creation, expiry, and use timestamps; used or expired records older than 30
days are purged at startup and daily. Existing databases should apply
`backend/database/migrations/20261104_add_email_verification_token_retention.sql`
to add the cleanup index. Email verification and password-reset codes share
this table but are separated by a `purpose` value. Existing databases should
also apply
`backend/database/migrations/20261104_add_password_reset_otp_purpose.sql`.
Only one unexpired code is issued per user and purpose. Repeated sign-in,
resend, or reset requests while a code is valid do not send another email;
the user should use the existing code. A new code can be sent after the
current code expires. Codes are stored as hashes, so the existing code cannot
be emailed again.

The forgot-password flow sends a separate six-digit reset code through Brevo.
The user must provide that code and a new password; reset codes cannot verify
an email address, and email-verification codes cannot reset a password.
Resetting the organizer account additionally requires
`ORGANIZER_PASSWORD_RESET_SECRET`, configured only in the backend's ignored
`.env` file. Set it to a private random secret of at least 16 characters and
share it with the organization head through a separate secure channel. It is
compared on the server in constant time and is never returned to the browser.
Do not use the example value or a short numeric code such as `141181`; a fixed
short code is easier to guess. If the secret is missing or too short, organizer
password reset is disabled and the API returns a configuration error.
=======
On Windows, run `start-backend.bat` from the project root. It checks for
Node.js 20 or newer, installs any missing npm dependencies, and starts the API
using the `npm start` script in this directory. If `backend/.env` is missing,
the script copies `.env.example` there and exits so you can configure its
required values before starting again. The API also needs its MySQL database
available.
>>>>>>> 19b09f7 (changed view to preview and download, fixed the scheduling for the organizer side)

## Database setup

`backend/database/schema.sql` creates the tables for a fresh MySQL database.
The API does not create the database or tables on startup; it only connects
using `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` from
`backend/.env`. For an existing database, apply only the migrations required
for its current schema before starting the API, including
`backend/database/migrations/20261018_archive_applications_after_30_days.sql`
for automatic application archiving and
`backend/database/migrations/20261019_add_application_meeting_availability.sql`
for application-specific meeting availability. Do not apply the obsolete
single-day scheduling migration described below. `backend/database/sample-data.sql`
is optional demo data and should not be loaded into production.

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
- `redirectory/sponsor.js` filters organizer-published slots by the sponsor's
  selected accepted application, preselects an application from notification
  links, and books a chosen slot.

## Sponsor applications

Sponsor applications and their selected budget outlines (up to 5 MB) are saved
directly to MySQL. No Google Form or Apps Script connection is used.
Organizers can review applications and download uploaded budget outlines from
the application review screen. Existing databases should apply
`backend/database/migrations/20261104_remove_google_forms_sync_metadata.sql`
to remove the unused Google Forms sync metadata columns.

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
