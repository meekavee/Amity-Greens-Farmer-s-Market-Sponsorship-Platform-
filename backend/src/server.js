require("dotenv").config();

// External services and server configuration.
const bcrypt = require("bcryptjs");
const cors = require("cors");
const crypto = require("crypto");
const ExcelJS = require("exceljs");
const express = require("express");
const helmet = require("helmet");
const net = require("node:net");
const { rateLimit } = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const mysql = require("mysql2/promise");
const { google } = require("googleapis");
const { performance } = require("node:perf_hooks");
const createSingleFlightTask = require("./application-archive-maintenance");

const app = express();
const port = Number(process.env.PORT || 3000);
const jwtSecret = process.env.JWT_SECRET;
const localLoadTestMode = process.env.NODE_ENV === "loadtest";
const allowLocalLoadTestRateLimit = process.env.ALLOW_LOCAL_LOAD_TEST_RATE_LIMIT === "true";
const configuredLoadTestApiLimit = Number(process.env.LOCAL_LOAD_TEST_API_LIMIT);
const hasConfiguredLoadTestAuthLimit = process.env.LOCAL_LOAD_TEST_AUTH_LIMIT !== undefined;
const configuredLoadTestAuthLimit = Number(process.env.LOCAL_LOAD_TEST_AUTH_LIMIT);
const databaseHost = process.env.DB_HOST || "127.0.0.1";
const isLocalLoadTestDatabase = /^amity_greens_loadtest_[a-z0-9_]+$/.test(process.env.DB_NAME || "");
const performanceInstrumentationEnabled = process.env.PERFORMANCE_INSTRUMENTATION === "true"
  && ["development", "loadtest"].includes(process.env.NODE_ENV);

if (allowLocalLoadTestRateLimit && !localLoadTestMode) {
  throw new Error("The load-test API rate-limit override requires NODE_ENV=loadtest.");
}
if (localLoadTestMode && !isLocalLoadTestDatabase) {
  throw new Error("Load-test mode requires a dedicated DB_NAME beginning with amity_greens_loadtest_.");
}
if (localLoadTestMode && !["127.0.0.1", "localhost", "::1"].includes(databaseHost.toLowerCase())) {
  throw new Error("Load-test mode requires a local DB_HOST (127.0.0.1, localhost, or ::1).");
}
if (allowLocalLoadTestRateLimit
  && (!Number.isSafeInteger(configuredLoadTestApiLimit) || configuredLoadTestApiLimit <= 300)) {
  throw new Error("LOCAL_LOAD_TEST_API_LIMIT must be an integer greater than 300.");
}
if (localLoadTestMode && allowLocalLoadTestRateLimit && hasConfiguredLoadTestAuthLimit
  && (!Number.isSafeInteger(configuredLoadTestAuthLimit) || configuredLoadTestAuthLimit < 1)) {
  throw new Error("LOCAL_LOAD_TEST_AUTH_LIMIT must be a positive integer.");
}
const apiRequestLimit = allowLocalLoadTestRateLimit ? configuredLoadTestApiLimit : 300;
const isLoopbackAddress = (address) => {
  const normalizedAddress = typeof address === "string"
    ? address.toLowerCase().replace(/^::ffff:/, "")
    : "";
  return normalizedAddress === "::1"
    || (net.isIP(normalizedAddress) === 4 && normalizedAddress.startsWith("127."));
};
const getAuthenticationRequestLimit = (request) => {
  if (localLoadTestMode
    && allowLocalLoadTestRateLimit
    && hasConfiguredLoadTestAuthLimit
    && isLoopbackAddress(request.socket.remoteAddress)) {
    return configuredLoadTestAuthLimit;
  }
  return 20;
};

if (!jwtSecret) {
  throw new Error("JWT_SECRET must be set in the backend .env file.");
}

const pool = mysql.createPool({
  host: databaseHost,
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || "amity_greens",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

const logPerformanceEvent = (event, fields = {}) => {
  if (!performanceInstrumentationEnabled) return;

  console.log(JSON.stringify({
    type: "backend_performance",
    event,
    timestamp: new Date().toISOString(),
    ...fields
  }));
};

const getSafeErrorFields = (error) => {
  const errorName = error && typeof error.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
  const errorCode = error && typeof error.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : undefined;

  return { errorName, ...(errorCode ? { errorCode } : {}) };
};

const executeMeasuredQuery = async ({
  endpoint,
  jobId,
  queryName,
  requestId,
  query,
  parameters = []
}) => {
  if (!performanceInstrumentationEnabled || (!requestId && !jobId)) {
    return pool.execute(query, parameters);
  }

  const context = {
    ...(endpoint ? { endpoint } : {}),
    ...(jobId ? { jobId } : {}),
    queryName,
    ...(requestId ? { requestId } : {})
  };
  const acquisitionStartedAt = performance.now();
  let connection;

  try {
    connection = await pool.getConnection();
  } catch (error) {
    logPerformanceEvent("db.connection_acquire.complete", {
      ...context,
      durationMs: Number((performance.now() - acquisitionStartedAt).toFixed(2)),
      outcome: "error",
      ...getSafeErrorFields(error)
    });
    throw error;
  }

  logPerformanceEvent("db.connection_acquire.complete", {
    ...context,
    durationMs: Number((performance.now() - acquisitionStartedAt).toFixed(2)),
    outcome: "success"
  });

  const queryStartedAt = performance.now();
  try {
    const result = await connection.execute(query, parameters);
    logPerformanceEvent("db.query.complete", {
      ...context,
      durationMs: Number((performance.now() - queryStartedAt).toFixed(2)),
      outcome: "success"
    });
    return result;
  } catch (error) {
    logPerformanceEvent("db.query.complete", {
      ...context,
      durationMs: Number((performance.now() - queryStartedAt).toFixed(2)),
      outcome: "error",
      ...getSafeErrorFields(error)
    });
    throw error;
  } finally {
    connection.release();
  }
};

const organizerEmail = "amitygreens.org@gmail.com";
const googleCalendarScopes = ["https://www.googleapis.com/auth/calendar"];

const getGoogleOAuthClient = () => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REDIRECT_URI) {
    throw new Error("Google Calendar OAuth is not configured.");
  }

  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
};

const getUserGoogleCalendar = async (userId) => {
  const [storedTokens] = await pool.execute(
    "SELECT access_token, refresh_token, expiry_date FROM google_calendar_tokens WHERE user_id = ?",
    [userId]
  );
  if (!storedTokens[0]) return null;

  const oauthClient = getGoogleOAuthClient();
  oauthClient.setCredentials(storedTokens[0]);
  return google.calendar({ version: "v3", auth: oauthClient });
};

const createNotification = async (executor, {
  userId,
  type,
  title,
  message,
  applicationId = null,
  calendarEventId = null
}) => executor.execute(
  `INSERT INTO notifications
    (user_id, notification_type, title, message, related_application_id, related_calendar_event_id)
   VALUES (?, ?, ?, ?, ?, ?)`,
  [userId, type, title, message, applicationId, calendarEventId]
);

<<<<<<< HEAD
const findCalendarConflict = async (
  connection,
  startsAt,
  endsAt,
  excludeEventId = null,
  excludeSummary = null,
  category = null
) => {
  const excludedEventClause = excludeEventId === null ? "" : "AND events.id <> ?";
  const excludedSummaryClause = excludeSummary === null ? "" : "AND events.summary <> ?";
  const categoryClause = category === null
    ? ""
    : `AND (
         COALESCE(applications.category, transactions.category, events.category) IS NULL
         OR COALESCE(applications.category, transactions.category, events.category) = ?
       )`;
  const parameters = [endsAt, startsAt];
  if (excludeEventId !== null) parameters.push(excludeEventId);
  if (excludeSummary !== null) parameters.push(excludeSummary);
  if (category !== null) parameters.push(category);
=======
const findCalendarConflict = async (connection, startsAt, endsAt, excludeEventId = null, excludeSummary = null) => {
  const excludedEventClause = excludeEventId === null ? "" : "AND id <> ?";
  const excludedSummaryClause = excludeSummary === null ? "" : "AND summary <> ?";
  const parameters = [endsAt, startsAt];
  if (excludeEventId !== null) parameters.push(excludeEventId);
  if (excludeSummary !== null) parameters.push(excludeSummary);
>>>>>>> f01c1e99ef06dfafdb8969ab55e9c8fc665fd5d9
  const [events] = await connection.execute(
    `SELECT events.id, events.summary, events.starts_at, events.ends_at,
            COALESCE(applications.category, transactions.category, events.category) AS category
     FROM calendar_events AS events
     LEFT JOIN sponsorship_applications AS applications
       ON applications.id = COALESCE(events.application_id, events.availability_application_id)
     LEFT JOIN budget_transactions AS transactions
       ON transactions.calendar_event_id = events.id
     WHERE events.starts_at < ? AND events.ends_at > ?
       ${excludedEventClause}
       ${excludedSummaryClause}
<<<<<<< HEAD
       ${categoryClause}
     ORDER BY events.starts_at
=======
     ORDER BY starts_at
>>>>>>> f01c1e99ef06dfafdb8969ab55e9c8fc665fd5d9
     LIMIT 1
     FOR UPDATE`,
    parameters
  );
  return events[0] || null;
};

const findNextBusinessMeetingPeriod = async (connection, event) => {
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at);
  const duration = end.getTime() - start.getTime();
  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: meetingClosingTimeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(start);
  const time = timeParts
    .filter(({ type }) => ["hour", "minute", "second"].includes(type))
    .map(({ value }) => value)
    .join(":");
  const currentDate = getManilaDateKey(start);
  const [year, month, day] = currentDate.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1, day + 1));

  for (let attempt = 0; attempt < 370; attempt += 1) {
    const dateKey = cursor.toISOString().slice(0, 10);
    if (isMeetingBusinessDay(dateKey)) {
      const newStart = createManilaDateTime(dateKey, time);
      const newEnd = new Date(newStart.getTime() + duration);
      if (newStart > new Date() && isValidMeetingPeriod(newStart, newEnd)) {
        const conflict = await findCalendarConflict(connection, newStart, newEnd, event.id, null, event.category);
        if (!conflict) return { startsAt: newStart, endsAt: newEnd };
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return null;
};

const sendCalendarConflict = (response, event) => {
  const startsAt = new Date(event.starts_at);
  const endsAt = new Date(event.ends_at);
  const categoryDetail = event.category
    ? ` in the same ${event.category} sponsorship category`
    : " with no sponsorship category assigned";
  const conflictTime = `${startsAt.toLocaleString()}–${endsAt.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  })}`;
  return response.status(409).json({
    error: `This time overlaps with "${event.summary}"${categoryDetail} (${conflictTime}). Choose another time or sponsorship category.`,
    conflict: {
      eventId: event.id,
      summary: event.summary,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString()
    }
  });
};

const sponsorAvailabilitySummary = "Amity Greens Sponsor Meeting Availability";
const meetingClosingTimeZone = "Asia/Manila";
const meetingClosingTimeSeconds = 18 * 60 * 60;
const meetingClockFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: meetingClosingTimeZone,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
});

const getClockTimeInSeconds = (date) => {
  const parts = meetingClockFormatter.formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  return values.hour * 3600 + values.minute * 60 + values.second;
};

const isWithinMeetingHours = (startsAt, endsAt) =>
  getClockTimeInSeconds(startsAt) < meetingClosingTimeSeconds
  && getClockTimeInSeconds(endsAt) <= meetingClosingTimeSeconds;
const getManilaDateKey = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: meetingClosingTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const getManilaWeekday = (date) => new Intl.DateTimeFormat("en-US", {
  timeZone: meetingClosingTimeZone,
  weekday: "short"
}).format(date);
const getOccupiedManilaDates = (startsAt, endsAt) => {
  const finalOccupiedInstant = new Date(endsAt.getTime() - 1);
  const [startYear, startMonth, startDay] = getManilaDateKey(startsAt).split("-").map(Number);
  const [endYear, endMonth, endDay] = getManilaDateKey(finalOccupiedInstant).split("-").map(Number);
  const cursor = new Date(Date.UTC(startYear, startMonth - 1, startDay));
  const finalDate = new Date(Date.UTC(endYear, endMonth - 1, endDay));
  const dates = [];

  while (cursor <= finalDate) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
};
const isMeetingBusinessDay = (dateKey) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday >= 1 && weekday <= 4;
};
const isValidMeetingPeriod = (startsAt, endsAt) =>
  endsAt > startsAt
  && isWithinMeetingHours(startsAt, endsAt)
  && getOccupiedManilaDates(startsAt, endsAt).every(isMeetingBusinessDay);
const createManilaDateTime = (dateKey, timeParts) =>
  new Date(`${dateKey}T${timeParts}+08:00`);

const allowedOrigins = new Set([
  process.env.CLIENT_ORIGIN,
  "http://localhost:5500",
  "http://127.0.0.1:5500"
].filter(Boolean));

