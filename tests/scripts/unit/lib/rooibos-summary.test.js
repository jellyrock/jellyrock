import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  createSummaryCollector,
  unaccountedTests,
  caseLimitExceeded,
  stampManifestTitle,
  createRunGate,
  createSuiteTimer,
  isCaseEnd,
  hookProblem,
  suiteNameLimit,
  suiteNames,
  suiteNamesTooLong,
} from '../../../../scripts/lib/rooibos-summary.cjs';

// The shape Rooibos's console reporter prints (leading spaces included; the runner
// has already stripped the Roku console's trailing \r).
const summaryLines = ({ total, passed, crashed = 0, failed = 0, ignored = 0 }) => [
  ` Total: ${total}`,
  `   Passed: ${passed}`,
  `   Crashed: ${crashed}`,
  `   Failed: ${failed}`,
  `   Ignored: ${ignored}`,
  '   Time: 874ms',
];

const collect = (lines) => {
  const collector = createSummaryCollector();
  for (const line of lines) collector.addLine(line);
  return collector.summary();
};

describe('createSummaryCollector', () => {
  it('reads the summary block', () => {
    expect(collect(summaryLines({ total: 26, passed: 24, ignored: 2 }))).toEqual({
      total: 26,
      passed: 24,
      crashed: 0,
      failed: 0,
      ignored: 2,
    });
  });

  it('returns null when the run never printed a complete summary', () => {
    expect(collect([' Total: 26', '   Passed: 24'])).toBeNull();
    expect(collect([])).toBeNull();
  });

  it('keeps the last value, so test output mid-run cannot shadow the summary', () => {
    const lines = ['Total: 5', ...summaryLines({ total: 26, passed: 26 })];
    expect(collect(lines).total).toBe(26);
  });

  it('ignores lines that merely mention a field', () => {
    const lines = [
      '  |--Failed: retries once : ..PASS (0ms)',
      ...summaryLines({ total: 3, passed: 3 }),
    ];
    expect(collect(lines).failed).toBe(0);
  });
});

describe('unaccountedTests', () => {
  it('is 0 when every counted test is reported', () => {
    expect(unaccountedTests({ total: 26, passed: 24, crashed: 0, failed: 0, ignored: 2 })).toBe(0);
  });

  it("counts tests Rooibos left out of every line (individually @ignore'd)", () => {
    // CI device run 35406738967: two individually ignored tests, reported as Ignored: 0.
    expect(unaccountedTests({ total: 3890, passed: 3888, crashed: 0, failed: 0, ignored: 0 })).toBe(
      2,
    );
  });

  it('is negative when Ignored over-counts an ignored suite, which hides nothing', () => {
    expect(unaccountedTests({ total: 10, passed: 7, crashed: 0, failed: 0, ignored: 4 })).toBe(-1);
  });
});

describe('caseLimitExceeded', () => {
  it('returns the limit when a part passes it', () => {
    expect(caseLimitExceeded('test:unit:utils', 5001)).toBe(5000);
  });

  it('returns null at the limit', () => {
    expect(caseLimitExceeded('test:unit:utils', 5000)).toBeNull();
  });

  it('returns null for a script with no limit', () => {
    expect(caseLimitExceeded('test:all', 999999)).toBeNull();
  });
});

const manifest = [
  '## Channel Details',
  '',
  'title=JellyRock',
  'major_version=3',
  '',
  '### title=Commented out',
  '',
].join('\n');

describe('stampManifestTitle', () => {
  it('suffixes only the title line', () => {
    const stamped = stampManifestTitle(manifest, 'ab12cd34');
    expect(stamped).toBe(manifest.replace('title=JellyRock\n', 'title=JellyRock run-ab12cd34\n'));
  });

  it('ignores a commented title line', () => {
    const text = '### title=Nope\ntitle=App\n';
    expect(stampManifestTitle(text, 'x1')).toBe('### title=Nope\ntitle=App run-x1\n');
  });

  it('throws when the manifest has no title', () => {
    expect(() => stampManifestTitle('### title=Nope\nmajor_version=3\n', 'x1')).toThrow(/title/);
  });
});

