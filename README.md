# Amity Greens Farmer's Market Sponsorship Platform

Static HTML, CSS, and JavaScript frontend with a Node.js/Express API and MySQL
database. The API is in `backend/`; frontend pages are served as static files
from the repository root (for example, with the VS Code Live Server extension).

## Project layout

- `frontend/` contains the landing, authentication, organizer, and sponsor
  experiences, shared browser JavaScript, and shared brand assets.
- `backend/` contains the Express API, npm manifests, private environment
  configuration, and backend utility scripts.
- `database/` contains the MySQL schema, optional sample data, and migrations.
- `testing/jmeter/` separates JMeter plans, JTL results, HTML reports, and logs.
- `scripts/windows/` contains Windows startup and load-test helper scripts.
- `documentation/backend-setup.md` documents backend setup and local load tests.

## Getting started

1. Install Node.js 20 or newer and MySQL through XAMPP.
2. From the repository root, run `scripts/windows/start-backend.bat`. On first
   run, it creates `backend/.env` from the example; configure its values before
   starting the API.
3. Create the database and tables using `database/schema.sql`.
4. Open `Index.html` with a static web server such as VS Code Live Server. The
   default API origin is `http://localhost:3000`; `CLIENT_ORIGIN` must match the
   static server origin.

See [backend setup](documentation/backend-setup.md) for email, database,
security, and JMeter load-test details.

## Fixing large budget upload errors

If MySQL reports `ER_NET_PACKET_TOO_LARGE` when submitting an application with
a budget document, increase MySQL's packet limit. The backend accepts documents
up to 5 MB, so configure MySQL with some headroom:

1. In the XAMPP Control Panel, open **Config** for MySQL and edit `my.ini`.
2. Under the `[mysqld]` section, add or update:

   ```ini
   max_allowed_packet=64M
   ```

3. Save the file, stop and start MySQL from the XAMPP Control Panel, then
   restart the API with `scripts/windows/restart-backend.bat`.

Restarting only the backend does not change MySQL's packet limit.

## Configuration and test data

Keep `backend/.env` and `backend/env.test` private. They are excluded by the
backend Git ignore rules; only `backend/.env.example` is intended to be shared.
JMeter tests use a dedicated local load-test database and synthetic records;
never point them at production data.