app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Origin is not allowed by CORS."));
  }
}));
if (performanceInstrumentationEnabled) {
  app.use((request, response, next) => {
    if (request.method !== "GET") return next();

    const endpoint = request.path === "/api/applications"
      ? "applications"
      : request.path === "/api/dashboard/report"
        ? "dashboard_report"
        : null;
    if (!endpoint) return next();

    const requestId = crypto.randomUUID();
    const startedAt = performance.now();
    let responseFinished = false;
    request.performanceContext = { endpoint, requestId };

    logPerformanceEvent("request.start", { endpoint, requestId });
    response.once("finish", () => {
      responseFinished = true;
      logPerformanceEvent("request.complete", {
        endpoint,
        requestId,
        durationMs: Number((performance.now() - startedAt).toFixed(2)),
        statusCode: response.statusCode,
        outcome: response.statusCode >= 500
          ? "http_error"
          : response.statusCode >= 400
            ? "http_rejection"
            : "success"
      });
    });
    response.once("close", () => {
      if (responseFinished) return;
      responseFinished = true;
      logPerformanceEvent("request.client_closed", {
        endpoint,
        requestId,
        durationMs: Number((performance.now() - startedAt).toFixed(2)),
        statusCode: response.statusCode,
        outcome: "client_disconnected_before_response"
      });
    });

    return next();
  });
}
app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: apiRequestLimit,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_request, response) => response.status(429).json({
    error: "Too many requests. Please try again later."
  })
}));
app.use("/api/auth", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: getAuthenticationRequestLimit,
  standardHeaders: false,
  legacyHeaders: false,
  handler: (_request, response) => response.status(429).json({
    error: "Too many authentication requests. Please try again later."
  })
}));
app.use(express.json({ limit: "8mb" }));

// Shared authentication, authorization, and input validation helpers.
const sendError = (response, status, message) => {
  response.status(status).json({ error: message });
};

const createToken = (user) => jwt.sign(
  { sub: user.id, role: user.role, email: user.email },
  jwtSecret,
  { expiresIn: "2h" }
);

const requireAuth = (request, response, next) => {
  const authorization = request.headers.authorization || "";
  const [scheme, token] = authorization.split(" ");

  if (scheme !== "Bearer" || !token) {
    return sendError(response, 401, "Authentication is required.");
  }

  try {
    request.user = jwt.verify(token, jwtSecret);
    return next();
  } catch {
    return sendError(response, 401, "The authentication token is invalid or expired.");
  }
};

const requireRole = (...roles) => (request, response, next) => {
  if (!roles.includes(request.user.role)) {
    return sendError(response, 403, "You are not authorized to perform this action.");
  }

  return next();
};

const isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;
const getUserRole = (email, role) => normalizeEmail(email) === organizerEmail ? "organizer" : role;
const isValidDateOnly = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const normalizeBudgetAmount = (value) => {
  const amount = typeof value === "number" ? String(value) : value;
  if (typeof amount !== "string") return null;

  const normalizedAmount = amount.replace(/[₱,\s]/g, "");
  return /^\d{1,10}(?:\.\d{1,2})?$/.test(normalizedAmount) && Number(normalizedAmount) > 0
    ? normalizedAmount
    : null;
};

const normalizeEmail = (email) => typeof email === "string" ? email.trim().toLowerCase() : "";
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const hashVerificationToken = (token) => crypto
  .createHash("sha256")
  .update(token)
  .digest("hex");

const getOrganizerPasswordResetSecret = () => {
  const secret = process.env.ORGANIZER_PASSWORD_RESET_SECRET;
  const secretLength = typeof secret === "string" ? Buffer.byteLength(secret, "utf8") : 0;
  return secretLength >= 16 && secretLength <= 128
    ? secret
    : null;
};

const isValidOrganizerPasswordResetSecret = (candidate, expected) => {
  if (typeof candidate !== "string") return false;
  const candidateBuffer = Buffer.from(candidate, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  return candidateBuffer.length <= 128
    && candidateBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(candidateBuffer, expectedBuffer);
};

const createVerificationToken = () => String(crypto.randomInt(100000, 1000000));

const sendVerificationEmail = async (email, token, purpose = "email_verification") => {
  if (!process.env.BREVO_API_KEY) {
    throw new Error("Brevo is not configured. Set BREVO_API_KEY in backend/.env.");
  }

  const isPasswordReset = purpose === "password_reset";
  const subject = isPasswordReset
    ? "Amity Greens – Password Reset Code"
    : "Amity Greens – Email Verification Code";
  const heading = isPasswordReset
    ? "Reset your password"
    : "Please verify your email address";
  const intro = isPasswordReset
    ? "Use this code to reset your Amity Greens account password:"
    : "To verify your email address and secure your account, please use the verification code below:";
  const completion = isPasswordReset
    ? "Enter this code on the Amity Greens website to reset your password."
    : "Enter this code on the Amity Greens website to complete your email verification.";
  const codeLabel = isPasswordReset ? "Password Reset Code" : "Verification Code";

  const brevoResponse = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      sender: {
        name: process.env.BREVO_SENDER_NAME || "Amity Greens",
        email: process.env.BREVO_SENDER_EMAIL || organizerEmail
      },
      to: [{ email }],
      subject,
      textContent: [
        "Amity Greens",
        "",
        heading,
        "",
        intro,
        "",
        `Your Amity Greens ${codeLabel}: ${token}`,
        "",
        completion,
        "This code is valid for 30 minutes and can only be used once.",
        "",
        "Please don't share this code with anyone. Amity Greens will never ask for it over the phone or via email.",
        "",
        "Thanks,",
        "",
        "The Amity Greens Team"
      ].join("\n"),
      htmlContent: `
        <html lang="en">
          <body style="margin: 0; padding: 24px 12px; background-color: #f6f8f6; font-family: Arial, Helvetica, sans-serif; color: #24292f;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
              <tr>
                <td align="center">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 560px; border-collapse: collapse;">
                    <tr>
                      <td align="center" style="padding: 8px 0 20px; color: #2f6b3b; font-size: 20px; font-weight: 700;">
                        <span aria-hidden="true">🌿</span> Amity Greens
                      </td>
                    </tr>
                    <tr>
                      <td align="center" style="padding: 0 12px 20px; font-size: 26px; line-height: 1.3; font-weight: 400;">
                        ${heading}
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 20px; border: 1px solid #d8ded9; border-radius: 8px; background-color: #ffffff; font-size: 16px; line-height: 1.5;">
                        <p style="margin: 0 0 16px;">${intro}</p>
                        <p style="margin: 0 0 20px; color: #57645a;">Your Amity Greens ${codeLabel}:</p>
                        <p style="margin: 0 0 20px; text-align: center; color: #24292f; font-size: 30px; letter-spacing: 6px; font-weight: 500;">${token}</p>
                        <p style="margin: 0 0 16px;">${completion}</p>
                        <p style="margin: 0 0 16px;">This code is valid for 30 minutes and can only be used once.</p>
                        <p style="margin: 0 0 16px;"><strong>Please don't share this code with anyone.</strong> Amity Greens will never ask for it over the phone or via email.</p>
                        <p style="margin: 0;">Thanks,<br>The Amity Greens Team</p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </body>
        </html>
      `
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!brevoResponse.ok) {
    const errorDetails = (await brevoResponse.text()).slice(0, 500);
    throw new Error(`Brevo email delivery failed with HTTP ${brevoResponse.status}: ${errorDetails}`);
  }
};

