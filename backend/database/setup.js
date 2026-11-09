require("dotenv").config({ path: require("node:path").resolve(__dirname, "../.env") });

const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const { getConnectionOptions, runMigrations, splitStatements } = require("./migrate");

const quoteIdentifier = (identifier) => `\`${identifier.replace(/`/g, "``")}\``;

const setupDatabase = async () => {
  const options = getConnectionOptions();
  if (!/^[a-zA-Z0-9_$]+$/.test(options.database)) {
    throw new Error("DB_NAME may contain only letters, numbers, underscores, and dollar signs.");
  }

  const serverConnection = await mysql.createConnection({
    host: options.host,
    port: options.port,
    user: options.user,
    password: options.password
  });

  try {
    await serverConnection.query(
      `CREATE DATABASE IF NOT EXISTS ${quoteIdentifier(options.database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await serverConnection.end();
  }

  const connection = await mysql.createConnection(options);
  try {
    const [tables] = await connection.query(
      `SELECT TABLE_NAME
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`
    );

    if (tables.length === 0) {
      let schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
      schema = schema.replace(
        /^\s*CREATE\s+DATABASE\s+IF\s+NOT\s+EXISTS\s+`?amity_greens`?[\s\S]*?;\s*USE\s+`?amity_greens`?\s*;\s*/i,
        ""
      );
      for (const statement of splitStatements(schema)) {
        await connection.query(statement);
      }
      console.log("Created the database tables from database/schema.sql.");
    } else {
      console.log("Existing database found; preserving its tables and data.");
    }
  } finally {
    await connection.end();
  }

  await runMigrations();
  console.log("Database setup is complete.");
};

setupDatabase().catch((error) => {
  console.error(`Database setup failed: ${error.message}`);
  process.exitCode = 1;
});
