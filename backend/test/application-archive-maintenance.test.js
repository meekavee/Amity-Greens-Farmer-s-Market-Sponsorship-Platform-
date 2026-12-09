const assert = require("node:assert/strict");
const test = require("node:test");
const createSingleFlightTask = require("../src/application-archive-maintenance");

test("shares one archive job across concurrent callers", async () => {
  let calls = 0;
  let finishJob;
  const run = createSingleFlightTask(() => {
    calls += 1;
    return new Promise((resolve) => {
      finishJob = resolve;
    });
  });

  const first = run();
  const second = run();
  await Promise.resolve();

  assert.strictEqual(first, second);
  assert.equal(calls, 1);

  finishJob();
  await Promise.all([first, second]);
});

test("allows a later archive job after a failure", async () => {
  let calls = 0;
  const run = createSingleFlightTask(async () => {
    calls += 1;
    if (calls === 1) {
      throw new Error("archive failed");
    }
  });

  await assert.rejects(run(), /archive failed/);
  await run();
  assert.equal(calls, 2);
});
