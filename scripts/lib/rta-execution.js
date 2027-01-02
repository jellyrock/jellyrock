import path from 'node:path';

export const RUN_RECORD_REPORTER = './tests/rta/setup/run-record-reporter.js';
export const CASE_STATES = ['passed', 'failed', 'skipped', 'pending'];
export const AFFECTED_VARIANT = 'test:rta:affected';

/**
 * The npm scripts the runner runs before it deploys, in order. CI builds in its own
 * timed workflow step before `--ci-full`, and `RTA_NO_DEPLOY=1` deploys nothing, so
 * neither builds here.
 */
export function buildStepsBeforeDeploy({ ci, noDeploy }) {
  if (ci) return [];
  if (noDeploy) return [];
  return ['check:install', 'build'];
}

/**
 * Whether the run prints its "No executed cases" skip notes: any run narrower than
 * the full suite does, a probe included.
 */
export function printsSkipNotes({ affected, probe, passthrough }) {
  return Boolean(affected || probe || passthrough.length > 0);
}

export function executionArgs(args, watch) {
  if (watch) return args;
  const reporters = [];
  for (const [index, arg] of args.entries()) {
    const match = /^--reporters?(?:=(.*))?$/.exec(arg);
    if (match) reporters.push(match[1] ?? args[index + 1]);
  }
  if (
    !reporters.length ||
    reporters.some((name) => name && path.resolve(name) === path.resolve(RUN_RECORD_REPORTER))
  )
    return args;
  return [...args, '--reporter', RUN_RECORD_REPORTER];
}

// Skip notes can contain fixture data. Only publish reasons whose full text was audited.
const PUBLIC_SKIP_NOTES = new Set([
  'server has no Live TV library',
  'server has no Live TV guide programs',
  'server has no "movies" library',
  'server has no "music" library',
  'the music library holds fewer albums than the widest RTA_COST_COUNTS × RTA_COST_ROWS + 1',
  'server has no collections library',
  'server reports Quick Connect disabled',
  'the library offers no Genres category',
  'the movie library lists no studios',
  'server has no FLAC track',
  'server has no MP3 track',
  'server has no photo album',
  'server has no photo',
  'a Jellyfin server on this network answers the search',
  "CI's runner cannot hear a search of its network",
  'the server has no splash image turned on',
  'the server has no command channel to this Roku (https without the companion plugin)',
  'this machine has no Chrome to run a jellyfin-web member in',
  'the SyncPlay menu is not offered without a push channel (the icon is disabled)',
]);

export function safeSkipNote(note) {
  if (!note) return null;
  return PUBLIC_SKIP_NOTES.has(note) ? note : 'runtime skip reason withheld';
}

function validSpec(spec) {
  return (
    typeof spec?.path === 'string' &&
    !/[\p{Cc}\p{Zl}\p{Zp}\\]/u.test(spec.path) &&
    spec.path.split('/').every((part) => part && part !== '..' && part !== '.') &&
    CASE_STATES.every(
      (state) => Number.isSafeInteger(spec.counts?.[state]) && spec.counts[state] >= 0,
    ) &&
    Array.isArray(spec.notes) &&
    spec.notes.every((note) => typeof note === 'string')
  );
}

function crash(message) {
  return { exitCode: 1, outcome: 'crashed', message };
}

function ciCoverage(records, specs, counts, requiredCases) {
  const cases = new Map(specs.map(({ path }) => [path, []]));
  for (const record of records) {
    if (record?.kind !== 'test') continue;
    if (
      !cases.has(record.file) ||
      !CASE_STATES.includes(record.state) ||
      typeof record.name !== 'string'
    ) {
      return crash('Invalid per-case execution evidence.');
    }
    cases.get(record.file).push(record);
  }
  for (const spec of specs) {
    const tests = cases.get(spec.path);
    if (
      CASE_STATES.some(
        (state) => tests.filter((test) => test.state === state).length !== spec.counts[state],
      )
    ) {
      return crash('Per-case results disagree with the terminal module counts.');
    }
  }
  let required = 0;
  let requiredPassed = 0;
  for (const [file, names] of Object.entries(requiredCases)) {
    for (const name of names) {
      required++;
      const matches = cases.get(file)?.filter((test) => test.name === name);
      if (matches?.length === 1 && matches[0].state === 'passed') requiredPassed++;
    }
  }
  const coverage = {
    specs: specs.length,
    passed: counts.passed,
    skipped: counts.skipped,
    required,
    requiredPassed,
  };
  if (!required || requiredPassed !== required) {
    return { ...crash('Expected exactly one pass for each required fixture case.'), coverage };
  }
  return { exitCode: 0, coverage };
}

