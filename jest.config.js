module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: ".",
  testMatch: ["<rootDir>/tests/**/*.test.ts"],
  setupFilesAfterEnv: ["<rootDir>/tests/jest.setup.ts"],
  testTimeout: 15000,
  // run test files sequentially - tests share one Postgres DB and
  // reset its state between tests, so parallel test FILES would clobber
  // each other. (Concurrent REQUESTS within a single test, e.g. the
  // race-condition test, still run in parallel via Promise.all.)
  maxWorkers: 1,
};
