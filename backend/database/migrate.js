require("dotenv").config({ path: require("node:path").resolve(__dirname, "../.env") });

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");

const migrationsDirectory = path.join(__dirname, "migrations");
const obsoleteMigrations = new Set([
  "20261018_restrict_schedules_to_single_day.sql"
]);
const baselineCutoff = "20261104_add_email_verification_token_retention.sql";

const splitStatements = (sql) => sql
  .split(/;\s*(?:\r?\n|$)/)
  .map((statement) => statement.trim())
  .filter(Boolean);

const splitAlterClauses = (clauses) => {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  let escaped = false;

  for (let index = 0; index < clauses.length; index += 1) {
    const character = clauses[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\" && quote) {
      escaped = true;
      continue;
    }
    if (quote) {
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    } else if (character === "," && depth === 0) {
      parts.push(clauses.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(clauses.slice(start).trim());
  return parts.filter(Boolean);
};

const quoteIdentifier = (identifier) => `\`${identifier.replace(/`/g, "``")}\``;

const columnExists = async (connection, table, column) => {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
     LIMIT 1`,
    [table, column]
  );
  return rows.length > 0;
};

const indexExists = async (connection, table, index) => {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
     LIMIT 1`,
    [table, index]
  );
  return rows.length > 0;
};

const constraintExists = async (connection, table, constraint) => {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM information_schema.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?
     LIMIT 1`,
    [table, constraint]
  );
  return rows.length > 0;
};

const tableExists = async (connection, table) => {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
     LIMIT 1`,
    [table]
  );
  return rows.length > 0;
};

const isClauseAlreadyApplied = async (connection, table, clause) => {
  let match = clause.match(/^ADD\s+(?:COLUMN\s+)?`?(\w+)`?\b/i);
  if (match && !/^(?:UNIQUE|FULLTEXT|SPATIAL|CONSTRAINT|FOREIGN|PRIMARY|KEY|INDEX)\b/i.test(match[1])) {
    return columnExists(connection, table, match[1]);
  }

  match = clause.match(/^ADD\s+(?:(?:UNIQUE|FULLTEXT|SPATIAL)\s+)?(?:KEY|INDEX)\s+`?(\w+)`?/i);
  if (match) return indexExists(connection, table, match[1]);

  match = clause.match(/^ADD\s+CONSTRAINT\s+`?(\w+)`?/i);
  if (match) return constraintExists(connection, table, match[1]);

  match = clause.match(/^DROP\s+COLUMN\s+`?(\w+)`?/i);
  if (match) return !(await columnExists(connection, table, match[1]));

  match = clause.match(/^DROP\s+(?:KEY|INDEX)\s+`?(\w+)`?/i);
  if (match) return !(await indexExists(connection, table, match[1]));

  match = clause.match(/^DROP\s+(?:CONSTRAINT|FOREIGN\s+KEY)\s+`?(\w+)`?/i);
  if (match) return !(await constraintExists(connection, table, match[1]));

  return false;
};

const isStatementAlreadyApplied = async (connection, statement) => {
  const createTable = statement.match(/^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?(\w+)`?/i);
  if (createTable) return tableExists(connection, createTable[1]);

  const alterTable = statement.match(/^ALTER\s+TABLE\s+`?(\w+)`?\s+([\s\S]+)$/i);
  if (alterTable) {
    const [, table, clauseText] = alterTable;
    const clauses = splitAlterClauses(clauseText);
    const statuses = await Promise.all(
      clauses.map((clause) => isClauseAlreadyApplied(connection, table, clause))
    );
    if (statuses.every(Boolean)) return true;
    if (statuses.some(Boolean)) {
      const pendingClauses = clauses.filter((_, index) => !statuses[index]);
      return `ALTER TABLE ${quoteIdentifier(table)} ${pendingClauses.join(", ")}`;
    }
  }
  return false;
};

const isDestructive = (statement) =>
  /\b(?:DROP\s+(?:TABLE|COLUMN|DATABASE)|TRUNCATE(?:\s+TABLE)?|DELETE\s+FROM)\b/i.test(statement);

const getSchemaBaseline = async (connection) => {
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  const tables = [...schema.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?(\w+)`?\s*\(([\s\S]*?)\)\s*;/gi)];

  if (tables.length === 0) {
    throw new Error("No CREATE TABLE definitions were found in database/schema.sql.");
  }

  for (const [, table, body] of tables) {
    const definitions = body.split(/\r?\n/);
    const expectedColumns = definitions
      .filter((line) => !/^\s*(?:PRIMARY\s+KEY|UNIQUE\s+KEY|KEY|INDEX|CONSTRAINT|FOREIGN\s+KEY|CHECK)\b/i.test(line))
      .map((line) => line.match(/^\s+`?([a-zA-Z_]\w*)`?\s+/))
      .filter(Boolean)
      .map((match) => match[1])
      .filter((column) => !(table === "email_verification_tokens" && column === "purpose"));
    const expectedIndexes = definitions
      .map((line) => line.match(/^\s+(?:(?:UNIQUE|FULLTEXT|SPATIAL)\s+)?(?:KEY|INDEX)\s+`?(\w+)`?/i))
      .filter(Boolean)
      .map((match) => match[1])
      .filter((index) => !(
        table === "email_verification_tokens"
        && ["idx_email_verification_created_at", "idx_email_verification_purpose"].includes(index)
      ));
    if (definitions.some((line) => /^\s+PRIMARY\s+KEY\b/i.test(line))) {
      expectedIndexes.push("PRIMARY");
    }
    const expectedConstraints = definitions
      .map((line) => line.match(/^\s+CONSTRAINT\s+`?(\w+)`?/i))
      .filter(Boolean)
      .map((match) => match[1]);

    for (const column of expectedColumns) {
      if (!(await columnExists(connection, table, column))) return false;
    }
    for (const index of expectedIndexes) {
      if (!(await indexExists(connection, table, index))) return false;
    }
    for (const constraint of expectedConstraints) {
      if (!(await constraintExists(connection, table, constraint))) return false;
    }
  }
  return true;
};

