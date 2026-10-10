require("dotenv").config();

const bcrypt = require("bcryptjs");
const cors = require("cors");
const crypto = require("crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const mysql = require("mysql2/promise");
const nodemailer = require("nodemailer");
const { google } = require("googleapis");

const app = express();
const port = Number(process.env.PORT || 3000);
const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret) {
  throw new Error("JWT_SECRET must be set in the backend .env file.");
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || "amity_greens",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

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

const findCalendarConflict = async (connection, startsAt, endsAt, excludeEventId = null) => {
  const excludedEventClause = excludeEventId === null ? "" : "AND id <> ?";
  const parameters = excludeEventId === null
    ? [endsAt, startsAt]
    : [endsAt, startsAt, excludeEventId];
  const [events] = await connection.execute(
    `SELECT id, summary, starts_at, ends_at
     FROM calendar_events
     WHERE starts_at < ? AND ends_at > ?
       AND NOT (TIME(starts_at) = '00:00:00' AND TIME(ends_at) = '00:00:00')
       ${excludedEventClause}
     ORDER BY starts_at
     LIMIT 1
     FOR UPDATE`,
    parameters
  );
  return events[0] || null;
};

const sendCalendarConflict = (response, event) => {
  const startsAt = new Date(event.starts_at);
  const endsAt = new Date(event.ends_at);
  const conflictTime = `${startsAt.toLocaleString()}–${endsAt.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  })}`;
  return response.status(409).json({
    error: `This time overlaps with "${event.summary}" (${conflictTime}). Choose another time.`,
    conflict: {
      eventId: event.id,
      summary: event.summary,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString()
    }
  });
};

const sponsorAvailabilitySummary = "Amity Greens Sponsor Meeting Availability";

const mailer = process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD
  ? nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD
    }
  })
  : null;

const developmentOtpEnabled = process.env.NODE_ENV !== "production"
  && process.env.EMAIL_VERIFICATION_MODE === "development";

const allowedOrigins = new Set([
  process.env.CLIENT_ORIGIN,
  "http://localhost:5500",
  "http://127.0.0.1:5500"
].filter(Boolean));

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Origin is not allowed by CORS."));
  }
}));
app.use(express.json({ limit: "8mb" }));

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

const createVerificationToken = () => String(crypto.randomInt(100000, 1000000));

const sendVerificationEmail = async (email, token) => {
  if (!mailer) {
    throw new Error("Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD in backend/.env.");
  }

  await mailer.sendMail({
    from: `Amity Greens <${process.env.GMAIL_USER}>`,
    to: email,
    subject: "Verify your Amity Greens account",
    text: `Your Amity Greens verification code is ${token}. It expires in 30 minutes.`,
    html: `<p>Your Amity Greens verification code is:</p><h2>${token}</h2><p>This code expires in 30 minutes.</p>`
  });
};

