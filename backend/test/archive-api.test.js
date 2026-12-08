const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mysql = require("mysql2/promise");

test("applications and dashboard requests do not start archive jobs", async (t) => {
  const secret = "archive-api-test-secret";
  process.env.NODE_ENV = "loadtest";
  process.env.DB_NAME = "amity_greens_loadtest_unit";
  process.env.DB_HOST = "127.0.0.1";
  process.env.JWT_SECRET = secret;
  process.env.PORT = "0";
  process.env.ALLOW_LOCAL_LOAD_TEST_RATE_LIMIT = "false";

  let archiveCalls = 0;
  let archiveSql = "";
  let targetArchiveUpdates = 0;
  let expiredStatusQuery = "";
  let finishStartupArchive;
  const startupArchiveFinished = new Promise((resolve) => {
    finishStartupArchive = resolve;
  });
  const originalCreatePool = mysql.createPool;
  const originalListen = express.application.listen;
  let server;

  mysql.createPool = () => ({
    execute: async (sql) => {
      if (sql.includes("UPDATE sponsorship_applications AS applications")) {
        archiveCalls += 1;
        archiveSql = sql;
        finishStartupArchive();
        return [{ affectedRows: 0 }, []];
      }
      if (sql.includes("DELETE FROM email_verification_tokens")
        || sql.includes("DELETE FROM users")) {
        return [{ affectedRows: 0 }, []];
      }
      if (sql.includes("SELECT DATE_FORMAT(CURRENT_DATE")) {
        return [[{ month: new Date().toISOString().slice(0, 7) }], []];
      }
      if (sql.includes("GROUP BY DATE_FORMAT(submitted_at")) {
        return [[], []];
      }
      if (sql.includes("ORDER BY submitted_at DESC, id DESC")
        && sql.includes("LIMIT 10")) {
        return [[], []];
      }
      if (sql.includes("SELECT COUNT(*) AS total")) {
        return [[{ total: 1 }], []];
      }
      if (sql.includes("SELECT a.id, a.sponsor_id")) {
        return [[{
          id: 1,
          sponsor_id: 1,
          status: "pending",
          archived_at: null,
          archive_reason: null
        }], []];
      }
      throw new Error(`Unexpected test query: ${sql.slice(0, 100)}`);
    },
    getConnection: async () => ({
      beginTransaction: async () => {},
      execute: async (sql) => {
        if (sql.includes("AS archive_due")) {
          expiredStatusQuery = sql;
          return [[{
            status: "pending",
            sponsor_id: 1,
            archived_at: null,
            archive_due: 1
          }], []];
        }
        if (sql.includes("SET archived_at = CURRENT_TIMESTAMP")) {
          targetArchiveUpdates += 1;
          return [{ affectedRows: 1 }, []];
        }
        throw new Error(`Unexpected connection query: ${sql.slice(0, 100)}`);
      },
      commit: async () => {},
      rollback: async () => {},
      release: () => {}
    })
  });
  express.application.listen = function (...args) {
    server = originalListen.apply(this, args);
    return server;
  };

  t.after(async () => {
    if (server) {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closed;
    }
    mysql.createPool = originalCreatePool;
    express.application.listen = originalListen;
  });

  require("../src/server");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  await startupArchiveFinished;

  const token = jwt.sign({ sub: 1, role: "organizer" }, secret);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = async (path, options = {}) => fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Connection: "close",
      ...options.headers
    }
  });

  const applicationsResponse = await request("/api/applications?archive=all&page=1&pageSize=1");
  assert.equal(applicationsResponse.status, 200);
  const applicationsBody = await applicationsResponse.json();
  assert.equal(applicationsBody.applications.length, 1);
  assert.deepEqual(applicationsBody.pagination, {
    page: 1,
    pageSize: 1,
    totalItems: 1,
    totalPages: 1
  });

  const dashboardResponse = await request("/api/dashboard/report");
  assert.equal(dashboardResponse.status, 200);
  const dashboardBody = await dashboardResponse.json();
  assert.equal(dashboardBody.months.length, 12);
  assert.deepEqual(dashboardBody.history, []);

  const concurrentResponses = await Promise.all([
    request("/api/applications?archive=all&page=1&pageSize=1"),
    request("/api/applications?archive=all&page=1&pageSize=1"),
    request("/api/dashboard/report"),
    request("/api/dashboard/report")
  ]);
  assert.ok(concurrentResponses.every((response) => response.status === 200));
  await Promise.all(concurrentResponses.map((response) => response.arrayBuffer()));
  assert.equal(archiveCalls, 1);
  assert.match(archiveSql, /pending_timeout/);
  assert.match(archiveSql, /resolved_timeout/);
  assert.match(archiveSql, /MAX\(history\.changed_at\)/);

  const expiredStatusResponse = await request("/api/applications/1/status", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "approved" })
  });
  assert.equal(expiredStatusResponse.status, 409);
  assert.equal(targetArchiveUpdates, 1);
  assert.equal(archiveCalls, 1);
  assert.match(expiredStatusQuery, /INTERVAL 30 DAY/);
  assert.match(expiredStatusQuery, /MAX\(history\.changed_at\)/);
});
