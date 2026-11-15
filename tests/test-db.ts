// Which database the tests may DROP and rebuild. One place, read by the Vitest config, the global
// setup, the helpers and the three upgrade tests.
//
// The test run starts by dropping its database (tests/global-setup.ts, `reset: true`), and the
// upgrade tests drop their own. A fixed name meant that two people (or two agents) testing on one
// PostgreSQL server could wipe each other's database. Now:
//
//   LAFTA_TEST_DB=lafta_test_qa npm test     → lafta_test_qa, and lafta_test_qa_upgrade_* for the upgrade tests
//   npm test                                  → lafta_test, as before (lafta_test_upgrade_* for the upgrade tests)
//
// Only a name that starts with lafta_test is accepted; anything else (lafta, a demo, an acceptance
// or review database such as the founder's) is refused before any connection is made.
const TEST_DB = /^lafta_test(_[a-z0-9]+)?$/;

export function testDbName(env: Record<string, string | undefined> = process.env): string {
  const name = env.LAFTA_TEST_DB?.trim() || "lafta_test";
  if (!TEST_DB.test(name)) {
    throw new Error(`refusing to run the tests on "${name}": LAFTA_TEST_DB must be lafta_test or lafta_test_<letters/digits>, because the test run drops and rebuilds it`);
  }
  return name;
}

/** A database an upgrade test may drop and rebuild: derived from the test database, so it is isolated with it. */
export function upgradeDbName(suffix: string, env: Record<string, string | undefined> = process.env): string {
  if (!/^[a-z0-9]+$/.test(suffix)) throw new Error(`bad upgrade database suffix "${suffix}"`);
  return `${testDbName(env)}_upgrade_${suffix}`;
}