// Email verification token lifecycle and application lookup helpers.
const issueVerificationToken = async (userId, email, purpose = "email_verification") => {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [users] = await connection.execute(
      "SELECT id FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );
    if (users.length === 0) {
      throw new Error("Cannot issue an email code for a missing user.");
    }

    await connection.execute(
      `UPDATE email_verification_tokens
       SET used_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND purpose = ? AND used_at IS NULL
         AND expires_at <= CURRENT_TIMESTAMP`,
      [userId, purpose]
    );

    const [activeTokens] = await connection.execute(
      `SELECT id, attempt_count, locked_at FROM email_verification_tokens
       WHERE user_id = ? AND purpose = ? AND used_at IS NULL
         AND expires_at > CURRENT_TIMESTAMP
       LIMIT 1 FOR UPDATE`,
      [userId, purpose]
    );

    if (activeTokens.length > 0) {
      await connection.commit();
      transactionStarted = false;
      return {
        alreadyActive: true,
        locked: Boolean(activeTokens[0].locked_at) || Number(activeTokens[0].attempt_count) >= 3
      };
    }

    const token = createVerificationToken();
    await connection.execute(
      `INSERT INTO email_verification_tokens (user_id, token_hash, purpose, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
      [userId, hashVerificationToken(token), purpose]
    );

    await sendVerificationEmail(email, token, purpose);
    await connection.commit();
    transactionStarted = false;
    return { alreadyActive: false };
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }
    throw error;
  } finally {
    connection.release();
  }
};

const recordFailedVerificationAttempt = async (connection, token) => {
  const attemptCount = Number(token.attempt_count) + 1;
  const locked = attemptCount >= 3;
  await connection.execute(
    `UPDATE email_verification_tokens
     SET attempt_count = ?, locked_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE locked_at END
     WHERE id = ?`,
    [attemptCount, locked, token.id]
  );
  return locked;
};

const purgeOldVerificationTokens = async () => {
  await pool.execute(
    `DELETE FROM email_verification_tokens
     WHERE created_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY)
       AND (used_at IS NOT NULL OR expires_at <= CURRENT_TIMESTAMP)`
  );
};

const purgeExpiredUnverifiedUsers = async () => {
  await pool.execute(
    `DELETE FROM users
     WHERE email_verified = FALSE
       AND created_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR)`
  );
};

const getApplication = async (applicationId) => {
  const [rows] = await pool.execute(
    `SELECT
      a.id,
      a.sponsor_id,
      a.category,
      a.details,
      a.proposed_amount,
      a.budget_reference,
      a.budget_outline_mime_type,
      a.budget_outline_data IS NOT NULL AS has_budget_outline,
      a.status,
      a.archived_at,
      a.archive_reason,
      a.submitted_at,
      a.updated_at,
      COALESCE(a.contact_email, u.email) AS contact_email,
      COALESCE(a.contact_email, u.email) AS sponsor_email,
      COALESCE(a.company_name, p.company_name) AS company_name,
      COALESCE(a.representative_name, p.representative_name) AS representative_name,
      COALESCE(a.phone, p.phone) AS sponsor_phone
    FROM sponsorship_applications a
    INNER JOIN users u ON u.id = a.sponsor_id
    LEFT JOIN sponsor_profiles p ON p.user_id = a.sponsor_id
    WHERE a.id = ?`,
    [applicationId]
  );

  return rows[0];
};

// Health check and account authentication endpoints.
app.get("/api/health", async (request, response) => {
  try {
    await pool.query("SELECT 1");
    return response.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error(error);
    return response.status(503).json({ status: "error", database: "unavailable" });
  }
});

app.post("/api/auth/register", async (request, response, next) => {
  try {
    const email = normalizeEmail(request.body.email);
    const password = request.body.password;
    const requestedRole = request.body.role === "organizer" ? "organizer" : "sponsor";

    if (requestedRole === "organizer" && email !== organizerEmail) {
      return sendError(response, 403, "Organizer registration is restricted to the authorized organizer account.");
    }

    const role = email === organizerEmail ? "organizer" : "sponsor";

    if (!isValidEmail(email) || typeof password !== "string" || password.length < 8) {
      return sendError(response, 400, "A valid email and password of at least 8 characters are required.");
    }

    const [existingUsers] = await pool.execute("SELECT id FROM users WHERE email = ?", [email]);
    if (existingUsers.length > 0) {
      return sendError(response, 409, "An account with that email already exists.");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute(
      "INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)",
      [email, passwordHash, role]
    );

    const user = { id: result.insertId, email, role };
    try {
      await issueVerificationToken(user.id, user.email, "email_verification");
    } catch (emailError) {
      console.error(emailError);
      await pool.execute("DELETE FROM users WHERE id = ?", [user.id]);
      return response.status(503).json({
        error: "Could not send the verification email. Check BREVO_API_KEY and BREVO_SENDER_EMAIL in backend/.env, then try again."
      });
    }

    return response.status(201).json({
      user,
      verificationRequired: true
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/resend-verification", async (request, response, next) => {
  try {
    const email = normalizeEmail(request.body.email);

    if (!email) {
      return sendError(response, 400, "Email is required.");
    }

    const [users] = await pool.execute(
      "SELECT id, email, email_verified FROM users WHERE email = ?",
      [email]
    );
    const user = users[0];

    if (!user || user.email_verified) {
      return response.json({
        message: "If an unverified account exists, a verification code is available. Use a code received within the last 30 minutes; another email is sent only after it expires."
      });
    }

    try {
      await issueVerificationToken(user.id, user.email, "email_verification");
    } catch (emailError) {
      console.error("Could not resend the email verification code.", emailError);
      return response.status(503).json({
        error: "Could not send the verification email. Check the email service configuration and try again."
      });
    }

    return response.json({
      message: "If an unverified account exists, a verification code is available. Use a code received within the last 30 minutes; another email is sent only after it expires."
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/forgot-password", async (request, response, next) => {
  try {
    const email = normalizeEmail(request.body.email);
    if (!isValidEmail(email)) {
      return sendError(response, 400, "Enter a valid email address.");
    }

    const [users] = await pool.execute(
      "SELECT id, email, email_verified FROM users WHERE email = ?",
      [email]
    );
    const user = users[0];

    if (user?.email_verified) {
      if (normalizeEmail(user.email) === organizerEmail && !getOrganizerPasswordResetSecret()) {
        console.error("Organizer password reset is unavailable: ORGANIZER_PASSWORD_RESET_SECRET must be configured with at least 16 characters.");
        return response.status(503).json({
          error: "Organization password reset is not allowed without proper authorization . Contact the system administrator."
        });
      }

      try {
        await issueVerificationToken(user.id, user.email, "password_reset");
      } catch (emailError) {
        console.error("Could not send the password reset code.", emailError);
        return response.status(503).json({
          error: "Could not send the password reset email. Check the email service configuration and try again."
        });
      }
    }

    return response.json({
      message: "If a verified account exists for that email, a reset code is available. Use a code received within the last 30 minutes; another email is sent only after it expires."
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/reset-password", async (request, response, next) => {
  let connection;
  let transactionStarted = false;
  try {
    const email = normalizeEmail(request.body.email);
    const token = typeof request.body.token === "string" ? request.body.token.trim() : "";
    const password = request.body.password;
    const organizerPasswordResetSecret = request.body.organizerPasswordResetSecret;

    if (!isValidEmail(email) || !/^\d{6}$/.test(token)
      || typeof password !== "string" || password.length < 8) {
      return sendError(response, 400, "Enter a valid email, six-digit reset code, and password of at least 8 characters.");
    }

    const isOrganizerAccount = email === organizerEmail;
    const expectedOrganizerSecret = isOrganizerAccount
      ? getOrganizerPasswordResetSecret()
      : null;
    if (isOrganizerAccount && !expectedOrganizerSecret) {
      console.error("Organizer password reset is unavailable: ORGANIZER_PASSWORD_RESET_SECRET must be configured with at least 16 characters.");
      return response.status(503).json({
        error: "Organization password reset is not configured. Contact the system administrator."
      });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [tokens] = await connection.execute(
      `SELECT tokens.id, tokens.user_id, tokens.token_hash, tokens.attempt_count, tokens.locked_at
       FROM email_verification_tokens AS tokens
       INNER JOIN users ON users.id = tokens.user_id
       WHERE users.email = ? AND tokens.purpose = 'password_reset'
         AND tokens.used_at IS NULL AND tokens.expires_at > NOW()
       FOR UPDATE`,
      [email]
    );
    const resetToken = tokens[0];

    if (!resetToken || resetToken.locked_at || Number(resetToken.attempt_count) >= 3) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(response, 400, "The password reset code is invalid, expired, or has reached the three-attempt limit.");
    }

    if (resetToken.token_hash !== hashVerificationToken(token)) {
      await recordFailedVerificationAttempt(connection, resetToken);
      await connection.commit();
      transactionStarted = false;
      return sendError(response, 400, "The password reset code is invalid, expired, or has reached the three-attempt limit.");
    }

    if (isOrganizerAccount
      && !isValidOrganizerPasswordResetSecret(organizerPasswordResetSecret, expectedOrganizerSecret)) {
      await connection.rollback();
      transactionStarted = false;
      return response.status(403).json({
        error: "The organization authorization code is required or incorrect.",
        code: "ORGANIZER_AUTH_REQUIRED"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await connection.execute("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, resetToken.user_id]);
    await connection.execute(
      `UPDATE email_verification_tokens
       SET used_at = CURRENT_TIMESTAMP
       WHERE id = ? OR (user_id = ? AND purpose = 'password_reset' AND used_at IS NULL)`,
      [resetToken.id, resetToken.user_id]
    );
    await connection.commit();
    transactionStarted = false;

    return response.json({ message: "Password reset successfully. You can now sign in with your new password." });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    return next(error);
  } finally {
    connection?.release();
  }
});

app.post("/api/auth/verify-email", async (request, response, next) => {
  let connection;
  let transactionStarted = false;
  try {
    const email = normalizeEmail(request.body.email);
    const token = typeof request.body.token === "string" ? request.body.token.trim() : "";

    if (!isValidEmail(email) || !/^\d{6}$/.test(token)) {
      return sendError(response, 400, "Verification token is required.");
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [tokens] = await connection.execute(
      `SELECT tokens.id, tokens.user_id, tokens.token_hash, tokens.attempt_count, tokens.locked_at
       FROM email_verification_tokens AS tokens
       INNER JOIN users ON users.id = tokens.user_id
       WHERE users.email = ? AND tokens.purpose = 'email_verification'
         AND tokens.used_at IS NULL AND tokens.expires_at > NOW()
       FOR UPDATE`,
      [email]
    );
    const verification = tokens[0];

    if (!verification || verification.locked_at || Number(verification.attempt_count) >= 3) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(response, 400, "The verification code is invalid, expired, or has reached the three-attempt limit.");
    }

    if (verification.token_hash !== hashVerificationToken(token)) {
      await recordFailedVerificationAttempt(connection, verification);
      await connection.commit();
      transactionStarted = false;
      return sendError(response, 400, "The verification code is invalid, expired, or has reached the three-attempt limit.");
    }

    await connection.execute("UPDATE users SET email_verified = TRUE WHERE id = ?", [verification.user_id]);
    await connection.execute("UPDATE email_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?", [verification.id]);
    await connection.commit();
    transactionStarted = false;

    return response.json({ message: "Email address verified successfully." });
  } catch (error) {
    return next(error);
  } finally {
    if (connection && transactionStarted) await connection.rollback();
    connection?.release();
  }
});

app.post("/api/auth/login", async (request, response, next) => {
  try {
    const email = normalizeEmail(request.body.email);
    const password = request.body.password;

    if (!email || typeof password !== "string") {
      return sendError(response, 400, "Email and password are required.");
    }

    const [users] = await pool.execute(
      "SELECT id, email, password_hash, role, email_verified FROM users WHERE email = ?",
      [email]
    );
    const user = users[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return sendError(response, 401, "Invalid email or password.");
    }

    if (!user.email_verified) {
      let alreadyActive;
      let codeLocked;
      try {
        ({ alreadyActive, locked: codeLocked } = await issueVerificationToken(user.id, user.email, "email_verification"));
      } catch (emailError) {
        console.error("Could not send an email verification code during sign in.", emailError);
        return response.status(503).json({
          error: "Your email is not verified, and a verification code could not be sent. Check the email service configuration and try again."
        });
      }

      return response.status(403).json({
        error: codeLocked
          ? "This verification code has reached the three-attempt limit. Request another code after it expires."
          : alreadyActive
          ? "A verification code is already active. Check your email and use that code; it remains valid for up to 30 minutes."
          : "A verification code has been sent to your email.",
        verificationRequired: true,
        verificationCodeStatus: codeLocked ? "locked" : alreadyActive ? "active" : "sent"
      });
    }

    const publicUser = {
      id: user.id,
      email: user.email,
      role: getUserRole(user.email, user.role),
      emailVerified: Boolean(user.email_verified)
    };

    return response.json({ user: publicUser, token: createToken(publicUser) });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/logout", requireAuth, (request, response) => {
  response.json({ message: "Sign out recorded. Remove the token from the client." });
});

// Authenticated user and sponsor profile endpoints.
app.get("/api/me", requireAuth, async (request, response, next) => {
  try {
    const [users] = await pool.execute(
      "SELECT id, email, role, email_verified, created_at, updated_at FROM users WHERE id = ?",
      [request.user.sub]
    );

    if (!users[0]) {
      return sendError(response, 404, "User account not found.");
    }

    const user = users[0];
    return response.json({ user: { ...user, role: getUserRole(user.email, user.role) } });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/profile/image", requireAuth, async (request, response, next) => {
  try {
    const [users] = await pool.execute(
      "SELECT profile_image_data, profile_image_mime_type FROM users WHERE id = ?",
      [request.user.sub]
    );

    if (!users[0]?.profile_image_data || !users[0].profile_image_mime_type) {
      return sendError(response, 404, "No profile image has been uploaded.");
    }

    response.set({
      "Cache-Control": "private, no-store",
      "Content-Type": users[0].profile_image_mime_type,
      "X-Content-Type-Options": "nosniff"
    });
    return response.send(users[0].profile_image_data);
  } catch (error) {
    return next(error);
  }
});

app.put("/api/profile/image", requireAuth, async (request, response, next) => {
  try {
    const { imageData, mimeType } = request.body;
    const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (typeof imageData !== "string"
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(imageData)
      || !allowedMimeTypes.has(mimeType)) {
      return sendError(response, 400, "Upload a valid JPEG, PNG, or WebP image.");
    }

    const imageBuffer = Buffer.from(imageData, "base64");
    const isPng = mimeType === "image/png"
      && imageBuffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isJpeg = mimeType === "image/jpeg"
      && imageBuffer[0] === 0xff
      && imageBuffer[1] === 0xd8
      && imageBuffer[2] === 0xff;
    const isWebp = mimeType === "image/webp"
      && imageBuffer.toString("ascii", 0, 4) === "RIFF"
      && imageBuffer.toString("ascii", 8, 12) === "WEBP";

    if (imageBuffer.length === 0 || imageBuffer.length > 2 * 1024 * 1024) {
      return sendError(response, 400, "Profile images must be no larger than 2 MB.");
    }
    if (!isPng && !isJpeg && !isWebp) {
      return sendError(response, 400, "The uploaded file does not match its image type.");
    }

    await pool.execute(
      "UPDATE users SET profile_image_data = ?, profile_image_mime_type = ? WHERE id = ?",
      [imageBuffer, mimeType, request.user.sub]
    );
    return response.json({ message: "Profile image updated." });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/profile", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const [profiles] = await pool.execute(
      `SELECT u.email, p.company_name, p.representative_name, p.phone, p.website,
        p.address, p.logo_reference, p.created_at, p.updated_at
       FROM users u
       LEFT JOIN sponsor_profiles p ON p.user_id = u.id
       WHERE u.id = ?`,
      [request.user.sub]
    );

    return response.json({ profile: profiles[0] });
  } catch (error) {
    return next(error);
  }
});

app.put("/api/profile", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const {
      companyName,
      representativeName,
      phone = null,
      website = null,
      address = null,
      logoReference = null
    } = request.body;

    if (!isNonEmptyString(companyName) || !isNonEmptyString(representativeName)) {
      return sendError(response, 400, "Company name and representative name are required.");
    }

    await pool.execute(
      `INSERT INTO sponsor_profiles
        (user_id, company_name, representative_name, phone, website, address, logo_reference)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        company_name = VALUES(company_name),
        representative_name = VALUES(representative_name),
        phone = VALUES(phone),
        website = VALUES(website),
        address = VALUES(address),
        logo_reference = VALUES(logo_reference)`,
      [request.user.sub, companyName.trim(), representativeName.trim(), phone, website, address, logoReference]
    );

    return response.json({ message: "Profile updated." });
  } catch (error) {
    return next(error);
  }
});

// Sponsor applications, organizer review, and application history.
app.post("/api/applications", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const {
      companyName,
      representativeFirstName,
      representativeLastName,
      contactEmail,
      phone = null,
      category,
      details,
      proposedAmount = null,
      budgetReference: requestedBudgetReference = null,
      budgetFile = null
    } = request.body;
    let budgetReference = requestedBudgetReference;

    const representativeName = [representativeFirstName, representativeLastName]
      .filter(isNonEmptyString)
      .map((name) => name.trim())
      .join(" ");
    const normalizedContactEmail = normalizeEmail(contactEmail);

    if (!isNonEmptyString(companyName) || companyName.trim().length > 255
      || !isNonEmptyString(representativeFirstName) || representativeFirstName.trim().length > 125
      || !isNonEmptyString(representativeLastName) || representativeLastName.trim().length > 125
      || !isValidEmail(normalizedContactEmail) || normalizedContactEmail.length > 255
      || !["Financial", "In-Kind", "Media", "Promotional"].includes(category)
      || !isNonEmptyString(details) || details.length > 20000) {
      return sendError(response, 400, "Enter valid sponsor details, contact information, category, and proposal details.");
    }

    if (phone !== null && (typeof phone !== "string" || phone.length > 40)) {
      return sendError(response, 400, "Phone number must be 40 characters or fewer.");
    }

    if (proposedAmount !== null && (
      typeof proposedAmount !== "number"
      || !Number.isFinite(proposedAmount)
      || proposedAmount < 0
      || proposedAmount > 9999999999.99
    )) {
      return sendError(response, 400, "Proposed amount must be a non-negative amount with at most 10 integer digits.");
    }

    if (budgetReference !== null && (
      typeof budgetReference !== "string"
      || budgetReference.length > 500
    )) {
      return sendError(response, 400, "Budget plan filename must be 500 characters or fewer.");
    }

    let budgetOutlineData = null;
    let budgetOutlineMimeType = null;
    if (budgetFile !== null) {
      const allowedDocumentTypes = {
        pdf: "application/pdf",
        doc: "application/msword",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        xls: "application/vnd.ms-excel",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        webp: "image/webp"
      };
      const fileExtension = typeof budgetFile.name === "string"
        ? budgetFile.name.split(".").pop().toLowerCase()
        : "";
      const expectedMimeType = allowedDocumentTypes[fileExtension];
      const base64Data = budgetFile.data;

      if (typeof budgetFile.name !== "string"
        || budgetFile.name.length > 255
        || /[\u0000-\u001f\u007f/\\]/.test(budgetFile.name)
        || typeof budgetFile.mimeType !== "string"
        || budgetFile.mimeType.length > 100
        || (budgetFile.mimeType && !/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(budgetFile.mimeType))
        || (expectedMimeType && budgetFile.mimeType && budgetFile.mimeType !== expectedMimeType)
        || typeof base64Data !== "string"
        || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64Data)) {
        return sendError(response, 400, "Upload a document with a valid filename and file type.");
      }

      budgetOutlineData = Buffer.from(base64Data, "base64");
      if (budgetOutlineData.length === 0 || budgetOutlineData.length > 5 * 1024 * 1024
        || budgetOutlineData.toString("base64") !== base64Data) {
        return sendError(response, 400, "Budget documents must be non-empty and no larger than 5 MB.");
      }
      budgetReference = budgetFile.name;
      budgetOutlineMimeType = expectedMimeType || budgetFile.mimeType || "application/octet-stream";
    }

    const [result] = await pool.execute(
      `INSERT INTO sponsorship_applications
        (sponsor_id, company_name, representative_name, contact_email, phone,
         category, details, proposed_amount, budget_reference,
         budget_outline_mime_type, budget_outline_data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        request.user.sub,
        companyName.trim(),
        representativeName,
        normalizedContactEmail,
        phone ? phone.trim() : null,
        category.trim(),
        details.trim(),
        proposedAmount,
        budgetReference,
        budgetOutlineMimeType,
        budgetOutlineData
      ]
    );

    await pool.execute(
      `INSERT INTO application_status_history
        (application_id, changed_by_user_id, previous_status, new_status, remarks)
       VALUES (?, ?, NULL, 'pending', 'Application submitted')`,
      [result.insertId, request.user.sub]
    );

    return response.status(201).json({
      application: await getApplication(result.insertId)
    });
  } catch (error) {
    return next(error);
  }
});