const issueVerificationToken = async (userId, email) => {
  const token = createVerificationToken();
  const tokenHash = hashVerificationToken(token);

  await pool.execute(
    "UPDATE email_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = ? AND used_at IS NULL",
    [userId]
  );
  await pool.execute(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
    [userId, tokenHash]
  );

  if (developmentOtpEnabled) {
    return token;
  }

  await sendVerificationEmail(email, token);
  return null;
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
      a.budget_outline_data IS NOT NULL AS has_budget_outline,
      a.status,
      a.google_form_sync_status,
      a.google_form_response_id,
      a.google_form_sync_error,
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

    if (!email || !email.includes("@") || typeof password !== "string" || password.length < 8) {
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
    let verificationCode;
    try {
      verificationCode = await issueVerificationToken(user.id, user.email);
    } catch (emailError) {
      console.error(emailError);
      await pool.execute("DELETE FROM users WHERE id = ?", [user.id]);
      return response.status(503).json({
        error: "The account was not created because the verification email could not be sent. Configure Gmail and try again."
      });
    }

    return response.status(201).json({
      user,
      token: createToken(user),
      verificationRequired: true,
      ...(developmentOtpEnabled ? { developmentVerificationCode: verificationCode } : {})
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
      return response.json({ message: "If the account exists, a verification email has been sent." });
    }

    const verificationCode = await issueVerificationToken(user.id, user.email);
    return response.json({
      message: developmentOtpEnabled ? "Local development verification code generated." : "Verification email sent.",
      ...(developmentOtpEnabled ? { developmentVerificationCode: verificationCode } : {})
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/verify-email", async (request, response, next) => {
  try {
    const token = typeof request.body.token === "string" ? request.body.token.trim() : "";

    if (!/^\d{6}$/.test(token)) {
      return sendError(response, 400, "Verification token is required.");
    }

    const [tokens] = await pool.execute(
      `SELECT id, user_id FROM email_verification_tokens
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()`,
      [hashVerificationToken(token)]
    );
    const verification = tokens[0];

    if (!verification) {
      return sendError(response, 400, "The verification code is invalid or expired.");
    }

    await pool.execute("UPDATE users SET email_verified = TRUE WHERE id = ?", [verification.user_id]);
    await pool.execute("UPDATE email_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?", [verification.id]);

    return response.json({ message: "Email address verified successfully." });
  } catch (error) {
    return next(error);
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
      return sendError(response, 403, "Verify your email before signing in.");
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

      if (!expectedMimeType
        || typeof budgetFile.name !== "string"
        || budgetFile.name.length > 255
        || /[\u0000-\u001f\u007f/\\]/.test(budgetFile.name)
        || typeof budgetFile.mimeType !== "string"
        || (budgetFile.mimeType && budgetFile.mimeType !== expectedMimeType)
        || typeof base64Data !== "string"
        || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64Data)) {
        return sendError(response, 400, "Upload a supported budget document with a valid filename and file type.");
      }

      budgetOutlineData = Buffer.from(base64Data, "base64");
      if (budgetOutlineData.length === 0 || budgetOutlineData.length > 5 * 1024 * 1024
        || budgetOutlineData.toString("base64") !== base64Data) {
        return sendError(response, 400, "Budget documents must be non-empty and no larger than 5 MB.");
      }
      budgetReference = budgetFile.name;
      budgetOutlineMimeType = expectedMimeType;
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

    let googleFormSync = { status: "not_configured", error: null };
    const formUrl = process.env.GOOGLE_FORMS_WEB_APP_URL;
    const formSecret = process.env.GOOGLE_FORMS_SHARED_SECRET;

    if (formUrl || formSecret) {
      if (!formUrl || !formSecret) {
        googleFormSync = {
          status: "failed",
          error: "Google Forms sync requires both GOOGLE_FORMS_WEB_APP_URL and GOOGLE_FORMS_SHARED_SECRET."
        };
      } else {
        try {
          const formResponse = await fetch(formUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              secret: formSecret,
              response: {
                companyName: companyName.trim(),
                representativeFirstName: representativeFirstName.trim(),
                representativeLastName: representativeLastName.trim(),
                contactEmail: normalizedContactEmail,
                phone: phone ? phone.trim() : "",
                category: category.trim(),
                details: details.trim(),
                proposedAmount: proposedAmount === null ? "" : String(proposedAmount),
                budgetReference: budgetReference || ""
              },
              budgetFile: budgetOutlineData ? {
                name: budgetReference,
                mimeType: budgetOutlineMimeType,
                data: budgetOutlineData.toString("base64")
              } : null
            }),
            signal: AbortSignal.timeout(60000)
          });
          const payload = await formResponse.json();

          if (!formResponse.ok || payload.status !== "ok" || !payload.responseId) {
            throw new Error(payload.error || `Google Forms returned HTTP ${formResponse.status}.`);
          }

          googleFormSync = { status: "synced", responseId: payload.responseId, error: null };
        } catch (error) {
          console.error("Sponsorship application was saved, but Google Forms sync failed.", error);
          googleFormSync = { status: "failed", error: error.message.slice(0, 500) };
        }
      }

      await pool.execute(
        `UPDATE sponsorship_applications
         SET google_form_sync_status = ?, google_form_response_id = ?, google_form_sync_error = ?
         WHERE id = ?`,
        [googleFormSync.status, googleFormSync.responseId || null, googleFormSync.error, result.insertId]
      );
    }

    return response.status(201).json({
      application: await getApplication(result.insertId),
      googleFormSync
    });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/applications", requireAuth, async (request, response, next) => {
  try {
    const status = typeof request.query.status === "string" ? request.query.status : "";
    const category = typeof request.query.category === "string" ? request.query.category.trim() : "";
    const search = typeof request.query.search === "string" ? request.query.search.trim() : "";
    const submittedOn = typeof request.query.submittedOn === "string" ? request.query.submittedOn : "";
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

    if (search.length > 100) {
      return sendError(response, 400, "Search must be 100 characters or fewer.");
    }

    if (submittedOn && !isValidDateOnly(submittedOn)) {
      return sendError(response, 400, "submittedOn must be a valid date in YYYY-MM-DD format.");
    }

    const values = [];
    const conditions = [];

    const fromClause = ` FROM sponsorship_applications a
      INNER JOIN users u ON u.id = a.sponsor_id
      LEFT JOIN sponsor_profiles p ON p.user_id = a.sponsor_id`;
    const selectClause = `SELECT a.id, a.sponsor_id, a.category, a.details, a.proposed_amount,
      a.budget_reference, a.status, a.submitted_at, a.updated_at,
      COALESCE(a.contact_email, u.email) AS sponsor_email,
      COALESCE(a.company_name, p.company_name) AS company_name,
      COALESCE(a.representative_name, p.representative_name) AS representative_name
      ${fromClause}`;

    if (request.user.role === "sponsor") {
      conditions.push("a.sponsor_id = ?");
      values.push(request.user.sub);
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
      conditions.push(`(COALESCE(a.company_name, p.company_name) LIKE ?
        OR COALESCE(a.representative_name, p.representative_name) LIKE ?
        OR COALESCE(a.contact_email, u.email) LIKE ?)`);
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (submittedOn) {
      conditions.push("a.submitted_at >= ? AND a.submitted_at < DATE_ADD(?, INTERVAL 1 DAY)");
      values.push(submittedOn, submittedOn);
    }

    const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";
    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total${fromClause}${whereClause}`,
      values
    );
    const totalItems = Number(countRows[0].total);
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const currentPage = Math.min(page, totalPages);

    const [applications] = await pool.execute(
      `${selectClause}${whereClause} ORDER BY a.submitted_at DESC LIMIT ? OFFSET ?`,
      [...values, pageSize, (currentPage - 1) * pageSize]
    );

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
  const connection = await pool.getConnection();

  try {
    const { status, remarks = null } = request.body;
    const allowedStatuses = ["approved", "rejected"];

    if (!allowedStatuses.includes(status)) {
      return sendError(response, 400, "Status must be approved or rejected.");
    }

    await connection.beginTransaction();
    const [applications] = await connection.execute(
      "SELECT status, sponsor_id FROM sponsorship_applications WHERE id = ? FOR UPDATE",
      [request.params.id]
    );

    if (!applications[0]) {
      await connection.rollback();
      return sendError(response, 404, "Application not found.");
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
      await connection.execute(
        `INSERT INTO notifications
          (user_id, notification_type, title, message, related_application_id)
         VALUES (?, ?, ?, ?, ?)`,
        [
          applications[0].sponsor_id,
          `application_${status}`,
          `Application ${status}`,
          isApproved
            ? "Your sponsorship application has been approved."
            : "Your sponsorship application has been rejected.",
          request.params.id
        ]
      );
    }

    await connection.commit();
    return response.json({ application: await getApplication(request.params.id) });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
});

app.get("/api/calendar/connect", requireAuth, requireRole("organizer"), (request, response) => {
  try {
    const oauthClient = getGoogleOAuthClient();
    const state = jwt.sign({ sub: request.user.sub, purpose: "google-calendar" }, jwtSecret, { expiresIn: "10m" });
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
  try {
    const { code, state } = request.query;
    const stateData = jwt.verify(state, jwtSecret);

    if (stateData.purpose !== "google-calendar" || !code) {
      return response.status(400).send("Invalid Google Calendar authorization response.");
    }

    const oauthClient = getGoogleOAuthClient();
    const { tokens } = await oauthClient.getToken(code);

    if (!tokens.refresh_token) {
      return response.status(400).send("Google did not return a refresh token. Disconnect the app in Google Account settings and try again.");
    }

    await pool.execute(
      `INSERT INTO google_calendar_tokens (user_id, access_token, refresh_token, expiry_date)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        access_token = VALUES(access_token),
        refresh_token = VALUES(refresh_token),
        expiry_date = VALUES(expiry_date)`,
      [stateData.sub, tokens.access_token || "", tokens.refresh_token, tokens.expiry_date || null]
    );

    const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5500";
    return response.redirect(303, `${clientOrigin}/organizer-pov/schedule-availability.html?calendar=connected`);
  } catch (error) {
    console.error(error);
    return response.status(400).send("Google Calendar connection failed.");
  }
});

app.get("/api/calendar/events", requireAuth, async (request, response, next) => {
  try {
    const [events] = await pool.execute(
      `SELECT events.id, events.google_event_id, events.summary, events.description, events.location, events.category,
              events.application_id, events.starts_at, events.ends_at, events.created_at,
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
       ORDER BY events.starts_at ASC`
    );

    return response.json({ events });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/calendar/availability", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { startsAt, endsAt, location = "" } = request.body;
    const startDate = new Date(startsAt);
    const endDate = new Date(endsAt);
    if (!Number.isFinite(startDate.getTime())
      || !Number.isFinite(endDate.getTime())
      || endDate <= startDate
      || startDate <= new Date()
      || typeof location !== "string"
      || !location.trim()
      || location.trim().length > 255) {
      return sendError(response, 400, "Choose a future availability time and a valid location.");
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const conflict = await findCalendarConflict(connection, startDate, endDate);
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      const [result] = await connection.execute(
        `INSERT INTO calendar_events
          (created_by_user_id, summary, description, location, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          request.user.sub,
          sponsorAvailabilitySummary,
          "Open meeting time published by the organizer for approved sponsors.",
          location.trim(),
          startDate,
          endDate
        ]
      );
      await connection.commit();
      return response.status(201).json({
        availability: {
          id: result.insertId,
          startsAt: startDate,
          endsAt: endDate,
          location: location.trim()
        }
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

app.get("/api/calendar/availability", requireAuth, requireRole("sponsor"), async (request, response, next) => {
  try {
    const [applications] = await pool.execute(
      `SELECT id, company_name, category
       FROM sponsorship_applications
       WHERE sponsor_id = ? AND status = 'approved'
       ORDER BY company_name, id`,
      [request.user.sub]
    );
    const [availability] = await pool.execute(
      `SELECT id, starts_at, ends_at, location
       FROM calendar_events
       WHERE summary = ?
         AND application_id IS NULL
         AND starts_at > CURRENT_TIMESTAMP
       ORDER BY starts_at`,
      [sponsorAvailabilitySummary]
    );
    return response.json({ applications, availability });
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
      `SELECT id, company_name, status
       FROM sponsorship_applications
       WHERE id = ? AND sponsor_id = ? AND status = 'approved'`,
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
        `SELECT id, created_by_user_id, google_event_id, starts_at, ends_at, location
         FROM calendar_events
         WHERE id = ? AND summary = ? AND application_id IS NULL
         FOR UPDATE`,
        [request.params.id, sponsorAvailabilitySummary]
      );
      const slot = slots[0];
      if (!slot || new Date(slot.starts_at) <= new Date()) {
        await connection.rollback();
        return sendError(response, 409, "That organizer availability is no longer open. Refresh the schedule and choose another time.");
      }

      const conflict = await findCalendarConflict(
        connection,
        new Date(slot.starts_at),
        new Date(slot.ends_at),
        slot.id
      );
      if (conflict) {
        await connection.rollback();
        return sendCalendarConflict(response, conflict);
      }

      await connection.execute(
        `UPDATE calendar_events
         SET summary = ?, application_id = ?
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
      await connection.execute(
        `INSERT INTO notifications
          (user_id, notification_type, title, message, related_application_id, related_calendar_event_id)
         VALUES (?, 'meeting_scheduled', 'Sponsor meeting confirmed', ?, ?, ?)`,
        [
          request.user.sub,
          `Your sponsorship meeting is confirmed for ${meetingTime}${slot.location ? ` at ${slot.location}` : ""}.`,
          application.id,
          slot.id
        ]
      );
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

app.post("/api/calendar/meetings", requireAuth, requireRole("organizer"), async (request, response, next) => {
  try {
    const { applicationId, startsAt, endsAt, location = "", description = "" } = request.body;
    const startDate = new Date(startsAt);
    const endDate = new Date(endsAt);

    if (!/^\d+$/.test(String(applicationId))
      || !Number.isFinite(startDate.getTime())
      || !Number.isFinite(endDate.getTime())
      || endDate <= startDate
      || startDate <= new Date()
      || typeof location !== "string"
      || location.trim().length > 255
      || typeof description !== "string"
      || description.length > 5000) {
      return sendError(response, 400, "Choose an approved sponsor, a future meeting time, and valid location and description.");
    }

    const [applications] = await pool.execute(
      `SELECT id, sponsor_id, company_name, representative_name, contact_email, status
       FROM sponsorship_applications
       WHERE id = ? AND status = 'approved'`,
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
      await connection.execute(
        `INSERT INTO notifications
          (user_id, notification_type, title, message, related_application_id, related_calendar_event_id)
         VALUES (?, 'meeting_scheduled', 'Sponsor meeting scheduled', ?, ?, ?)`,
        [
          application.sponsor_id,
          `Your sponsorship meeting is scheduled for ${meetingTime}${location.trim() ? ` at ${location.trim()}` : ""}.`,
          application.id,
          result.insertId
        ]
      );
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
    const { startsAt, endsAt, location = "", description = "" } = request.body;
    const startDate = new Date(startsAt);
    const endDate = new Date(endsAt);

    if (!/^\d+$/.test(request.params.id)
      || !Number.isFinite(startDate.getTime())
      || !Number.isFinite(endDate.getTime())
      || endDate <= startDate
      || startDate <= new Date()
      || typeof location !== "string"
      || location.trim().length > 255
      || typeof description !== "string"
      || description.length > 5000) {
      return sendError(response, 400, "Choose a future meeting time and valid location and description.");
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
        await connection.execute(
          `INSERT INTO notifications
            (user_id, notification_type, title, message, related_application_id, related_calendar_event_id)
           VALUES (?, 'meeting_rescheduled', 'Sponsor meeting rescheduled', ?, ?, ?)`,
          [
            event.sponsor_id,
            `Your sponsorship meeting has been rescheduled to ${meetingTime}${location.trim() ? ` at ${location.trim()}` : ""}.`,
            event.application_id,
            request.params.id
          ]
        );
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
      return sendError(response, 400, "Enter a valid date range; the end date cannot be before the start date.");
    }

    const exclusiveEnd = new Date(`${endsAtDate}T00:00:00Z`);
    exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
    const exclusiveEndDate = exclusiveEnd.toISOString().slice(0, 10);

    const connection = await pool.getConnection();
    let eventId;
    let transactionId;
    try {
      await connection.beginTransaction();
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

    const [rows] = await pool.execute(
      `SELECT transactions.calendar_event_id, events.google_event_id
       FROM budget_transactions AS transactions
       JOIN calendar_events AS events ON events.id = transactions.calendar_event_id
       WHERE transactions.id = ?`,
      [request.params.id]
    );
    if (!rows[0]) return sendError(response, 404, "Budget plan not found.");
    const eventEnd = new Date(`${endsAtDate}T00:00:00Z`);
    eventEnd.setUTCDate(eventEnd.getUTCDate() + 1);
    const endDate = eventEnd.toISOString().slice(0, 10);
    const calendar = rows[0].google_event_id
      ? await getUserGoogleCalendar(request.user.sub)
      : null;
    if (rows[0].google_event_id && !calendar) {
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
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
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

      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
        return sendError(response, 400, "Valid start and end times are required; the end must be after the start.");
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
      if (!allDay) {
        const conflict = await findCalendarConflict(connection, startDate, endDate);
        if (conflict) {
          await connection.rollback();
          return sendCalendarConflict(response, conflict);
        }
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
    const [rows] = await pool.execute(
      `SELECT events.google_event_id, transactions.id AS budget_id, events.created_by_user_id
       FROM calendar_events AS events
       JOIN budget_transactions AS transactions ON transactions.calendar_event_id = events.id
       WHERE events.id = ?`,
      [request.params.id]
    );
    if (!rows[0]) return sendError(response, 404, "Budget calendar event not found.");

    const exclusiveEnd = new Date(`${endsAtDate}T00:00:00Z`);
    exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
    const endDate = exclusiveEnd.toISOString().slice(0, 10);
    const calendar = rows[0].google_event_id
      ? await getUserGoogleCalendar(rows[0].created_by_user_id)
      : null;
    if (rows[0].google_event_id && !calendar) {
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
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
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

app.use((error, request, response, next) => {
  console.error(error);
  if (response.headersSent) {
    return next(error);
  }

  return sendError(response, 500, "An unexpected server error occurred.");
});

app.listen(port, () => {
  console.log(`Amity Greens API listening on port ${port}`);
});
