# Amity Greens

## Run locally with Docker

The local deployment runs the website, API, and MySQL database together. Each
computer keeps its own database; this setup does not synchronize data between
computers.

1. Install Git and Docker Desktop (Windows or macOS), or Docker Engine with
   Docker Compose (Linux).
2. Clone this repository and check out the branch you want to run.
3. Copy `backend/.env.example` to `backend/.env`. Set a private database
   password and a long random `JWT_SECRET`. Add your Brevo API key and a
   verified `BREVO_SENDER_EMAIL` to enable verification emails. Keep this file
   private; it is ignored by Git.
4. From the repository root, start the system:

   ```sh
   docker compose --env-file backend/.env up --build
   ```

5. Open `http://localhost:3000/`. The API is available at
   `http://localhost:3000/api/health`.

The database is initialized automatically on first startup and stored in a
Docker volume. New, safe database migrations run before the API starts.
Destructive migrations are not silently applied. The legacy Google Forms
metadata cleanup can be run explicitly with:

```sh
docker compose --env-file backend/.env run --rm app npm run db:migrate -- --allow-destructive
```

### Pulling branch updates

After switching branches or pulling changes, rebuild and start as usual:

```sh
git pull
docker compose --env-file backend/.env up --build
```

New migration files run automatically on startup. Do not edit migrations that
have already been applied; add a new migration file for schema changes. The
obsolete `20261018_restrict_schedules_to_single_day.sql` migration is always
skipped. Back up important data before deploying a branch with migrations.

Stop the services with `Ctrl+C` or `docker compose down`; both preserve the
database volume. **Do not run `docker compose down --volumes` unless you intend
to permanently delete this computer's local database.**

## Run with an existing local MySQL installation

Node.js 20 or newer and a running MySQL server are required. Copy
`backend/.env.example` to `backend/.env`, set the database connection and
application secrets, then run `npm ci` followed by `npm run db:setup` from
`backend/`. On Windows, `start-backend.bat` installs missing dependencies and
performs setup before starting the API. The frontend and API are served
together at `http://localhost:3000/`.

See [backend/README.md](./backend/README.md) for backend behavior and database
details.