const getDashboardReport = async (requestId = null) => {
  const [currentMonthRows] = await executeMeasuredQuery({
    endpoint: "dashboard_report",
    queryName: "dashboard.current_month",
    requestId,
    query: "SELECT DATE_FORMAT(CURRENT_DATE, '%Y-%m') AS month"
  });
  const [monthlyRows] = await executeMeasuredQuery({
    endpoint: "dashboard_report",
    queryName: "dashboard.monthly_totals",
    requestId,
    query: `SELECT DATE_FORMAT(submitted_at, '%Y-%m') AS month,
            COUNT(*) AS submitted,
            SUM(status = 'approved') AS approved,
            SUM(status = 'rejected') AS rejected,
            SUM(status = 'pending') AS pending
     FROM sponsorship_applications
     WHERE submitted_at >= DATE_FORMAT(DATE_SUB(CURRENT_DATE, INTERVAL 11 MONTH), '%Y-%m-01')
     GROUP BY DATE_FORMAT(submitted_at, '%Y-%m')
     ORDER BY month`
  });
  const [historyRows] = await executeMeasuredQuery({
    endpoint: "dashboard_report",
    queryName: "dashboard.recent_history",
    requestId,
    query: `SELECT company_name, representative_name, category, status, proposed_amount,
            DATE_FORMAT(archived_at, '%Y-%m-%d') AS archived_date, archive_reason,
            DATE_FORMAT(submitted_at, '%Y-%m-%d') AS submitted_date
     FROM sponsorship_applications
     ORDER BY submitted_at DESC, id DESC
     LIMIT 10`
  });

  const monthlyByKey = new Map(monthlyRows.map((row) => [row.month, row]));
  const [currentYear, currentMonthNumber] = currentMonthRows[0].month.split("-").map(Number);
  const currentMonth = new Date(Date.UTC(currentYear, currentMonthNumber - 1, 1));
  const months = [];

  for (let offset = 11; offset >= 0; offset -= 1) {
    const monthDate = new Date(Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() - offset, 1));
    const month = `${monthDate.getUTCFullYear()}-${String(monthDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const row = monthlyByKey.get(month);
    const approved = Number(row?.approved || 0);
    const rejected = Number(row?.rejected || 0);
    const pending = Number(row?.pending || 0);
    const decided = approved + rejected;
    months.push({
      month,
      submitted: Number(row?.submitted || 0),
      approved,
      rejected,
      pending,
      approvalRate: decided ? approved / decided : null
    });
  }

  return {
    months,
    history: historyRows.map((row) => ({
      ...row,
      proposed_amount: row.proposed_amount === null ? null : Number(row.proposed_amount)
    }))
  };
};

app.get("/api/dashboard/report", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { months, history } = await getDashboardReport(request.performanceContext?.requestId);
    return response.json({ months, history });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/dashboard/report.xlsx", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { months } = await getDashboardReport();
    const [applications] = await pool.execute(
      `SELECT company_name, representative_name, category, status, proposed_amount,
              DATE_FORMAT(archived_at, '%Y-%m-%d') AS archived_date, archive_reason,
              DATE_FORMAT(submitted_at, '%Y-%m-%d') AS submitted_date
       FROM sponsorship_applications
       ORDER BY submitted_at DESC, id DESC`
    );
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Amity Greens";
    workbook.created = new Date();

    const monthlySheet = workbook.addWorksheet("Monthly Dashboard");
    monthlySheet.columns = [
      { header: "Month", key: "month", width: 14 },
      { header: "Applications Submitted", key: "submitted", width: 24 },
      { header: "Approved", key: "approved", width: 14 },
      { header: "Rejected", key: "rejected", width: 14 },
      { header: "Pending", key: "pending", width: 14 },
      { header: "Approval Rate", key: "approvalRate", width: 18 }
    ];
    monthlySheet.addRows(months);
    monthlySheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    monthlySheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF093349" } };
    monthlySheet.getColumn("approvalRate").numFmt = "0.0%";
    monthlySheet.views = [{ state: "frozen", ySplit: 1 }];

    const historySheet = workbook.addWorksheet("Sponsorship History");
    historySheet.columns = [
      { header: "Sponsor", key: "company_name", width: 30 },
      { header: "Representative", key: "representative_name", width: 28 },
      { header: "Submitted", key: "submitted_date", width: 15 },
      { header: "Category", key: "category", width: 20 },
      { header: "Status", key: "status", width: 16 },
      { header: "Archived", key: "archived_date", width: 22 },
      { header: "Archive Reason", key: "archive_reason", width: 22 },
      { header: "Proposed Amount (PHP)", key: "proposed_amount", width: 24 }
    ];
    historySheet.addRows(applications.map((row) => ({
      ...row,
      proposed_amount: row.proposed_amount === null ? null : Number(row.proposed_amount)
    })));
    historySheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    historySheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF093349" } };
    historySheet.getColumn("proposed_amount").numFmt = '"₱"#,##0.00';
    historySheet.views = [{ state: "frozen", ySplit: 1 }];

    const file = await workbook.xlsx.writeBuffer();
    response
      .type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .attachment("amity-greens-dashboard-report.xlsx")
      .send(Buffer.from(file));
  } catch (error) {
    return next(error);
  }
});

const archiveExpiredApplications = async () => {
  const jobId = performanceInstrumentationEnabled ? crypto.randomUUID() : null;
  const startedAt = performanceInstrumentationEnabled ? performance.now() : null;
  if (jobId) {
    logPerformanceEvent("archive.start", { jobId });
  }

  try {
    await executeMeasuredQuery({
      jobId,
      queryName: "archive.expired_applications",
      query: `UPDATE sponsorship_applications AS applications
     SET archived_at = CURRENT_TIMESTAMP,
         archive_reason = CASE
           WHEN applications.status = 'pending' THEN 'pending_timeout'
           ELSE 'resolved_timeout'
         END
     WHERE applications.archived_at IS NULL
       AND (
         (applications.status = 'pending'
           AND applications.submitted_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY))
         OR
         (applications.status IN ('approved', 'rejected')
           AND COALESCE(
             (
               SELECT MAX(history.changed_at)
               FROM application_status_history AS history
               WHERE history.application_id = applications.id
                 AND history.new_status = applications.status
             ),
             applications.updated_at
           ) <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY))
       )`
    });
    if (jobId) {
      logPerformanceEvent("archive.complete", {
        jobId,
        durationMs: Number((performance.now() - startedAt).toFixed(2)),
        outcome: "success"
      });
    }
  } catch (error) {
    if (jobId) {
      logPerformanceEvent("archive.complete", {
        jobId,
        durationMs: Number((performance.now() - startedAt).toFixed(2)),
        outcome: "error",
        ...getSafeErrorFields(error)
      });
    }
    throw error;
  }
};

const runApplicationArchiveMaintenance = createSingleFlightTask(archiveExpiredApplications);
const applicationArchiveFreshnessIntervalMs = 60 * 1000;

app.get("/api/applications", requireAuth, async (request, response, next) => {
  try {
    const status = typeof request.query.status === "string" ? request.query.status : "";
    const category = typeof request.query.category === "string" ? request.query.category.trim() : "";
    const search = typeof request.query.search === "string" ? request.query.search.trim() : "";
    const submittedOn = typeof request.query.submittedOn === "string" ? request.query.submittedOn : "";
    const archive = typeof request.query.archive === "string" ? request.query.archive : "active";
    const page = Number(request.query.page || 1);
    const pageSize = Number(request.query.pageSize || 20);
    const allowedStatuses = ["pending", "approved", "rejected"];

    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000
      || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return sendError(response, 400, "Page must be positive and pageSize must be between 1 and 100.");
    }

    if (status && !allowedStatuses.includes(status)) {
      return sendError(response, 400, "Status must be pending, approved, or rejected.");
    }

    if (!["active", "archived", "all"].includes(archive)) {
      return sendError(response, 400, "archive must be active, archived, or all.");
    }

    if (search.length > 100) {
      return sendError(response, 400, "Search must be 100 characters or fewer.");
    }

    if (submittedOn && !isValidDateOnly(submittedOn)) {
      return sendError(response, 400, "submittedOn must be a valid date in YYYY-MM-DD format.");
    }

    const values = [];
    const conditions = [];

    const fromClause = " FROM sponsorship_applications a";
    const selectClause = `SELECT a.id, a.sponsor_id, a.category, a.details, a.proposed_amount,
      a.budget_reference, a.budget_outline_mime_type,
      a.budget_outline_data IS NOT NULL AS has_budget_outline,
      a.status, a.submitted_at, a.updated_at,
      (SELECT MAX(h.changed_at) FROM application_status_history h
       WHERE h.application_id = a.id AND h.new_status = 'approved') AS accepted_at,
      a.archived_at, a.archive_reason,
      a.contact_email AS sponsor_email,
      a.company_name AS company_name,
      a.representative_name AS representative_name
      ${fromClause}`;

    if (request.user.role === "sponsor") {
      conditions.push("a.sponsor_id = ?");
      values.push(request.user.sub);
    }

    if (archive === "active") {
      conditions.push("a.archived_at IS NULL");
    } else if (archive === "archived") {
      conditions.push("a.archived_at IS NOT NULL");
    }

    if (status) {
      conditions.push("a.status = ?");
      values.push(status);
    }

    if (category) {
      conditions.push("a.category = ?");
      values.push(category);
    }

    if (search) {
      conditions.push(`(a.company_name LIKE ?
        OR a.representative_name LIKE ?
        OR a.contact_email LIKE ?)`);
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (submittedOn) {
      conditions.push("a.submitted_at >= ? AND a.submitted_at < DATE_ADD(?, INTERVAL 1 DAY)");
      values.push(submittedOn, submittedOn);
    }

    const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";
    const [countRows] = await executeMeasuredQuery({
      endpoint: "applications",
      queryName: "applications.count",
      requestId: request.performanceContext?.requestId,
      query: `SELECT COUNT(*) AS total${fromClause}${whereClause}`,
      parameters: values
    });
    const totalItems = Number(countRows[0].total);
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const currentPage = Math.min(page, totalPages);

    const [applications] = await executeMeasuredQuery({
      endpoint: "applications",
      queryName: "applications.page",
      requestId: request.performanceContext?.requestId,
      query: `${selectClause}${whereClause} ORDER BY a.submitted_at DESC LIMIT ? OFFSET ?`,
      parameters: [...values, pageSize, (currentPage - 1) * pageSize]
    });

    return response.json({
      applications,
      pagination: { page: currentPage, pageSize, totalItems, totalPages }
    });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/applications/:id", requireAuth, async (request, response, next) => {
  try {
    const application = await getApplication(request.params.id);

    if (!application || (request.user.role === "sponsor" && application.sponsor_id !== request.user.sub)) {
      return sendError(response, 404, "Application not found.");
    }

    return response.json({ application });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/applications/:id/budget-outline", requireAuth, async (request, response, next) => {
  try {
    if (!/^\d+$/.test(request.params.id)) {
      return sendError(response, 400, "Application ID must be a positive integer.");
    }

    const [rows] = await pool.execute(
      `SELECT sponsor_id, budget_reference, budget_outline_mime_type, budget_outline_data
       FROM sponsorship_applications
       WHERE id = ?`,
      [request.params.id]
    );
    const application = rows[0];
    if (!application || (request.user.role === "sponsor" && application.sponsor_id !== request.user.sub)) {
      return sendError(response, 404, "Application not found.");
    }
    if (!application.budget_outline_data) {
      return sendError(response, 404, "No budget outline was uploaded for this application.");
    }

    return response
      .attachment(application.budget_reference || "budget-outline")
      .type(application.budget_outline_mime_type || "application/octet-stream")
      .set("X-Content-Type-Options", "nosniff")
      .send(application.budget_outline_data);
  } catch (error) {
    return next(error);
  }
});

app.get("/api/applications/:id/history", requireAuth, async (request, response, next) => {
  try {
    const application = await getApplication(request.params.id);

    if (!application || (request.user.role === "sponsor" && application.sponsor_id !== request.user.sub)) {
      return sendError(response, 404, "Application not found.");
    }

    const [history] = await pool.execute(
      `SELECT h.id, h.previous_status, h.new_status, h.remarks, h.changed_at,
        u.email AS changed_by
       FROM application_status_history h
       INNER JOIN users u ON u.id = h.changed_by_user_id
       WHERE h.application_id = ?
       ORDER BY h.changed_at ASC`,
      [request.params.id]
    );

    return response.json({ history });
  } catch (error) {
    return next(error);
  }
});

// Sponsor notifications and organizer application decisions.
app.get("/api/notifications", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const [notifications] = await pool.execute(
      `SELECT id, notification_type, title, message, related_application_id,
              related_calendar_event_id, read_at, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [request.user.sub]
    );

    return response.json({ notifications });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/notifications/:id/read", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    if (!/^\d+$/.test(request.params.id)) {
      return sendError(response, 400, "Notification ID must be a positive integer.");
    }

    const [result] = await pool.execute(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
       WHERE id = ? AND user_id = ?`,
      [request.params.id, request.user.sub]
    );

    if (result.affectedRows === 0) {
      return sendError(response, 404, "Notification not found.");
    }

    return response.json({ message: "Notification marked as read." });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/applications/:id/status", requireAuth, requireRole("organizer"), async (request, response, next) => {
  let connection = null;
  let transactionStarted = false;

  try {
    const { status, remarks = null } = request.body;
    const allowedStatuses = ["approved", "rejected"];

    if (!allowedStatuses.includes(status)) {
      return sendError(response, 400, "Status must be approved or rejected.");
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const [applications] = await connection.execute(
      `SELECT applications.status, applications.sponsor_id, applications.archived_at,
              CASE
                WHEN (applications.status = 'pending'
                  AND applications.submitted_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY))
                  OR (applications.status IN ('approved', 'rejected')
                    AND COALESCE(
                      (
                        SELECT MAX(history.changed_at)
                        FROM application_status_history AS history
                        WHERE history.application_id = applications.id
                          AND history.new_status = applications.status
                      ),
                      applications.updated_at
                    ) <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY))
                THEN TRUE
                ELSE FALSE
              END AS archive_due
       FROM sponsorship_applications AS applications
       WHERE applications.id = ?
       FOR UPDATE`,
      [request.params.id]
    );

    if (!applications[0]) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(response, 404, "Application not found.");
    }
    if (applications[0].archived_at || applications[0].archive_due) {
      if (!applications[0].archived_at) {
        await connection.execute(
          `UPDATE sponsorship_applications
           SET archived_at = CURRENT_TIMESTAMP,
               archive_reason = CASE
                 WHEN status = 'pending' THEN 'pending_timeout'
                 ELSE 'resolved_timeout'
               END
           WHERE id = ? AND archived_at IS NULL`,
          [request.params.id]
        );
        await connection.commit();
        transactionStarted = false;
      } else {
        await connection.rollback();
        transactionStarted = false;
      }
      return sendError(response, 409, "Archived applications are read-only and cannot be changed.");
    }

    await connection.execute(
      "UPDATE sponsorship_applications SET status = ? WHERE id = ?",
      [status, request.params.id]
    );
    await connection.execute(
      `INSERT INTO application_status_history
        (application_id, changed_by_user_id, previous_status, new_status, remarks)
       VALUES (?, ?, ?, ?, ?)`,
      [request.params.id, request.user.sub, applications[0].status, status, remarks]
    );

    if (applications[0].status !== status) {
      const isApproved = status === "approved";
      await createNotification(connection, {
        userId: applications[0].sponsor_id,
        type: `application_${status}`,
        title: `Application ${status}`,
        message: isApproved
          ? "Your sponsorship application has been approved."
          : "Your sponsorship application has been rejected.",
        applicationId: request.params.id
      });
    }

    await connection.commit();
    transactionStarted = false;
    connection.release();
    connection = null;
    return response.json({ application: await getApplication(request.params.id) });
  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
      transactionStarted = false;
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
});

// Google Calendar authorization, event retrieval, availability, and booking.
app.get("/api/calendar/connect", requireAuth, requireRole("organizer"), (request, response) => {
  try {
    const oauthClient = getGoogleOAuthClient();
    const applicationId = /^\d+$/.test(String(request.query.applicationId))
      ? String(request.query.applicationId)
      : null;
    const state = jwt.sign({
      sub: request.user.sub,
      purpose: "google-calendar",
      applicationId
    }, jwtSecret, { expiresIn: "10m" });
    const authorizationUrl = oauthClient.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: googleCalendarScopes,
      state
    });

    return response.json({ authorizationUrl });
  } catch (error) {
    return sendError(response, 503, error.message);
  }
});

app.get("/api/calendar/status", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const configured = Boolean(
      process.env.GOOGLE_CLIENT_ID
      && process.env.GOOGLE_CLIENT_SECRET
      && process.env.GOOGLE_REDIRECT_URI
    );
    const [tokens] = await pool.execute(
      "SELECT id FROM google_calendar_tokens WHERE user_id = ?",
      [request.user.sub]
    );

    return response.json({ configured, connected: tokens.length > 0 });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/calendar/oauth2callback", async (request, response) => {
  const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5500";
  let stateValidated = false;

  try {
    const { code, error: authorizationError, state } = request.query;
    const stateData = jwt.verify(state, jwtSecret);

    if (stateData.purpose !== "google-calendar") {
      return response.status(400).send("Invalid Google Calendar authorization response.");
    }
    stateValidated = true;
    if (authorizationError || !code) {
      return response.redirect(303, `${clientOrigin}/organizer-pov/Profile.html?calendar=error`);
    }

    const oauthClient = getGoogleOAuthClient();
    const { tokens } = await oauthClient.getToken(code);

    let refreshToken = tokens.refresh_token;
    if (!refreshToken) {
      const [storedTokens] = await pool.execute(
        "SELECT refresh_token FROM google_calendar_tokens WHERE user_id = ?",
        [stateData.sub]
      );
      refreshToken = storedTokens[0]?.refresh_token;
    }
    if (!refreshToken) {
      return response.redirect(303, `${clientOrigin}/organizer-pov/Profile.html?calendar=missing-refresh-token`);
    }

    await pool.execute(
      `INSERT INTO google_calendar_tokens (user_id, access_token, refresh_token, expiry_date)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        access_token = VALUES(access_token),
        refresh_token = VALUES(refresh_token),
        expiry_date = VALUES(expiry_date)`,
      [stateData.sub, tokens.access_token || "", refreshToken, tokens.expiry_date || null]
    );

    const destination = stateData.applicationId
      ? `schedule-availability.html?calendar=connected&applicationId=${encodeURIComponent(stateData.applicationId)}`
      : "Profile.html?calendar=connected";
    return response.redirect(303, `${clientOrigin}/organizer-pov/${destination}`);
  } catch (error) {
    console.error(error);
    if (stateValidated) {
      return response.redirect(303, `${clientOrigin}/organizer-pov/Profile.html?calendar=error`);
    }
    return response.status(400).send("Google Calendar connection failed.");
  }
});

app.get("/api/calendar/events", requireAuth, async (request, response, next) => {
  try {
    const includesAvailability = request.user.role === "organizer"
      && request.query.includeAvailability === "true";
    const [events] = await pool.execute(
      `SELECT events.id, events.google_event_id, events.summary, events.description, events.location,
              COALESCE(applications.category, transactions.category, events.category) AS category,
              events.application_id, events.availability_application_id, events.starts_at, events.ends_at, events.created_at,
              applications.company_name AS sponsor_company_name,
              transactions.id AS budget_id, transactions.approval_status, transactions.amount AS budget_amount,
              DATE_FORMAT(events.starts_at, '%Y-%m-%d') AS start_date,
              CASE
                WHEN TIME(events.starts_at) = '00:00:00' AND TIME(events.ends_at) = '00:00:00'
                  THEN DATE_FORMAT(DATE_SUB(events.ends_at, INTERVAL 1 DAY), '%Y-%m-%d')
                ELSE DATE_FORMAT(events.ends_at, '%Y-%m-%d')
              END AS end_date,
              CASE WHEN TIME(events.starts_at) = '00:00:00' AND TIME(events.ends_at) = '00:00:00' THEN TRUE ELSE FALSE END AS all_day
       FROM calendar_events AS events
       LEFT JOIN sponsorship_applications AS applications ON applications.id = events.application_id
       LEFT JOIN budget_transactions AS transactions ON transactions.calendar_event_id = events.id
       WHERE (? = 1 OR (
         events.availability_application_id IS NULL
         AND events.summary <> ?
       ))
       ORDER BY events.starts_at ASC`
      , [includesAvailability ? 1 : 0, sponsorAvailabilitySummary]
    );

    return response.json({ events });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/calendar/meetings/normalize-weekdays", requireAuth, requireRole("organizer"), async (request, response, next) => {
  const connection = await pool.getConnection();
  const movedMeetings = [];
  const unresolvedMeetings = [];

  try {
    await connection.beginTransaction();
    const [meetings] = await connection.execute(
      `SELECT events.id, events.created_by_user_id, events.google_event_id,
              events.application_id, events.summary, events.description,
              events.location, events.starts_at, events.ends_at,
              applications.sponsor_id, applications.company_name, applications.category
       FROM calendar_events AS events
       INNER JOIN sponsorship_applications AS applications ON applications.id = events.application_id
       WHERE events.ends_at > CURRENT_TIMESTAMP
       ORDER BY events.starts_at
       FOR UPDATE`
    );

    for (const meeting of meetings) {
      if (isValidMeetingPeriod(new Date(meeting.starts_at), new Date(meeting.ends_at))) continue;
      const nextPeriod = await findNextBusinessMeetingPeriod(connection, meeting);
      if (!nextPeriod) {
        unresolvedMeetings.push({
          id: meeting.id,
          sponsor: meeting.company_name,
          reason: "No conflict-free Monday–Thursday time before 6:00 PM was found in the next year."
        });
        continue;
      }

      await connection.execute(
        "UPDATE calendar_events SET starts_at = ?, ends_at = ? WHERE id = ?",
        [nextPeriod.startsAt, nextPeriod.endsAt, meeting.id]
      );
      const newMeetingTime = nextPeriod.startsAt.toLocaleString("en-PH", {
        timeZone: meetingClosingTimeZone,
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      });
      await createNotification(connection, {
        userId: meeting.sponsor_id,
        type: "meeting_rescheduled",
        title: "Sponsor meeting rescheduled",
        message: `Your meeting was moved to ${newMeetingTime}${meeting.location ? ` at ${meeting.location}` : ""} because the office is closed Friday through Sunday or after 6:00 PM.`,
        applicationId: meeting.application_id,
        calendarEventId: meeting.id
      });
      movedMeetings.push({ ...meeting, ...nextPeriod });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }

  const calendarSyncWarnings = [];
  for (const meeting of movedMeetings) {
    if (!meeting.google_event_id) continue;
    try {
      const calendar = await getUserGoogleCalendar(meeting.created_by_user_id);
      if (!calendar) {
        calendarSyncWarnings.push(`${meeting.summary}: Google Calendar is not connected.`);
        continue;
      }
      await calendar.events.update({
        calendarId: "primary",
        eventId: meeting.google_event_id,
        requestBody: {
          summary: meeting.summary,
          description: meeting.description || "",
          location: meeting.location || "",
          start: { dateTime: meeting.startsAt.toISOString() },
          end: { dateTime: meeting.endsAt.toISOString() }
        }
      });
    } catch (error) {
      console.error(`Could not sync rescheduled meeting ${meeting.id} to Google Calendar.`, error);
      calendarSyncWarnings.push(`${meeting.summary}: Google Calendar update failed.`);
    }
  }

  return response.json({ moved: movedMeetings.length, unresolvedMeetings, calendarSyncWarnings });
});

app.post("/api/calendar/availability", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { applicationId, slots, location = "" } = request.body;
    if (!/^\d+$/.test(String(applicationId))
      || !Array.isArray(slots)
      || slots.length === 0
      || slots.some((slot) =>
        !slot
        || typeof slot !== "object"
        || typeof slot.startsAt !== "string"
        || typeof slot.endsAt !== "string")
      || typeof location !== "string"
      || !location.trim()
      || location.trim().length > 255) {
      return sendError(response, 400, "Choose an accepted application, at least one meeting slot, and a valid location.");
    }

    const normalizedSlots = slots.map(({ startsAt, endsAt }) => ({
      startsAt: new Date(startsAt),
      endsAt: new Date(endsAt)
    }));
    if (normalizedSlots.some(({ startsAt, endsAt }) =>
      !Number.isFinite(startsAt.getTime())
      || !Number.isFinite(endsAt.getTime())
      || endsAt.getTime() - startsAt.getTime() !== 60 * 60 * 1000
      || startsAt <= new Date()
      || !isValidMeetingPeriod(startsAt, endsAt))) {
      return sendError(response, 400, "Each availability slot must be one future hour on Monday–Thursday and end by 6:00 PM Manila time.");
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [applications] = await connection.execute(
        `SELECT id, sponsor_id, company_name
         FROM sponsorship_applications
         WHERE id = ? AND status = 'approved' AND archived_at IS NULL
         FOR UPDATE`,
        [applicationId]
      );
      const application = applications[0];
      if (!application) {
        await connection.rollback();
        return sendError(response, 404, "Accepted sponsor application not found.");
      }

      const [existingMeetings] = await connection.execute(
        "SELECT id FROM calendar_events WHERE application_id = ? FOR UPDATE",
        [application.id]
      );
      if (existingMeetings.length > 0) {
        await connection.rollback();
        return sendError(response, 409, "This application already has a confirmed meeting. Cancel it before publishing new availability.");
      }

      await connection.execute(
        `DELETE FROM calendar_events
         WHERE availability_application_id = ? AND starts_at > CURRENT_TIMESTAMP`,
        [application.id]
      );

      for (const slot of normalizedSlots) {
        await connection.execute(
          `INSERT INTO calendar_events
            (created_by_user_id, summary, description, location, availability_application_id, starts_at, ends_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            request.user.sub,
            sponsorAvailabilitySummary,
            "Meeting time published for an accepted sponsorship application.",
            location.trim(),
            application.id,
            slot.startsAt,
            slot.endsAt
          ]
        );
      }

      const firstSlot = normalizedSlots.reduce((earliest, slot) =>
        slot.startsAt < earliest.startsAt ? slot : earliest
      );
      const lastSlot = normalizedSlots.reduce((latest, slot) =>
        slot.startsAt > latest.startsAt ? slot : latest
      );
      const firstDate = getManilaDateKey(firstSlot.startsAt);
      const lastDate = getManilaDateKey(lastSlot.startsAt);
      const dateRange = firstDate === lastDate ? firstDate : `${firstDate} to ${lastDate}`;
      await createNotification(connection, {
        userId: application.sponsor_id,
        type: "meeting_availability_published",
        title: "Meeting times are available",
        message: "The organizer published meeting time options for your accepted sponsorship application. Choose and confirm an available schedule.",
        applicationId: application.id
      });

      await connection.commit();
      return response.status(201).json({ created: normalizedSlots.length });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    return next(error);
  }
});

