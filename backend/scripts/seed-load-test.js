require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

const testDatabase = process.env.DB_NAME || "";
const organizerEmail = "loadtest-organizer@example.invalid";
const sponsorEmail = "loadtest-sponsor@example.invalid";
const databaseHost = process.env.DB_HOST || "127.0.0.1";
const records = Number(process.argv[2] || 50000);

if (!/^amity_greens_loadtest_[a-z0-9_]+$/.test(testDatabase) || testDatabase.length > 64) {
  throw new Error("Refusing to seed: DB_NAME must be a dedicated name beginning with amity_greens_loadtest_.");
}
if (!["127.0.0.1", "localhost", "::1"].includes(databaseHost.toLowerCase())) {
  throw new Error("Refusing to seed a remote database; DB_HOST must be local.");
}
if (process.env.LOAD_TEST_SEED_CONFIRM !== "YES") {
  throw new Error("Set LOAD_TEST_SEED_CONFIRM=YES to create or replace synthetic load-test rows.");
}
if (!Number.isSafeInteger(records) || records < 1 || records > 200000) {
  throw new Error("Record count must be an integer between 1 and 200000.");
}

const createUser = async (connection, email, role, passwordHash) => {
  await connection.execute(
    `INSERT INTO users (email, password_hash, role, email_verified)
     VALUES (?, ?, ?, TRUE)
     ON DUPLICATE KEY UPDATE
       password_hash = ?, role = ?, email_verified = TRUE`,
    [email, passwordHash, role, passwordHash, role]
  );
  const [rows] = await connection.execute("SELECT id FROM users WHERE email = ?", [email]);
  return rows[0].id;
};

const seed = async () => {
  const connection = await mysql.createConnection({
    host: databaseHost,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    multipleStatements: true
  });

  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${testDatabase}\`
       CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await connection.query(`USE \`${testDatabase}\``);

    const schemaPath = path.join(__dirname, "..", "..", "database", "schema.sql");
    const schemaSql = fs.readFileSync(schemaPath, "utf8")
      .replace(
        /^CREATE DATABASE IF NOT EXISTS amity_greens\s+CHARACTER SET utf8mb4\s+COLLATE utf8mb4_unicode_ci;\s*USE amity_greens;\s*/i,
        ""
      );
    if (schemaSql === fs.readFileSync(schemaPath, "utf8")) {
      throw new Error("Could not adapt database/schema.sql for the isolated load-test database.");
    }
    await connection.query(schemaSql);

    const [existingSponsors] = await connection.execute(
      "SELECT id FROM users WHERE email = ?",
      [sponsorEmail]
    );
    const [existingApplications] = existingSponsors[0]
      ? await connection.execute(
        "SELECT COUNT(*) AS total FROM sponsorship_applications WHERE sponsor_id <> ?",
        [existingSponsors[0].id]
      )
      : await connection.execute(
        "SELECT COUNT(*) AS total FROM sponsorship_applications"
      );
    if (Number(existingApplications[0].total) > 0) {
      throw new Error(
        "The isolated load-test database contains unrelated applications; refusing to seed."
      );
    }

    const organizerPassword = crypto.randomBytes(24).toString("hex");
    const passwordHash = await bcrypt.hash(organizerPassword, 12);
    const organizerId = await createUser(connection, organizerEmail, "organizer", passwordHash);
    const sponsorId = await createUser(connection, sponsorEmail, "sponsor", passwordHash);

    await connection.execute(
      "DELETE FROM sponsorship_applications WHERE sponsor_id = ?",
      [sponsorId]
    );

    const batchSize = 500;
    const categories = ["Financial", "In-Kind", "Media", "Promotional"];
    const statuses = ["pending", "approved", "rejected"];
    const now = Date.now();

    for (let start = 1; start <= records; start += batchSize) {
      const batch = [];
      const end = Math.min(start + batchSize, records + 1);
      for (let index = start; index < end; index += 1) {
        const submittedAt = new Date(now - (index % 20) * 24 * 60 * 60 * 1000);
        batch.push([
          sponsorId,
          `Load Test Sponsor ${index}`,
          `Synthetic Representative ${index}`,
          sponsorEmail,
          "555-0100",
          categories[index % categories.length],
          `Synthetic load-test application ${index}`,
          ((index % 10000) + 1) * 100,
          statuses[index % statuses.length],
          submittedAt
        ]);
      }

      const rowPlaceholders = batch.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      await connection.execute(
        `INSERT INTO sponsorship_applications
          (sponsor_id, company_name, representative_name, contact_email, phone,
           category, details, proposed_amount, status, submitted_at)
         VALUES ${rowPlaceholders}`,
        batch.flat()
      );
    }

    console.log(`Seeded ${records} synthetic applications in ${testDatabase}.`);
    console.log(`Organizer email: ${organizerEmail}`);
    console.log(`Organizer password (local test only): ${organizerPassword}`);
    console.log(`Organizer user id: ${organizerId}`);
  } finally {
    await connection.end();
  }
};

seed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
