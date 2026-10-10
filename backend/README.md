# Backend setup

The API stores sponsorship application details in MySQL. It can also submit each
application to a Google Form through the included Apps Script bridge.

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

## Database migration

Apply the SQL files in `database/migrations/` to existing databases before
starting the updated API. Fresh databases created from `database/schema.sql`
already include these tables and columns. Profile images are stored in MySQL
and support JPEG, PNG, or WebP files up to 2 MB.

The development-only `database/sample-data.sql` seed creates varied future
meeting times and sponsor notifications for approved demo applications. Do not
run it against production data.

Organizer meeting and availability saves reject overlapping timed calendar
entries with HTTP 409 and identify the conflicting event and time. All-day
budget entries do not block timed meetings.

Organizers publish sponsor availability from `organizer-pov/schedule-availability.html`.
Each published slot is stored in the application calendar, with its location
chosen by the organizer; Google Calendar is not required to publish it.
Authenticated sponsors can view open slots at `sponsor-pov/scheduling-meeting.html`
and book one only for an approved application they own. Booking atomically marks
the slot as a meeting and sends the sponsor a notification. A legacy slot that
was already synced to Google Calendar is updated there after booking; failures
are reported without undoing the platform booking.