app.get("/api/calendar/availability", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const [applications] = await pool.execute(
      `SELECT id, company_name, category
       FROM sponsorship_applications
       WHERE sponsor_id = ? AND status = 'approved' AND archived_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM calendar_events
           WHERE calendar_events.application_id = sponsorship_applications.id
         )
       ORDER BY company_name, id`,
      [request.user.sub]
    );
    const [availability] = await pool.execute(
      `SELECT events.id, events.starts_at, events.ends_at, events.location,
              events.availability_application_id AS application_id,
<<<<<<< HEAD
              applications.category AS application_category,
              NOT EXISTS (
                SELECT 1
                FROM calendar_events AS conflicts
                LEFT JOIN sponsorship_applications AS conflict_applications
                  ON conflict_applications.id = COALESCE(conflicts.application_id, conflicts.availability_application_id)
                LEFT JOIN budget_transactions AS conflict_transactions
                  ON conflict_transactions.calendar_event_id = conflicts.id
=======
              NOT EXISTS (
                SELECT 1
                FROM calendar_events AS conflicts
>>>>>>> f01c1e99ef06dfafdb8969ab55e9c8fc665fd5d9
                WHERE conflicts.id <> events.id
                  AND conflicts.summary <> ?
                  AND conflicts.starts_at < events.ends_at
                  AND conflicts.ends_at > events.starts_at
<<<<<<< HEAD
                  AND (
                    COALESCE(conflict_applications.category, conflict_transactions.category, conflicts.category) IS NULL
                    OR COALESCE(conflict_applications.category, conflict_transactions.category, conflicts.category) = applications.category
                  )
=======
>>>>>>> f01c1e99ef06dfafdb8969ab55e9c8fc665fd5d9
              ) AS is_available
       FROM calendar_events AS events
       LEFT JOIN sponsorship_applications AS applications
         ON applications.id = events.availability_application_id
       WHERE events.summary = ?
         AND events.application_id IS NULL
         AND events.availability_application_id IS NOT NULL
         AND events.starts_at > CURRENT_TIMESTAMP
         AND applications.sponsor_id = ?
         AND applications.status = 'approved'
         AND applications.archived_at IS NULL
       ORDER BY starts_at`,
      [sponsorAvailabilitySummary, sponsorAvailabilitySummary, request.user.sub]
    );
    return response.json({
      applications,
      availability: availability
        .filter((slot) => isValidMeetingPeriod(new Date(slot.starts_at), new Date(slot.ends_at)))
        .map((slot) => ({ ...slot, is_available: Boolean(slot.is_available) }))
    });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/calendar/meetings", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const [meetings] = await pool.execute(
      `SELECT events.id AS meeting_id, events.starts_at, events.ends_at, events.location,
              applications.id AS application_id,
              COALESCE(applications.company_name, applications.representative_name) AS sponsor_name
       FROM calendar_events AS events
       INNER JOIN sponsorship_applications AS applications
         ON applications.id = events.application_id
       WHERE applications.sponsor_id = ?
         AND applications.status = 'approved'
         AND events.application_id IS NOT NULL
       ORDER BY events.starts_at DESC`,
      [request.user.sub]
    );
    return response.json({ meetings });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/calendar/availability/:id/book", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const { applicationId } = request.body;
    if (!/^\d+$/.test(request.params.id) || !/^\d+$/.test(String(applicationId))) {
      return sendError(response, 400, "Choose a valid available time and approved application.");
    }

    const [applications] = await pool.execute(
      `SELECT id, company_name, status, category
       FROM sponsorship_applications
       WHERE id = ? AND sponsor_id = ? AND status = 'approved' AND archived_at IS NULL`,
      [applicationId, request.user.sub]
    );
    const application = applications[0];
    if (!application) {
      return sendError(response, 404, "Approved sponsor application not found.");
    }

    const connection = await pool.getConnection();
    let bookedSlot;
    try {
      await connection.beginTransaction();
      const [slots] = await connection.execute(
        `SELECT id, created_by_user_id, google_event_id, starts_at, ends_at, location,
                availability_application_id
         FROM calendar_events
         WHERE id = ? AND summary = ? AND application_id IS NULL
         FOR UPDATE`,
        [request.params.id, sponsorAvailabilitySummary]
      );
      const slot = slots[0];
      if (!slot || new Date(slot.starts_at) <= new Date()
        || !isValidMeetingPeriod(new Date(slot.starts_at), new Date(slot.ends_at))
        || String(slot.availability_application_id) !== String(application.id)) {
        await connection.rollback();
        return sendError(response, 409, "That organizer availability is no longer open. Refresh the schedule and choose another time.");
      }

      const [lockedApplications] = await connection.execute(
        "SELECT id FROM sponsorship_applications WHERE id = ? AND status = 'approved' AND archived_at IS NULL FOR UPDATE",
        [application.id]
      );
      if (!lockedApplications.length) {
        await connection.rollback();
        return sendError(response, 409, "This application is no longer approved for meeting scheduling.");
      }
      const [existingMeetings] = await connection.execute(
        "SELECT id FROM calendar_events WHERE application_id = ? FOR UPDATE",
        [application.id]
      );
      if (existingMeetings.length > 0) {
        await connection.rollback();
        return sendError(response, 409, "This application already has a scheduled meeting. Contact the organizer to reschedule it.");
      }

      const conflict = await findCalendarConflict(
        connection,
        new Date(slot.starts_at),
        new Date(slot.ends_at),
        slot.id,
<<<<<<< HEAD
        sponsorAvailabilitySummary,
        application.category
=======
        sponsorAvailabilitySummary
>>>>>>> f01c1e99ef06dfafdb8969ab55e9c8fc665fd5d9
      );
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      await connection.execute(
        `UPDATE calendar_events
         SET summary = ?, application_id = ?, availability_application_id = NULL
         WHERE id = ?`,
        [
          `Amity Greens Sponsor Meeting - ${application.company_name}`.slice(0, 255),
          application.id,
          slot.id
        ]
      );
      const meetingTime = new Date(slot.starts_at).toLocaleString(undefined, {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      });
      await createNotification(connection, {
        userId: request.user.sub,
        type: "meeting_scheduled",
        title: "Sponsor meeting confirmed",
        message: `Your sponsorship meeting is confirmed for ${meetingTime}${slot.location ? ` at ${slot.location}` : ""}.`,
        applicationId: application.id,
        calendarEventId: slot.id
      });
      bookedSlot = slot;
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    let calendarSyncWarning = null;
    if (bookedSlot.google_event_id) {
      try {
        const calendar = await getUserGoogleCalendar(bookedSlot.created_by_user_id);
        if (calendar) {
          await calendar.events.update({
            calendarId: "primary",
            eventId: bookedSlot.google_event_id,
            requestBody: {
              summary: `Amity Greens Sponsor Meeting - ${application.company_name}`.slice(0, 255),
              location: bookedSlot.location || "",
              start: { dateTime: new Date(bookedSlot.starts_at).toISOString() },
              end: { dateTime: new Date(bookedSlot.ends_at).toISOString() }
            }
          });
        } else {
          calendarSyncWarning = "The meeting is booked in the platform, but its Google Calendar event could not be reached.";
        }
      } catch (error) {
        calendarSyncWarning = "The meeting is booked in the platform, but Google Calendar sync failed.";
        console.error("Sponsor meeting booked without Google Calendar sync.", error);
      }
    } else {
      try {
        const calendar = await getUserGoogleCalendar(bookedSlot.created_by_user_id);
        if (calendar) {
          const { data: googleEvent } = await calendar.events.insert({
            calendarId: "primary",
            requestBody: {
              summary: `Amity Greens Sponsor Meeting - ${application.company_name}`.slice(0, 255),
              location: bookedSlot.location || "",
              start: { dateTime: new Date(bookedSlot.starts_at).toISOString() },
              end: { dateTime: new Date(bookedSlot.ends_at).toISOString() }
            }
          });
          if (googleEvent.id) {
            await pool.execute("UPDATE calendar_events SET google_event_id = ? WHERE id = ?", [
              googleEvent.id,
              bookedSlot.id
            ]);
          } else {
            calendarSyncWarning = "The meeting is confirmed in the platform, but Google Calendar did not return an event ID.";
          }
        }
      } catch (error) {
        calendarSyncWarning = "The meeting is confirmed in the platform, but Google Calendar sync failed.";
        console.error("Sponsor meeting confirmed without Google Calendar sync.", error);
      }
    }

    return response.json({
      message: "Your meeting is scheduled.",
      calendarSyncWarning,
      event: {
        id: bookedSlot.id,
        applicationId: application.id,
        startsAt: bookedSlot.starts_at,
        endsAt: bookedSlot.ends_at,
        location: bookedSlot.location
      }
    });
  } catch (error) {
    return next(error);
  }
});