describe('createRunGate', () => {
  const stale = [
    "------ Running dev 'JellyRock run-00000000' main ------",
    '[Rooibos Result]: PASS',
    ' Total: 5',
    '[Rooibos Shutdown]',
  ];

  it('accepts nothing from a stale replay', () => {
    const gate = createRunGate('ab12cd34');
    expect(stale.map((line) => gate.accepts(line))).toEqual([false, false, false, false]);
  });

  it('rejects an older Running dev line with no run id', () => {
    const gate = createRunGate('ab12cd34');
    expect(gate.accepts("------ Running dev 'JellyRock' main ------")).toBe(false);
    expect(gate.accepts('[Rooibos Result]: PASS')).toBe(false);
  });

  it('opens on this run and accepts what follows', () => {
    const gate = createRunGate('ab12cd34');
    const lines = [
      ...stale,
      "------ Running dev 'JellyRock run-ab12cd34' main ------",
      '[Rooibos Result]: FAIL',
    ];
    expect(lines.map((line) => gate.accepts(line))).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  it('does not depend on the title prefix', () => {
    const gate = createRunGate('ab12cd34');
    expect(gate.accepts("------ Running dev 'Other Name run-ab12cd34' main ------")).toBe(true);
  });
});

describe('createSuiteTimer', () => {
  const clockAt = (times) => {
    let i = 0;
    return () => times[i++];
  };

  it('closes each suite at the next suite line and the last at the report line', () => {
    const timer = createSuiteTimer(clockAt([0, 100, 100, 350]));
    expect(timer.addLine('> SUITE: First')).toBeNull();
    expect(timer.addLine('> SUITE: Second')).toEqual({ name: 'First', ms: 100 });
    expect(timer.addLine('[START TEST REPORT]')).toEqual({ name: 'Second', ms: 250 });
  });

  it('strips the trailing > padding and a carriage return from the name', () => {
    const timer = createSuiteTimer(clockAt([0, 10]));
    timer.addLine('> SUITE: Padded >>>>  \r');
    expect(timer.addLine('[START TEST REPORT]')).toEqual({ name: 'Padded', ms: 10 });
  });

  it('returns null after the report line and for a non-suite line', () => {
    const timer = createSuiteTimer(clockAt([0, 10, 20, 30]));
    expect(timer.addLine('some output')).toBeNull();
    timer.addLine('> SUITE: A');
    timer.addLine('[START TEST REPORT]');
    expect(timer.addLine('> SUITE: Late')).toBeNull();
    expect(timer.addLine('more')).toBeNull();
  });

  it('names the suite running now', () => {
    const timer = createSuiteTimer(clockAt([0, 10]));
    expect(timer.current()).toBeNull();
    timer.addLine(
      '> SUITE: SyncPlayManager - frames, published state, group plays and the halt>>>>',
    );
    expect(timer.current()).toBe(
      'SyncPlayManager - frames, published state, group plays and the halt',
    );
    timer.addLine('[START TEST REPORT]');
    expect(timer.current()).toBeNull();
  });
});

describe('isCaseEnd', () => {
  it('counts the line that ends a case', () => {
    expect(
      isCaseEnd('<<<< END It: castToGroup: with no server nothing is taken, and the queue is...<<'),
    ).toBe(true);
  });

  it('ignores the line that starts a case', () => {
    expect(
      isCaseEnd('>>>>>> It: castToGroup: with no server nothing is taken, and the queue is l...>>'),
    ).toBe(false);
  });
});

const ROOT = resolve(import.meta.dirname, '../../../..');

describe('suite names', () => {
  const reporter = '? rooibos.common.fillText("> SUITE: " + event.suite.name, ">", 80)';
  const cutRule = 'if len(text) >= numChars then';

  it('reads the limit from the reporter width and the cut rule', () => {
    expect(suiteNameLimit(reporter, cutRule)).toBe(70);
  });

  it('returns null when the reporter or the cut rule changed', () => {
    expect(suiteNameLimit('? print "x"', cutRule)).toBeNull();
    expect(suiteNameLimit(reporter, 'if len(text) > numChars then')).toBeNull();
  });

  it('lists only the names past the limit', () => {
    const source = `@suite("${'a'.repeat(70)}")\n@suite("${'b'.repeat(71)}")\n@suite("short")`;
    expect(suiteNamesTooLong(source, 70)).toEqual(['b'.repeat(71)]);
  });

  it('reads every @suite in a file', () => {
    expect(suiteNames('@suite("First")\n@suite("Second")')).toEqual(['First', 'Second']);
  });

  it('keeps every suite name short enough for Rooibos to print whole', () => {
    const base = `${ROOT}/node_modules/rooibos-roku/dist/lib/framework/source/rooibos`;
    const limit = suiteNameLimit(
      readFileSync(`${base}/ConsoleTestReporter.bs`, 'utf8'),
      readFileSync(`${base}/CommonUtils.bs`, 'utf8'),
    );
    expect(
      limit,
      'Rooibos changed how it prints a suite line, so createSuiteTimer and this limit need a re-check',
    ).not.toBeNull();
    const specs = readdirSync(resolve(ROOT, 'tests'), { recursive: true }).filter((file) =>
      String(file).endsWith('.spec.bs'),
    );
    let total = 0;
    const tooLong = [];
    for (const file of specs) {
      const source = readFileSync(resolve(ROOT, 'tests', file), 'utf8');
      total += suiteNames(source).length;
      for (const name of suiteNamesTooLong(source, limit)) tooLong.push(`${file}: ${name}`);
    }
    expect(total).toBeGreaterThan(0);
    expect(tooLong).toEqual([]);
  });
});

describe('hookProblem', () => {
  it('reports a setup() that threw', () => {
    expect(hookProblem('[Rooibos Error]: ERROR running test setup function')).toMatch(
      /setup\(\) threw/,
    );
  });

  it('returns a registry guard line as it is', () => {
    const line = '[Test registry guard] suite "x" changed the real registry: JellyRock/server';
    expect(hookProblem(line)).toBe(line);
  });

  it('ignores an ordinary line', () => {
    expect(hookProblem('   Passed: 25')).toBeNull();
  });

  it('ignores a test name that only mentions setup', () => {
    expect(hookProblem('  |--it runs setup once')).toBeNull();
  });
});
