const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getSchemaBaseline,
  isDestructive,
  isStatementAlreadyApplied,
  splitAlterClauses,
  splitStatements
} = require("../database/migrate");

test("splits migration statements without splitting semicolons inside strings", () => {
  assert.deepEqual(splitStatements("UPDATE t SET value = 'a;b';\nALTER TABLE t ADD COLUMN c INT;"), [
    "UPDATE t SET value = 'a;b'",
    "ALTER TABLE t ADD COLUMN c INT"
  ]);
});

test("splits ALTER clauses while preserving commas inside types and strings", () => {
  assert.deepEqual(
    splitAlterClauses("ADD COLUMN state ENUM('a', 'b') NOT NULL, ADD KEY idx_state (state)"),
    ["ADD COLUMN state ENUM('a', 'b') NOT NULL", "ADD KEY idx_state (state)"]
  );
});

test("identifies destructive database operations", () => {
  assert.equal(isDestructive("ALTER TABLE users DROP COLUMN old_value"), true);
  assert.equal(isDestructive("UPDATE users SET active = 1"), false);
});

test("does not mistake schema constraints for columns when building a baseline", async () => {
  const required = new Set();
  const connection = {
    execute: async (sql, [_table, name]) => {
      if (sql.includes("information_schema.COLUMNS")) required.add(name);
      return [[{ present: true }]];
    }
  };

  assert.equal(await getSchemaBaseline(connection), true);
  assert.equal(required.has("CONSTRAINT"), false);
  assert.equal(required.has("PRIMARY"), false);
  assert.equal(required.has("purpose"), false);
  assert.ok(required.has("email_verified"));
});

test("returns only missing clauses when an ALTER migration was partially applied", async () => {
  const connection = {
    execute: async (_sql, [_table, column]) => [
      column === "existing_column" ? [{ present: true }] : []
    ]
  };

  assert.equal(
    await isStatementAlreadyApplied(
      connection,
      "ALTER TABLE example ADD COLUMN existing_column INT, ADD COLUMN new_column INT"
    ),
    "ALTER TABLE `example` ADD COLUMN new_column INT"
  );
});

test("keeps destructive clauses visible to the migration approval check", async () => {
  const connection = {
    execute: async (_sql, [_table, column]) => [
      column === "existing_column" ? [{ present: true }] : []
    ]
  };

  const statement = await isStatementAlreadyApplied(
    connection,
    "ALTER TABLE example DROP COLUMN existing_column, ADD COLUMN existing_column INT"
  );
  assert.equal(statement, "ALTER TABLE `example` DROP COLUMN existing_column");
  assert.equal(isDestructive(statement), true);
});