// What a red CI run got through, read from the per-file and per-case records the
// run-record reporter writes as each spec file ends. Names are raw here; the CI report
// decides which of them are public.
export function summarizeFailure(records, { expectedSpecs, requiredCases, stoppedEarly = null }) {
  const cases = new Map(expectedSpecs.map((file) => [file, []]));
  const ended = new Set();
  for (const record of records) {
    if (!cases.has(record?.file ?? record?.name)) continue;
    if (record.kind === 'file') ended.add(record.name);
    else if (
      record.kind === 'test' &&
      CASE_STATES.includes(record.state) &&
      typeof record.name === 'string'
    ) {
      ended.add(record.file);
      cases.get(record.file).push(record);
    }
  }
  const count = (tests, state) => tests.filter((test) => test.state === state).length;
  const counts = (tests) =>
    Object.fromEntries(CASE_STATES.map((state) => [state, count(tests, state)]));
  const fileFailed = new Set(
    records
      .filter((record) => record?.kind === 'file' && record.state === 'failed')
      .map(({ name }) => name),
  );
  const ran = expectedSpecs.filter((file) => ended.has(file));
  const all = ran.flatMap((file) => cases.get(file));
  let required = 0;
  let requiredPassed = 0;
  const missingRequired = [];
  for (const [spec, names] of Object.entries(requiredCases)) {
    for (const name of names) {
      required++;
      const matches = cases.get(spec)?.filter((test) => test.name === name) ?? [];
      if (matches.length === 1 && matches[0].state === 'passed') requiredPassed++;
      else missingRequired.push({ spec, name });
    }
  }
  return {
    coverage: {
      specs: ran.length,
      passed: count(all, 'passed'),
      skipped: count(all, 'skipped'),
      required,
      requiredPassed,
    },
    failures: {
      stoppedEarly,
      notRun: expectedSpecs.length - ran.length,
      specs: ran
        .filter((file) => {
          const tests = cases.get(file);
          return fileFailed.has(file) || count(tests, 'failed') || count(tests, 'pending');
        })
        .map((file) => ({ path: file, ...counts(cases.get(file)) })),
      cases: all
        .filter((test) => test.state === 'failed')
        .map(({ file, name }) => ({ spec: file, name })),
      missingRequired,
    },
  };
}

// Each expected spec file's time and case counts, for the CI report. It never throws:
// a timing record must never fail a run.
export function specTimes(records, expectedSpecs) {
  const list = Array.isArray(records)
    ? records.filter((r) => r !== null && typeof r === 'object')
    : [];
  const result = [];
  for (const file of Array.isArray(expectedSpecs) ? expectedSpecs : []) {
    const files = list.filter((record) => record.kind === 'file' && record.name === file);
    if (files.length !== 1 || !Number.isFinite(files[0].ms)) continue;
    const tests = list.filter((record) => record.kind === 'test' && record.file === file);
    const count = (state) => tests.filter((test) => test.state === state).length;
    result.push({
      path: file,
      ms: files[0].ms,
      ...Object.fromEntries(CASE_STATES.map((state) => [state, count(state)])),
    });
  }
  return result.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export function assessExecution(records, { id, exitCode, interrupting, watch, selected, ci }) {
  if (exitCode !== 0 || interrupting || watch) return { exitCode };
  const results = records.filter(
    (record) => record?.kind === 'execution' && (ci || record.id === id),
  );
  if (results.length !== 1 || results[0].id !== id) {
    return crash('Expected one terminal execution result for this run.');
  }
  const [{ reason, specs }] = results;
  if (reason !== 'passed' || !Array.isArray(specs) || !specs.length || !specs.every(validSpec)) {
    return crash('Vitest did not report a completed, passing execution result.');
  }
  const paths = new Set(specs.map((spec) => spec.path));
  const expected = ci?.expectedSpecs ?? selected;
  if (
    paths.size !== specs.length ||
    (expected && (paths.size !== expected.length || expected.some((file) => !paths.has(file))))
  ) {
    return crash('The completed spec paths do not match the selected specs.');
  }
  const counts = Object.fromEntries(
    CASE_STATES.map((state) => [
      state,
      specs.reduce((total, spec) => total + spec.counts[state], 0),
    ]),
  );
  if (counts.pending || counts.failed || (!counts.passed && !counts.skipped)) {
    return crash('The case results contradict a completed, passing Vitest run.');
  }
  if (ci) return ciCoverage(records, specs, counts, ci.requiredCases);
  const unexecuted = specs
    .filter(({ counts }) => !counts.passed)
    .map(({ path, notes }) => ({
      path,
      notes: [...new Set(notes.map(safeSkipNote).filter(Boolean))],
    }));
  if (!counts.passed) {
    return {
      exitCode: 1,
      outcome: 'blocked',
      message: 'All cases skipped. No test coverage.',
      unexecuted,
    };
  }
  return { exitCode, unexecuted };
}