const ensureMigrationTable = async (connection) => {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_name VARCHAR(255) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (migration_name)
    ) ENGINE=InnoDB
  `);
};

const getConnectionOptions = () => ({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || "amity_greens",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || ""
});

const runMigrations = async ({ allowDestructive = false, log = console.log } = {}) => {
  const connection = await mysql.createConnection(getConnectionOptions());
  try {
    await ensureMigrationTable(connection);
    const [existingMigrations] = await connection.query(
      "SELECT migration_name, checksum FROM schema_migrations"
    );
    const appliedMigrations = new Map(
      existingMigrations.map(({ migration_name, checksum }) => [migration_name, checksum])
    );

    if (appliedMigrations.size === 0 && await getSchemaBaseline(connection)) {
      const files = fs.readdirSync(migrationsDirectory)
        .filter((file) => file.endsWith(".sql") && !obsoleteMigrations.has(file))
        .sort();
      const baselineFiles = files.filter((file) => file < baselineCutoff);
      for (const file of baselineFiles) {
        const checksum = crypto.createHash("sha256")
          .update(fs.readFileSync(path.join(migrationsDirectory, file)))
          .digest("hex");
        await connection.execute(
          "INSERT INTO schema_migrations (migration_name, checksum) VALUES (?, ?)",
          [file, checksum]
        );
        appliedMigrations.set(file, checksum);
      }
      if (baselineFiles.length > 0) {
        log(`Recognized the existing database schema; recorded ${baselineFiles.length} earlier migrations as baseline.`);
      }
    }

    const migrations = fs.readdirSync(migrationsDirectory)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const migrationName of migrations) {
      if (obsoleteMigrations.has(migrationName)) {
        log(`Skipping obsolete migration: ${migrationName}`);
        continue;
      }

      const migrationPath = path.join(migrationsDirectory, migrationName);
      const contents = fs.readFileSync(migrationPath);
      const checksum = crypto.createHash("sha256").update(contents).digest("hex");
      if (appliedMigrations.has(migrationName)) {
        if (appliedMigrations.get(migrationName) !== checksum) {
          throw new Error(
            `Applied migration ${migrationName} was modified. Add a new migration instead of editing an applied migration.`
          );
        }
        continue;
      }

      const statements = splitStatements(contents.toString("utf8"));
      let deferred = false;
      for (const statement of statements) {
        const statementState = await isStatementAlreadyApplied(connection, statement);
        if (statementState === true) continue;
        const statementToRun = typeof statementState === "string" ? statementState : statement;

        if (isDestructive(statementToRun) && !allowDestructive) {
          if (migrationName === "20261104_remove_google_forms_sync_metadata.sql") {
            log(`Deferred destructive migration ${migrationName}; rerun "npm run db:migrate -- --allow-destructive" to remove legacy sync metadata.`);
            deferred = true;
            break;
          }
          throw new Error(
            `Migration ${migrationName} contains a destructive operation. Review it, then rerun with --allow-destructive.`
          );
        }

        await connection.query(statementToRun);
      }

      if (deferred) continue;
      await connection.execute(
        "INSERT INTO schema_migrations (migration_name, checksum) VALUES (?, ?)",
        [migrationName, checksum]
      );
      appliedMigrations.set(migrationName, checksum);
      log(`Applied migration: ${migrationName}`);
    }
  } finally {
    await connection.end();
  }
};

if (require.main === module) {
  runMigrations({ allowDestructive: process.argv.includes("--allow-destructive") })
    .catch((error) => {
      console.error(`Database migration failed: ${error.message}`);
      process.exitCode = 1;
    });
}

module.exports = {
  getConnectionOptions,
  getSchemaBaseline,
  isDestructive,
  isStatementAlreadyApplied,
  runMigrations,
  splitAlterClauses,
  splitStatements
};