// Organizer-created sponsor meetings and rescheduling.
app.post("/api/calendar/meetings", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    return sendError(response, 410, "Direct meeting creation is disabled. Publish availability from an accepted application instead.");
    const { applicationId, startsAt, endsAt, location = "", description = "" } = request.body;
    const startDate = new Date(startsAt);
    const endDate = new Date(endsAt);

    if (!/^\d+$/.test(String(applicationId))
      || !Number.isFinite(startDate.getTime())
      || !Number.isFinite(endDate.getTime())
      || endDate <= startDate
      || startDate <= new Date()
      || !isValidMeetingPeriod(startDate, endDate)
      || typeof location !== "string"
      || location.trim().length > 255
      || typeof description !== "string"
      || description.length > 5000) {
      return sendError(response, 400, "Choose an approved sponsor, a Monday–Thursday meeting ending by 6:00 PM Manila time, and valid location and description.");
    }

    const [applications] = await pool.execute(
      `SELECT id, sponsor_id, company_name, representative_name, contact_email, status
       FROM sponsorship_applications
       WHERE id = ? AND status = 'approved' AND archived_at IS NULL`,
      [applicationId]
    );
    const application = applications[0];
    if (!application) {
      return sendError(response, 404, "Approved sponsor application not found.");
    }

    const connection = await pool.getConnection();
    let googleEventId = null;
    let calendar = null;
    let calendarSyncWarning = null;
    const summary = `Amity Greens Sponsor Meeting - ${application.company_name}`.slice(0, 255);
    try {
      await connection.beginTransaction();
      const [lockedApplications] = await connection.execute(
        "SELECT id FROM sponsorship_applications WHERE id = ? AND status = 'approved' AND archived_at IS NULL FOR UPDATE",
        [application.id]
      );
      if (!lockedApplications.length) {
        await connection.rollback();
        return sendError(response, 409, "This application is no longer approved for meeting scheduling.");
      }
      const [existingMeetings] = await connection.execute(
        "SELECT id FROM calendar_events WHERE application_id = ? FOR UPDATE",
        [application.id]
      );
      if (existingMeetings.length > 0) {
        await connection.rollback();
        return sendError(response, 409, "This sponsor already has a scheduled meeting. Reschedule the existing meeting instead.");
      }
      const conflict = await findCalendarConflict(connection, startDate, endDate);
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      try {
        calendar = await getUserGoogleCalendar(request.user.sub);
      } catch (error) {
        calendarSyncWarning = "The meeting will be saved in the platform, but Google Calendar could not be reached. Reconnect Google Calendar to sync it.";
        console.error("Could not connect to Google Calendar while scheduling a sponsor meeting.", error);
      }
      if (calendar) {
        try {
          const googleEvent = await calendar.events.insert({
            calendarId: "primary",
            requestBody: {
              summary,
              description: description.trim(),
              location: location.trim(),
              start: { dateTime: startDate.toISOString() },
              end: { dateTime: endDate.toISOString() }
            }
          });
          googleEventId = googleEvent.data.id || null;
        } catch (error) {
          calendarSyncWarning = "The meeting was saved in the platform, but Google Calendar sync failed. Reconnect Google Calendar to sync it.";
          console.error("Sponsor meeting was saved without Google Calendar sync.", error);
          calendar = null;
        }
      }

      const [result] = await connection.execute(
        `INSERT INTO calendar_events
          (created_by_user_id, google_event_id, summary, description, location, application_id, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          request.user.sub,
          googleEventId,
          summary,
          description.trim(),
          location.trim(),
          application.id,
          startDate,
          endDate
        ]
      );
      const meetingTime = startDate.toLocaleString(undefined, {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      });
      await createNotification(connection, {
        userId: application.sponsor_id,
        type: "meeting_scheduled",
        title: "Sponsor meeting scheduled",
        message: `Your sponsorship meeting is scheduled for ${meetingTime}${location.trim() ? ` at ${location.trim()}` : ""}.`,
        applicationId: application.id,
        calendarEventId: result.insertId
      });
      await connection.commit();

      return response.status(201).json({
        event: { id: result.insertId, googleEventId, applicationId: application.id },
        calendarSyncWarning
      });
    } catch (error) {
      await connection.rollback();
      if (googleEventId && calendar) {
        await calendar.events.delete({ calendarId: "primary", eventId: googleEventId }).catch((deleteError) => {
          console.error("Could not remove the unsaved Google Calendar meeting.", deleteError);
        });
      }
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    return next(error);
  }
});

app.put("/api/calendar/meetings/:id", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    return sendError(response, 410, "Direct meeting rescheduling is disabled. Cancel the meeting and publish availability from its accepted application.");
    const { startsAt, endsAt, location = "", description = "" } = request.body;
    const startDate = new Date(startsAt);
    const endDate = new Date(endsAt);

    if (!/^\d+$/.test(request.params.id)
      || !Number.isFinite(startDate.getTime())
      || !Number.isFinite(endDate.getTime())
      || endDate <= startDate
      || startDate <= new Date()
      || !isValidMeetingPeriod(startDate, endDate)
      || typeof location !== "string"
      || location.trim().length > 255
      || typeof description !== "string"
      || description.length > 5000) {
      return sendError(response, 400, "Choose a Monday–Thursday meeting ending by 6:00 PM Manila time and valid location and description.");
    }

    const connection = await pool.getConnection();
    let calendar = null;
    let calendarSyncWarning = null;
    try {
      await connection.beginTransaction();
      const [events] = await connection.execute(
        `SELECT events.google_event_id, events.created_by_user_id, events.application_id,
                events.starts_at, events.ends_at, events.location, events.description,
                applications.sponsor_id, applications.company_name
         FROM calendar_events AS events
         INNER JOIN sponsorship_applications AS applications ON applications.id = events.application_id
         WHERE events.id = ? AND applications.status = 'approved'
         FOR UPDATE`,
        [request.params.id]
      );
      const event = events[0];
      if (!event) {
        await connection.rollback();
        return sendError(response, 404, "Meeting with an approved sponsor not found.");
      }

      const conflict = await findCalendarConflict(connection, startDate, endDate, request.params.id);
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      const wasRescheduled = new Date(event.starts_at).getTime() !== startDate.getTime()
        || new Date(event.ends_at).getTime() !== endDate.getTime()
        || event.location !== location.trim()
        || event.description !== description.trim();

      if (event.google_event_id) {
        try {
          calendar = await getUserGoogleCalendar(event.created_by_user_id);
          if (!calendar) {
            calendarSyncWarning = "The meeting was updated in the platform, but its Google Calendar event could not be reached. Reconnect Google Calendar to sync it.";
          }
        } catch (error) {
          calendarSyncWarning = "The meeting was updated in the platform, but Google Calendar could not be reached. Reconnect Google Calendar to sync it.";
          console.error("Could not connect to Google Calendar while updating a sponsor meeting.", error);
        }
      }

      if (calendar) {
        try {
          await calendar.events.update({
            calendarId: "primary",
            eventId: event.google_event_id,
            requestBody: {
              summary: `Amity Greens Sponsor Meeting - ${event.company_name}`.slice(0, 255),
              description: description.trim(),
              location: location.trim(),
              start: { dateTime: startDate.toISOString() },
              end: { dateTime: endDate.toISOString() }
            }
          });
        } catch (error) {
          calendarSyncWarning = "The meeting was updated in the platform, but Google Calendar sync failed. Reconnect Google Calendar to sync it.";
          console.error("Sponsor meeting was updated without Google Calendar sync.", error);
        }
      }

      await connection.execute(
        `UPDATE calendar_events
         SET starts_at = ?, ends_at = ?, location = ?, description = ?
         WHERE id = ?`,
        [startDate, endDate, location.trim(), description.trim(), request.params.id]
      );
      if (wasRescheduled) {
        const meetingTime = startDate.toLocaleString(undefined, {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit"
        });
        await createNotification(connection, {
          userId: event.sponsor_id,
          type: "meeting_rescheduled",
          title: "Sponsor meeting rescheduled",
          message: `Your sponsorship meeting has been rescheduled to ${meetingTime}${location.trim() ? ` at ${location.trim()}` : ""}.`,
          applicationId: event.application_id,
          calendarEventId: request.params.id
        });
      }
      await connection.commit();
      return response.json({
        message: "Sponsor meeting updated.",
        rescheduled: wasRescheduled,
        calendarSyncWarning
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    return next(error);
  }
});

app.delete("/api/calendar/meetings/:id", requireAuth, requireRole("organizer"), async (request, response, next) => {
  if (!/^\d+$/.test(request.params.id)) {
    return sendError(response, 400, "Meeting ID must be a positive integer.");
  }

  let connection;
  let event;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [events] = await connection.execute(
      `SELECT events.google_event_id, events.created_by_user_id, events.application_id,
              events.starts_at, applications.sponsor_id, applications.company_name,
              transactions.id AS budget_id
       FROM calendar_events AS events
       INNER JOIN sponsorship_applications AS applications ON applications.id = events.application_id
       LEFT JOIN budget_transactions AS transactions ON transactions.calendar_event_id = events.id
       WHERE events.id = ?
       FOR UPDATE`,
      [request.params.id]
    );
    event = events[0];
    if (!event || event.budget_id) {
      await connection.rollback();
      return sendError(response, 404, "Sponsor meeting not found.");
    }

    const meetingTime = new Date(event.starts_at).toLocaleString(undefined, {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
    await createNotification(connection, {
      userId: event.sponsor_id,
      type: "meeting_canceled",
      title: "Sponsor meeting canceled",
      message: `Your sponsorship meeting scheduled for ${meetingTime} has been canceled by the organizer. Contact the organizer to arrange a new time.`,
      applicationId: event.application_id
    });
    await connection.execute("DELETE FROM calendar_events WHERE id = ?", [request.params.id]);
    await connection.commit();
  } catch (error) {
    if (connection) await connection.rollback();
    return next(error);
  } finally {
    if (connection) connection.release();
  }

  let calendarSyncWarning = null;
  if (event.google_event_id) {
    try {
      const calendar = await getUserGoogleCalendar(event.created_by_user_id);
      if (calendar) {
        await calendar.events.delete({
          calendarId: "primary",
          eventId: event.google_event_id
        });
      } else {
        calendarSyncWarning = "The meeting was canceled in the platform, but its Google Calendar event could not be reached.";
      }
    } catch (error) {
      calendarSyncWarning = "The meeting was canceled in the platform, but its Google Calendar event could not be removed.";
      console.error("Sponsor meeting was canceled without Google Calendar sync.", error);
    }
  }

  return response.json({
    message: "Sponsor meeting canceled.",
    calendarSyncWarning
  });
});

// Budget ledger and approval endpoints.
app.get("/api/budget/transactions", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const [transactions] = await pool.execute(
      `SELECT transactions.id, transactions.approval_status, transactions.calendar_event_id,
              transactions.sponsor_name, transactions.category, transactions.amount, transactions.description,
              DATE_FORMAT(transactions.transaction_date, '%Y-%m-%d') AS transaction_date,
              DATE_FORMAT(DATE_SUB(events.ends_at, INTERVAL 1 DAY), '%Y-%m-%d') AS end_date,
              transactions.created_at
       FROM budget_transactions AS transactions
       JOIN calendar_events AS events ON events.id = transactions.calendar_event_id
       ORDER BY transactions.transaction_date DESC, transactions.id DESC`
    );
    const [balanceRows] = await pool.execute(
      `SELECT COALESCE(SUM(transactions.amount), 0.00) AS balance
       FROM budget_transactions AS transactions
       JOIN calendar_events AS events ON events.id = transactions.calendar_event_id
       WHERE transactions.approval_status = 'approved'
         AND DATE_SUB(events.ends_at, INTERVAL 1 DAY) >= CURDATE()`
    );

    return response.json({ balance: balanceRows[0].balance, transactions });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/budget/transactions", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { sponsorName, category, amount, description, transactionDate, endsAtDate = transactionDate } = request.body;
    const normalizedAmount = normalizeBudgetAmount(amount);

    if (!["Financial", "In-Kind", "Media", "Promotional"].includes(category)) {
      return sendError(response, 400, "Select a valid sponsorship category.");
    }

    if (!normalizedAmount) {
      return sendError(response, 400, "Enter a positive amount with no more than two decimal places.");
    }

    if (!isNonEmptyString(sponsorName) || sponsorName.trim().length > 255) {
      return sendError(response, 400, "A sponsor name of 255 characters or fewer is required.");
    }

    if (typeof description !== "string" || description.trim().length > 255) {
      return sendError(response, 400, "Details must be 255 characters or fewer.");
    }

    if (!isValidDateOnly(transactionDate) || !isValidDateOnly(endsAtDate) || endsAtDate < transactionDate) {
      return sendError(response, 400, "Enter a valid budget date range; the end date cannot be before the start date.");
    }

    const exclusiveEnd = new Date(`${endsAtDate}T00:00:00Z`);
    exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
    const exclusiveEndDate = exclusiveEnd.toISOString().slice(0, 10);

    const connection = await pool.getConnection();
    let eventId;
    let transactionId;
    try {
      await connection.beginTransaction();
      const conflict = await findCalendarConflict(
        connection,
        `${transactionDate} 00:00:00`,
        `${exclusiveEndDate} 00:00:00`,
        null,
        null,
        category
      );
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      const [eventResult] = await connection.execute(
        `INSERT INTO calendar_events
          (created_by_user_id, google_event_id, summary, description, location, category, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          request.user.sub,
          null,
          sponsorName.trim(),
          description.trim(),
          normalizedAmount,
          category,
          `${transactionDate} 00:00:00`,
          `${exclusiveEndDate} 00:00:00`
        ]
      );
      eventId = eventResult.insertId;
      const [result] = await connection.execute(
        `INSERT INTO budget_transactions
          (created_by_user_id, approval_status, sponsor_name, category, amount, description, transaction_date, calendar_event_id)
         VALUES (?, 'approved', ?, ?, ?, ?, ?, ?)`,
        [request.user.sub, sponsorName.trim(), category, normalizedAmount, description.trim(), transactionDate, eventId]
      );
      transactionId = result.insertId;
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    let googleCalendarSynced = false;
    try {
      const calendar = await getUserGoogleCalendar(request.user.sub);
      if (calendar) {
        const googleEvent = await calendar.events.insert({
          calendarId: "primary",
          requestBody: {
            summary: sponsorName.trim(),
            description: description.trim(),
            location: normalizedAmount,
            transparency: "transparent",
            start: { date: transactionDate },
            end: { date: exclusiveEndDate }
          }
        });
        await pool.execute(
          "UPDATE calendar_events SET google_event_id = ? WHERE id = ?",
          [googleEvent.data.id, eventId]
        );
        googleCalendarSynced = true;
      }
    } catch (error) {
      console.error("Budget plan saved locally but could not sync to Google Calendar.", error);
    }

    return response.status(201).json({
      transaction: {
        id: transactionId,
        approval_status: "approved",
        calendar_event_id: eventId,
        sponsor_name: sponsorName.trim(),
        category,
        amount: normalizedAmount,
        description: description.trim(),
        transaction_date: transactionDate
      },
      event: { id: eventId },
      googleCalendarSynced,
      message: googleCalendarSynced
        ? "Budget plan saved and synced to Google Calendar."
        : "Budget plan saved to the app calendar."
    });
  } catch (error) {
    return next(error);
  }
});

