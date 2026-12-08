const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mysql = require("mysql2/promise");

test("applications and dashboard requests log performance without starting archive jobs", async (t) => {
  const secret = "archive-api-test-secret";
  const previousInstrumentationSetting = process.env.PERFORMANCE_INSTRUMENTATION;
  process.env.NODE_ENV = "loadtest";
  process.env.DB_NAME = "amity_greens_loadtest_unit";
  process.env.DB_HOST = "127.0.0.1";
  process.env.JWT_SECRET = secret;
  process.env.PORT = "0";
  process.env.ALLOW_LOCAL_LOAD_TEST_RATE_LIMIT = "true";
  process.env.LOCAL_LOAD_TEST_API_LIMIT = "200000";
  process.env.LOCAL_LOAD_TEST_AUTH_LIMIT = "25";
  process.env.PERFORMANCE_INSTRUMENTATION = "true";

  let archiveCalls = 0;
  let archiveSql = "";
  let targetArchiveUpdates = 0;
  let expiredStatusQuery = "";
  let applicationTotal = 100000;
  const getReportMonth = (offset) => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1))
      .toISOString()
      .slice(0, 7);
  };
  const firstReportMonth = getReportMonth(11);
  const currentReportMonth = getReportMonth(0);
  const futureReportMonth = getReportMonth(-1);
  const monthlyReportRows = [
    { month: firstReportMonth, submitted: 3, approved: 1, rejected: 1, pending: 1 },
    { month: currentReportMonth, submitted: 5, approved: 2, rejected: 1, pending: 2 },
    { month: futureReportMonth, submitted: 9, approved: 9, rejected: 0, pending: 0 }
  ];
  const applicationRow = {
    id: 1,
    sponsor_id: 1,
    category: "Financial",
    details: "Test application details",
    proposed_amount: "1000.00",
    budget_reference: null,
    budget_outline_mime_type: null,
    has_budget_outline: 0,
    status: "approved",
    submitted_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-01T10:00:00.000Z",
    accepted_at: "2026-12-02T10:00:00.000Z",
    archived_at: null,
    archive_reason: null,
    sponsor_email: "north@example.test",
    company_name: "North Star Foods",
    representative_name: "North Sponsor"
  };
  const queryLog = [];
  const performanceLogs = [];
  const originalConsoleLog = console.log;
  console.log = (...args) => {
    if (typeof args[0] === "string" && args[0].startsWith('{"type":"backend_performance"')) {
      performanceLogs.push(JSON.parse(args[0]));
      return;
    }
    originalConsoleLog(...args);
  };
  let nextQueryError = null;
  let countQueryDelayMs = 0;
  let mockPool;
  let finishStartupArchive;
  const startupArchiveFinished = new Promise((resolve) => {
    finishStartupArchive = resolve;
  });
  const originalCreatePool = mysql.createPool;
  const originalListen = express.application.listen;
  let server;

  mysql.createPool = () => {
    mockPool = {
      execute: async (sql, parameters = []) => {
        queryLog.push({ sql, parameters });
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
          return [[...monthlyReportRows], []];
        }
        if (sql.includes("ORDER BY submitted_at DESC, id DESC")
          && sql.includes("LIMIT 10")) {
          return [[], []];
        }
        if (sql.startsWith("SELECT COUNT(*) AS total")) {
          if (countQueryDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, countQueryDelayMs));
          }
          if (nextQueryError) {
            const error = nextQueryError;
            nextQueryError = null;
            throw error;
          }
          return [[{ total: applicationTotal }], []];
        }
        if (sql.includes("SELECT a.id, a.sponsor_id")) {
          if (applicationTotal === 0 || Number(parameters[parameters.length - 1]) >= applicationTotal) {
            return [[], []];
          }
          const row = { ...applicationRow };
          if (sql.includes("a.archived_at IS NOT NULL")) {
            row.archived_at = "2026-12-02T10:00:00.000Z";
            row.archive_reason = "resolved_timeout";
          }
          if (sql.includes("a.sponsor_id = ?")) {
            row.sponsor_id = parameters[0];
          }
          return [[row], []];
        }
        throw new Error(`Unexpected test query: ${sql.slice(0, 100)}`);
      },
      getConnection: async () => ({
        beginTransaction: async () => {},
        execute: async (sql, parameters = []) => {
          if (sql.includes("AS archive_due")) {
            expiredStatusQuery = sql;
            return [[{
              status: "pending",
              sponsor_id: 1,
              archived_at: null,
              archive_due: 1
            }], []];
          }
          if (sql.startsWith("UPDATE sponsorship_applications AS applications")) {
            return mockPool.execute(sql, parameters);
          }
          if (sql.includes("SET archived_at = CURRENT_TIMESTAMP")) {
            targetArchiveUpdates += 1;
            return [{ affectedRows: 1 }, []];
          }
          return mockPool.execute(sql, parameters);
        },
        commit: async () => {},
        rollback: async () => {},
        release: () => {}
      })
    };
    return mockPool;
  };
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
    console.log = originalConsoleLog;
    if (previousInstrumentationSetting === undefined) {
      delete process.env.PERFORMANCE_INSTRUMENTATION;
    } else {
      process.env.PERFORMANCE_INSTRUMENTATION = previousInstrumentationSetting;
    }
  });

  require("../src/server");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  await startupArchiveFinished;
  await new Promise((resolve) => setImmediate(resolve));
  const archiveStartEvent = performanceLogs.find(({ event }) => event === "archive.start");
  const archiveCompleteEvent = performanceLogs.find(({ event }) => event === "archive.complete");
  assert.ok(archiveStartEvent?.jobId);
  assert.equal(archiveCompleteEvent?.jobId, archiveStartEvent.jobId);
  assert.equal(archiveCompleteEvent?.outcome, "success");
  assert.ok(Number.isFinite(archiveCompleteEvent.durationMs));
  assert.ok(performanceLogs.some((entry) =>
    entry.event === "db.connection_acquire.complete"
      && entry.jobId === archiveStartEvent.jobId
      && entry.queryName === "archive.expired_applications"));
  assert.ok(performanceLogs.some((entry) =>
    entry.event === "db.query.complete"
      && entry.jobId === archiveStartEvent.jobId
      && entry.queryName === "archive.expired_applications"));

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
  const authenticationLimitResponses = [];
  for (let attempt = 0; attempt < 26; attempt += 1) {
    authenticationLimitResponses.push(await request("/api/auth/load-test-rate-limit-probe"));
  }
  assert.ok(authenticationLimitResponses.slice(0, 25).every((response) => response.status === 404));
  assert.equal(authenticationLimitResponses[25].status, 429);
  await Promise.all(authenticationLimitResponses.map((response) => response.arrayBuffer()));
  const getApplications = async (path, authorization = `Bearer ${token}`) => {
    queryLog.length = 0;
    const response = await request(path, { headers: { Authorization: authorization } });
    const body = await response.json();
    return { response, body, queries: queryLog.slice() };
  };
  const getListQueries = (queries) => queries.filter(({ sql }) =>
    sql.startsWith("SELECT COUNT(*) AS total") || sql.startsWith("SELECT a.id, a.sponsor_id"));

  const applicationsLogOffset = performanceLogs.length;
  const applicationsResult = await getApplications("/api/applications?archive=all&page=1&pageSize=1");
  await new Promise((resolve) => setImmediate(resolve));
  const applicationsEvents = performanceLogs.slice(applicationsLogOffset);
  const applicationsRequestId = applicationsEvents.find((entry) =>
    entry.event === "request.start" && entry.endpoint === "applications")?.requestId;
  assert.ok(applicationsRequestId);
  assert.ok(applicationsEvents.some((entry) =>
    entry.event === "request.complete"
      && entry.requestId === applicationsRequestId
      && Number.isFinite(entry.durationMs)));
  for (const queryName of ["applications.count", "applications.page"]) {
    const acquisitionEvent = applicationsEvents.find((entry) =>
      entry.event === "db.connection_acquire.complete"
        && entry.requestId === applicationsRequestId
        && entry.queryName === queryName);
    const queryEvent = applicationsEvents.find((entry) =>
      entry.event === "db.query.complete"
        && entry.requestId === applicationsRequestId
        && entry.queryName === queryName);
    assert.ok(acquisitionEvent);
    assert.ok(queryEvent);
    assert.ok(Number.isFinite(acquisitionEvent.durationMs));
    assert.ok(Number.isFinite(queryEvent.durationMs));
  }
  const serializedApplicationEvents = JSON.stringify(applicationsEvents);
  assert.equal(serializedApplicationEvents.includes(token), false);
  assert.doesNotMatch(
    serializedApplicationEvents,
    /Test application details|north@example\.test|North Star Foods|archive-api-test-secret|Bearer |"sql"|"parameters"/
  );
  assert.equal(applicationsResult.response.status, 200);
  const applicationsBody = applicationsResult.body;
  assert.equal(applicationsBody.applications.length, 1);
  assert.deepEqual(applicationsBody.pagination, {
    page: 1,
    pageSize: 1,
    totalItems: 100000,
    totalPages: 100000
  });
  assert.deepEqual(Object.keys(applicationsBody.applications[0]).sort(), Object.keys(applicationRow).sort());
  assert.equal(applicationsBody.applications[0].accepted_at, applicationRow.accepted_at);
  const [allCountQuery, allPageQuery] = getListQueries(applicationsResult.queries);
  assert.doesNotMatch(allCountQuery.sql, /JOIN\s+(users|sponsor_profiles)/i);
  assert.doesNotMatch(allPageQuery.sql, /JOIN\s+(users|sponsor_profiles)/i);
  assert.match(allPageQuery.sql, /a\.contact_email AS sponsor_email/);
  assert.match(allPageQuery.sql, /a\.company_name AS company_name/);
  assert.match(allPageQuery.sql, /a\.representative_name AS representative_name/);
  assert.doesNotMatch(allPageQuery.sql, /COALESCE/);
  assert.match(allPageQuery.sql, /SELECT MAX\(h\.changed_at\)/);
  assert.match(allPageQuery.sql, /ORDER BY a\.submitted_at DESC LIMIT \? OFFSET \?/);
  assert.deepEqual(allCountQuery.parameters, []);
  assert.deepEqual(allPageQuery.parameters, [1, 0]);

  const dashboardLogOffset = performanceLogs.length;
  queryLog.length = 0;
  const dashboardResponse = await request("/api/dashboard/report");
  assert.equal(dashboardResponse.status, 200);
  const dashboardBody = await dashboardResponse.json();
  await new Promise((resolve) => setImmediate(resolve));
  const dashboardEvents = performanceLogs.slice(dashboardLogOffset);
  const dashboardRequestId = dashboardEvents.find((entry) =>
    entry.event === "request.start" && entry.endpoint === "dashboard_report")?.requestId;
  assert.ok(dashboardRequestId);
  assert.ok(dashboardEvents.some((entry) =>
    entry.event === "request.complete"
      && entry.requestId === dashboardRequestId
      && entry.statusCode === 200));
  for (const queryName of [
    "dashboard.current_month",
    "dashboard.monthly_totals",
    "dashboard.recent_history"
  ]) {
    assert.ok(dashboardEvents.some((entry) =>
      entry.event === "db.connection_acquire.complete"
        && entry.requestId === dashboardRequestId
        && entry.queryName === queryName));
    assert.ok(dashboardEvents.some((entry) =>
      entry.event === "db.query.complete"
        && entry.requestId === dashboardRequestId
        && entry.queryName === queryName));
  }
  assert.equal(JSON.stringify(dashboardEvents).includes(token), false);
  assert.equal(dashboardBody.months.length, 12);
  assert.deepEqual(dashboardBody.months[0], {
    month: firstReportMonth,
    submitted: 3,
    approved: 1,
    rejected: 1,
    pending: 1,
    approvalRate: 0.5
  });
  assert.deepEqual(dashboardBody.months[6], {
    month: getReportMonth(5),
    submitted: 0,
    approved: 0,
    rejected: 0,
    pending: 0,
    approvalRate: null
  });
  assert.deepEqual(dashboardBody.months[11], {
    month: currentReportMonth,
    submitted: 5,
    approved: 2,
    rejected: 1,
    pending: 2,
    approvalRate: 2 / 3
  });
  assert.equal(dashboardBody.months.some(({ month }) => month === futureReportMonth), false);
  assert.deepEqual(dashboardBody.history, []);
  const monthlyQuery = queryLog.find(({ sql }) => sql.includes("GROUP BY DATE_FORMAT(submitted_at"));
  assert.ok(monthlyQuery);
  assert.match(monthlyQuery.sql, /WHERE submitted_at >= DATE_FORMAT\(DATE_SUB\(CURRENT_DATE, INTERVAL 11 MONTH\), '%Y-%m-01'\)/);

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

  applicationTotal = 0;
  for (const archive of ["active", "archived", "all"]) {
    const result = await getApplications(`/api/applications?archive=${archive}&page=1&pageSize=10`);
    assert.equal(result.response.status, 200);
    assert.deepEqual(result.body.pagination, {
      page: 1,
      pageSize: 10,
      totalItems: 0,
      totalPages: 1
    });
    const [countQuery, pageQuery] = getListQueries(result.queries);
    if (archive === "active") {
      assert.match(countQuery.sql, /a\.archived_at IS NULL/);
      assert.match(pageQuery.sql, /a\.archived_at IS NULL/);
    } else if (archive === "archived") {
      assert.match(countQuery.sql, /a\.archived_at IS NOT NULL/);
      assert.match(pageQuery.sql, /a\.archived_at IS NOT NULL/);
    } else {
      assert.doesNotMatch(countQuery.sql, /a\.archived_at IS/);
      assert.doesNotMatch(pageQuery.sql, /a\.archived_at IS/);
    }
  }

  applicationTotal = 4;
  const filteredResult = await getApplications(
    "/api/applications?archive=archived&status=approved&category=Financial&search=North&submittedOn=2026-12-01&page=1&pageSize=10"
  );
  assert.equal(filteredResult.response.status, 200);
  const [filteredCountQuery, filteredPageQuery] = getListQueries(filteredResult.queries);
  for (const condition of [
    "a.archived_at IS NOT NULL",
    "a.status = ?",
    "a.category = ?",
    "a.company_name LIKE ?",
    "a.representative_name LIKE ?",
    "a.contact_email LIKE ?",
    "a.submitted_at >= ? AND a.submitted_at < DATE_ADD(?, INTERVAL 1 DAY)"
  ]) {
    assert.ok(filteredCountQuery.sql.includes(condition), `count query missing ${condition}`);
    assert.ok(filteredPageQuery.sql.includes(condition), `page query missing ${condition}`);
  }
  assert.doesNotMatch(filteredCountQuery.sql, /COALESCE|JOIN\s+(users|sponsor_profiles)/i);
  assert.deepEqual(filteredCountQuery.parameters, [
    "approved",
    "Financial",
    "%North%",
    "%North%",
    "%North%",
    "2026-12-01",
    "2026-12-01"
  ]);
  assert.deepEqual(
    filteredCountQuery.sql.slice(filteredCountQuery.sql.lastIndexOf(" WHERE ")),
    filteredPageQuery.sql.slice(
      filteredPageQuery.sql.lastIndexOf(" WHERE "),
      filteredPageQuery.sql.indexOf(" ORDER BY ")
    )
  );

  applicationTotal = 15;
  const sponsorToken = `Bearer ${jwt.sign({ sub: 22, role: "sponsor" }, secret)}`;
  const sponsorResult = await getApplications(
    "/api/applications?archive=all&page=1&pageSize=10",
    sponsorToken
  );
  assert.equal(sponsorResult.response.status, 200);
  assert.equal(sponsorResult.body.pagination.totalItems, 15);
  const [sponsorCountQuery, sponsorPageQuery] = getListQueries(sponsorResult.queries);
  assert.match(sponsorCountQuery.sql, /WHERE a\.sponsor_id = \?/);
  assert.match(sponsorPageQuery.sql, /WHERE a\.sponsor_id = \?/);
  assert.deepEqual(sponsorCountQuery.parameters, [22]);
  assert.deepEqual(sponsorPageQuery.parameters, [22, 10, 0]);

  applicationTotal = 250;
  for (const [pageSize, totalPages] of [[1, 250], [10, 25], [100, 3]]) {
    const result = await getApplications(
      `/api/applications?archive=all&page=1&pageSize=${pageSize}`
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.body.pagination.totalPages, totalPages);
    const [, pageQuery] = getListQueries(result.queries);
    assert.deepEqual(pageQuery.parameters, [pageSize, 0]);
  }

  for (const [requestedPage, expectedPage] of [[3, 3], [999, 3]]) {
    const result = await getApplications(
      `/api/applications?archive=all&page=${requestedPage}&pageSize=100`
    );
    assert.equal(result.response.status, 200);
    assert.deepEqual(result.body.pagination, {
      page: expectedPage,
      pageSize: 100,
      totalItems: 250,
      totalPages: 3
    });
    const [, pageQuery] = getListQueries(result.queries);
    assert.deepEqual(pageQuery.parameters, [100, 200]);
  }

  queryLog.length = 0;
  const unauthenticatedResponse = await request("/api/applications", {
    headers: { Authorization: "" }
  });
  assert.equal(unauthenticatedResponse.status, 401);
  await unauthenticatedResponse.arrayBuffer();
  assert.equal(getListQueries(queryLog).length, 0);

  const sensitiveFailureMessage = "sensitive-query-value-must-not-be-logged";
  nextQueryError = Object.assign(new Error(sensitiveFailureMessage), { code: "ER_PARSE_ERROR" });
  const failedRequestLogOffset = performanceLogs.length;
  const failedRequest = await request("/api/applications?archive=all&page=1&pageSize=1");
  assert.equal(failedRequest.status, 500);
  await failedRequest.arrayBuffer();
  await new Promise((resolve) => setImmediate(resolve));
  const failedRequestEvents = performanceLogs.slice(failedRequestLogOffset);
  assert.ok(failedRequestEvents.some((entry) =>
    entry.event === "db.query.complete"
      && entry.queryName === "applications.count"
      && entry.outcome === "error"
      && entry.errorCode === "ER_PARSE_ERROR"));
  assert.ok(failedRequestEvents.some((entry) =>
    entry.event === "request.error" && entry.endpoint === "applications"));
  assert.doesNotMatch(JSON.stringify(failedRequestEvents), new RegExp(sensitiveFailureMessage));

  const abortController = new AbortController();
  const abortedRequestLogOffset = performanceLogs.length;
  countQueryDelayMs = 300;
  const abortedRequest = request("/api/applications?archive=all&page=1&pageSize=1", {
    signal: abortController.signal
  });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (performanceLogs.slice(abortedRequestLogOffset).some((entry) =>
      entry.event === "request.start" && entry.endpoint === "applications")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(performanceLogs.slice(abortedRequestLogOffset).some((entry) =>
    entry.event === "request.start" && entry.endpoint === "applications"));
  abortController.abort();
  await assert.rejects(abortedRequest, { name: "AbortError" });
  await new Promise((resolve) => setTimeout(resolve, countQueryDelayMs + 50));
  const abortedRequestEvents = performanceLogs.slice(abortedRequestLogOffset);
  assert.ok(abortedRequestEvents.some((entry) =>
    entry.event === "request.client_closed"
      && entry.outcome === "client_disconnected_before_response"));
});