app.put("/api/budget/transactions/:id", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { sponsorName, category, amount, description, transactionDate, endsAtDate = transactionDate } = request.body;
    const normalizedAmount = normalizeBudgetAmount(amount);
    if (!/^\d+$/.test(request.params.id)
      || !normalizedAmount
      || !["Financial", "In-Kind", "Media", "Promotional"].includes(category)
      || !isNonEmptyString(sponsorName)
      || sponsorName.trim().length > 255
      || typeof description !== "string"
      || description.trim().length > 255
      || !isValidDateOnly(transactionDate)
      || !isValidDateOnly(endsAtDate)
      || endsAtDate < transactionDate) {
      return sendError(response, 400, "Enter a valid sponsor, category, amount, details, and date range.");
    }

    const eventEnd = new Date(`${endsAtDate}T00:00:00Z`);
    eventEnd.setUTCDate(eventEnd.getUTCDate() + 1);
    const endDate = eventEnd.toISOString().slice(0, 10);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        `SELECT transactions.calendar_event_id, events.google_event_id
         FROM budget_transactions AS transactions
         JOIN calendar_events AS events ON events.id = transactions.calendar_event_id
         WHERE transactions.id = ?
         FOR UPDATE`,
        [request.params.id]
      );
      if (!rows[0]) {
        await connection.rollback();
        return sendError(response, 404, "Budget plan not found.");
      }

      const conflict = await findCalendarConflict(
        connection,
        `${transactionDate} 00:00:00`,
        `${endDate} 00:00:00`,
        rows[0].calendar_event_id,
        null,
        category
      );
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      const calendar = rows[0].google_event_id
        ? await getUserGoogleCalendar(request.user.sub)
        : null;
      if (rows[0].google_event_id && !calendar) {
        await connection.rollback();
        return sendError(response, 409, "Reconnect Google Calendar before updating this budget plan.");
      }
      if (calendar) {
        await calendar.events.update({
          calendarId: "primary",
          eventId: rows[0].google_event_id,
          requestBody: {
            summary: sponsorName.trim(),
            description: description.trim(),
            location: normalizedAmount,
            transparency: "transparent",
            start: { date: transactionDate },
            end: { date: endDate }
          }
        });
      }

      await connection.execute(
        `UPDATE calendar_events
         SET summary = ?, description = ?, location = ?, category = ?, starts_at = ?, ends_at = ?
         WHERE id = ?`,
        [sponsorName.trim(), description.trim(), normalizedAmount, category, `${transactionDate} 00:00:00`, `${endDate} 00:00:00`, rows[0].calendar_event_id]
      );
      await connection.execute(
        `UPDATE budget_transactions
         SET sponsor_name = ?, category = ?, amount = ?, description = ?, transaction_date = ?
         WHERE id = ?`,
        [sponsorName.trim(), category, normalizedAmount, description.trim(), transactionDate, request.params.id]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    return response.json({ message: "Budget plan updated." });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/budget/transactions/:id/approval", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { approvalStatus } = request.body;
    if (!/^\d+$/.test(request.params.id) || !["planned", "approved"].includes(approvalStatus)) {
      return sendError(response, 400, "Choose a valid budget approval status.");
    }
    const [result] = await pool.execute(
      "UPDATE budget_transactions SET approval_status = ? WHERE id = ?",
      [approvalStatus, request.params.id]
    );
    if (!result.affectedRows) return sendError(response, 404, "Budget plan not found.");
    return response.json({ approval_status: approvalStatus });
  } catch (error) {
    return next(error);
  }
});

// All-day budget events shown in the organizer calendar.
app.post("/api/calendar/events", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const {
      summary,
      description = "",
      location = "",
      category = null,
      startsAt,
      endsAt,
      allDay = false,
      startsAtDate,
      endsAtDate
    } = request.body;
    let startDate;
    let endDate;
    let startValue;
    let endValue;
    let googleStart;
    let googleEnd;

    if (!isNonEmptyString(summary)) {
      return sendError(response, 400, "A summary is required.");
    }

    if (allDay && !["Financial", "In-Kind", "Media", "Promotional"].includes(category)) {
      return sendError(response, 400, "Select a valid sponsorship category for the budget.");
    }

    if (allDay) {
      if (!normalizeBudgetAmount(location)) {
        return sendError(response, 400, "Enter a valid positive budget amount.");
      }
      if (!isValidDateOnly(startsAtDate) || !isValidDateOnly(endsAtDate) || endsAtDate < startsAtDate) {
        return sendError(response, 400, "Valid start and end dates are required; the end date cannot be before the start date.");
      }

      const exclusiveEnd = new Date(`${endsAtDate}T00:00:00Z`);
      exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
      const exclusiveEndDate = exclusiveEnd.toISOString().slice(0, 10);
      startDate = new Date(`${startsAtDate}T00:00:00Z`);
      endDate = new Date(`${exclusiveEndDate}T00:00:00Z`);
      startValue = `${startsAtDate} 00:00:00`;
      endValue = `${exclusiveEndDate} 00:00:00`;
      googleStart = { date: startsAtDate };
      googleEnd = { date: exclusiveEndDate };
    } else {
      startDate = new Date(startsAt);
      endDate = new Date(endsAt);

      if (Number.isNaN(startDate.getTime())
        || Number.isNaN(endDate.getTime())
        || endDate <= startDate) {
        return sendError(response, 400, "Choose valid start and end times; the end must be after the start.");
      }

      startValue = startDate;
      endValue = endDate;
      googleStart = { dateTime: startDate.toISOString() };
      googleEnd = { dateTime: endDate.toISOString() };
    }

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      return sendError(response, 400, "Summary and valid start/end dates are required; the end must be after the start.");
    }

    const connection = await pool.getConnection();
    let calendar;
    let event;
    try {
      await connection.beginTransaction();
      const conflict = await findCalendarConflict(connection, startValue, endValue, null, null, category);
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      const [storedTokens] = await connection.execute(
        "SELECT access_token, refresh_token, expiry_date FROM google_calendar_tokens WHERE user_id = ?",
        [request.user.sub]
      );
      const storedToken = storedTokens[0];

      if (!storedToken) {
        await connection.rollback();
        return sendError(response, 409, "Connect Google Calendar before creating events.");
      }

      const oauthClient = getGoogleOAuthClient();
      oauthClient.setCredentials({
        access_token: storedToken.access_token,
        refresh_token: storedToken.refresh_token,
        expiry_date: storedToken.expiry_date
      });
      calendar = google.calendar({ version: "v3", auth: oauthClient });
      const googleEvent = await calendar.events.insert({
        calendarId: "primary",
        requestBody: {
          summary,
          description,
          location,
          transparency: "transparent",
          start: googleStart,
          end: googleEnd
        }
      });
      event = googleEvent.data;

      const [result] = await connection.execute(
        `INSERT INTO calendar_events
          (created_by_user_id, google_event_id, summary, description, location, category, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [request.user.sub, event.id, summary, description, location, category, startValue, endValue]
      );
      let budgetId = null;
      if (allDay) {
        const normalizedAmount = normalizeBudgetAmount(location);
        const [budgetResult] = await connection.execute(
          `INSERT INTO budget_transactions
            (created_by_user_id, approval_status, sponsor_name, category, amount, description, transaction_date, calendar_event_id)
           VALUES (?, 'planned', ?, ?, ?, ?, ?, ?)`,
          [request.user.sub, summary.trim(), category, normalizedAmount, description.trim(), startsAtDate, result.insertId]
        );
        budgetId = budgetResult.insertId;
      }
      await connection.commit();

      return response.status(201).json({
        event: {
          id: result.insertId,
          budgetId,
          googleEventId: event.id,
          link: event.htmlLink,
          allDay: Boolean(allDay),
          category,
          approvalStatus: "planned"
        }
      });
    } catch (error) {
      await connection.rollback();
      if (event?.id && calendar) {
        await calendar.events.delete({ calendarId: "primary", eventId: event.id }).catch((deleteError) => {
          console.error("Could not remove the unsaved Google Calendar event.", deleteError);
        });
      }
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    return next(error);
  }
});

app.put("/api/calendar/events/:id", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { summary, description = "", category, amount, startsAtDate, endsAtDate } = request.body;
    const normalizedAmount = normalizeBudgetAmount(amount);
    if (!/^\d+$/.test(request.params.id)
      || !isNonEmptyString(summary)
      || summary.trim().length > 255
      || !normalizedAmount
      || !["Financial", "In-Kind", "Media", "Promotional"].includes(category)
      || !isValidDateOnly(startsAtDate)
      || !isValidDateOnly(endsAtDate)
      || endsAtDate < startsAtDate) {
      return sendError(response, 400, "Enter a valid sponsor, category, budget, and date range.");
    }
    const exclusiveEnd = new Date(`${endsAtDate}T00:00:00Z`);
    exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
    const endDate = exclusiveEnd.toISOString().slice(0, 10);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        `SELECT events.google_event_id, transactions.id AS budget_id, events.created_by_user_id
         FROM calendar_events AS events
         JOIN budget_transactions AS transactions ON transactions.calendar_event_id = events.id
         WHERE events.id = ?
         FOR UPDATE`,
        [request.params.id]
      );
      if (!rows[0]) {
        await connection.rollback();
        return sendError(response, 404, "Budget calendar event not found.");
      }

      const conflict = await findCalendarConflict(
        connection,
        `${startsAtDate} 00:00:00`,
        `${endDate} 00:00:00`,
        request.params.id,
        null,
        category
      );
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      const calendar = rows[0].google_event_id
        ? await getUserGoogleCalendar(rows[0].created_by_user_id)
        : null;
      if (rows[0].google_event_id && !calendar) {
        await connection.rollback();
        return sendError(response, 409, "Reconnect Google Calendar before updating this budget plan.");
      }
      if (calendar) {
        await calendar.events.update({
          calendarId: "primary",
          eventId: rows[0].google_event_id,
          requestBody: {
            summary: summary.trim(),
            description,
            location: normalizedAmount,
            transparency: "transparent",
            start: { date: startsAtDate },
            end: { date: endDate }
          }
        });
      }

      await connection.execute(
        `UPDATE calendar_events
         SET summary = ?, description = ?, location = ?, category = ?, starts_at = ?, ends_at = ?
         WHERE id = ?`,
        [summary.trim(), description, normalizedAmount, category, `${startsAtDate} 00:00:00`, `${endDate} 00:00:00`, request.params.id]
      );
      await connection.execute(
        `UPDATE budget_transactions
         SET sponsor_name = ?, category = ?, amount = ?, description = ?, transaction_date = ?
         WHERE id = ?`,
        [summary.trim(), category, normalizedAmount, description.trim(), startsAtDate, rows[0].budget_id]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    return response.json({ message: "Budget calendar event updated." });
  } catch (error) {
    return next(error);
  }
});

// Centralized API error response and server startup.
app.use((error, request, response, next) => {
  if (request.performanceContext) {
    logPerformanceEvent("request.error", {
      ...request.performanceContext,
      ...getSafeErrorFields(error)
    });
  } else {
    console.error(error);
  }
  if (response.headersSent) {
    return next(error);
  }

  if (error.code === "ER_NET_PACKET_TOO_LARGE") {
    return sendError(
      response,
      500,
      "MySQL's max_allowed_packet is too small for this budget document. Set it to 64M in my.ini under [mysqld], then restart MySQL."
    );
  }

  return sendError(response, 500, "An unexpected server error occurred.");
});

const onServerStart = () => {
  console.log(`Amity Greens API listening on port ${port}`);
  if (localLoadTestMode) {
    console.log(`Load-test mode is bound to 127.0.0.1; API rate limit is ${apiRequestLimit} requests per 15 minutes.`);
  }
  purgeOldVerificationTokens().catch((error) => {
    console.error("Could not purge old email verification tokens.", error);
  });

  purgeExpiredUnverifiedUsers().catch((error) => {
    console.error("Could not delete expired unverified accounts.", error);
  });
  runApplicationArchiveMaintenance().catch((error) => {
    if (performanceInstrumentationEnabled) {
      logPerformanceEvent("archive.error", getSafeErrorFields(error));
    } else {
      console.error("Could not archive expired sponsorship applications.", error);
    }
  }).finally(scheduleApplicationArchiveMaintenance);
};

if (localLoadTestMode) {
  app.listen(port, "127.0.0.1", onServerStart);
} else {
  app.listen(port, onServerStart);
}

const verificationTokenCleanupInterval = setInterval(() => {
  purgeOldVerificationTokens().catch((error) => {
    console.error("Could not purge old email verification tokens.", error);
  });
}, 24 * 60 * 60 * 1000);
verificationTokenCleanupInterval.unref();

const unverifiedUserCleanupInterval = setInterval(() => {
  purgeExpiredUnverifiedUsers().catch((error) => {
    console.error("Could not delete expired unverified accounts.", error);
  });
}, 60 * 60 * 1000);
unverifiedUserCleanupInterval.unref();

const scheduleApplicationArchiveMaintenance = () => {
  const timer = setTimeout(() => {
    runApplicationArchiveMaintenance()
      .catch((error) => {
        if (performanceInstrumentationEnabled) {
          logPerformanceEvent("archive.error", getSafeErrorFields(error));
        } else {
          console.error("Could not archive expired sponsorship applications.", error);
        }
      })
      .finally(scheduleApplicationArchiveMaintenance);
  }, applicationArchiveFreshnessIntervalMs);
  timer.unref();
};
