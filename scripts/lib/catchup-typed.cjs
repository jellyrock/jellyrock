// scripts/lib/catchup-typed.cjs: the banner rules of the maintainer's catchup notes
// as the typed lines the shared reader (the maintainer's catchup-state.sh) ranks;
// its header defines the line types. Pure, so it is unit tested directly: catchup-state.js
// prints these before its JSON under --typed. Each BANNER id's class is in
// the maintainer's catchup.conf, and a test keeps BANNER_IDS and that file in step.
// Fields are tab-separated, so a field never carries a tab or newline; a line of two
// leading spaces is a detail of the line above.

const BANNER_IDS = ['ci-failing', 'handoff-pending', 'upstream-watch', 'review-requested'];

// A finished run with any other conclusion did not pass (failure, cancelled, timed_out,
// startup_failure, action_required, ...). A run still in progress has no verdict yet.
const NOT_FAILING = new Set(['success', 'skipped', 'neutral']);

const field = (value) =>
  String(value ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
const banner = (id, text, route = '') => `BANNER\t${id}\t${field(text)}\t${field(route)}`;
const note = (kind, id, text) => `${kind}\t${id}\t${field(text)}`;
const section = (state, key) => (state[key] && typeof state[key] === 'object' ? state[key] : null);

function ciLines(runs) {
  // gh run list is newest first: a run is recovered by a green run of the same workflow
  // listed before it
  return runs.flatMap((r, i) => {
    if (r.status !== 'completed' || NOT_FAILING.has(r.conclusion)) return [];
    const what = `CI run "${r.name}" ${r.conclusion} (${r.createdAt})`;
    const recovered = runs.slice(0, i).some((n) => n.name === r.name && n.conclusion === 'success');
    if (recovered) return [note('INFO', 'ci-recovered', `${what}, recovered by a later green run`)];
    return [banner('ci-failing', what, `/ci-triage ${r.databaseId ?? '<run-id>'}`)];
  });
}

// One banner per open upstream-watch issue (catchup-state.js `watches`), routed by
// its label: a Jellyfin release digest or release candidate goes to /server-upgrade,
// a Roku OS release to a read of its notes.
const WATCH_ROUTES = {
  'server-upgrade:tracker': (w) => `/server-upgrade (digest #${w.number})`,
  'server-upgrade:rc': (w) => `/server-upgrade with the versions issue #${w.number} names`,
  'roku-os': (w) => `review the release notes, then close #${w.number}`,
};

function watchLines(watches) {
  const open = Array.isArray(watches.open) ? watches.open : [];
  return open.map((w) => {
    const triaging = w.triaging ? ' (triage started)' : '';
    const route = WATCH_ROUTES[w.label]?.(w) ?? `read #${w.number}`;
    return banner('upstream-watch', `#${w.number} ${w.title}${triaging}`, route);
  });
}

function typedLines(state) {
  const out = [];
  for (const [name, error] of Object.entries(state._errors ?? {})) {
    out.push(note('ERROR', name, `catchup-state: ${name} failed: ${error}`));
  }

  const ci = section(state, 'ci');
  if (ci && Array.isArray(ci.current_branch_runs)) out.push(...ciLines(ci.current_branch_runs));
  if (ci?.note) out.push(note('INFO', 'ci-none', ci.note));

  const watches = section(state, 'watches');
  if (watches) out.push(...watchLines(watches));

  const prs = section(state, 'prs');
  for (const pr of prs?.review_requested ?? []) {
    out.push(
      banner(
        'review-requested',
        `PR #${pr.number} awaiting your review: ${pr.title}`,
        `/code-review ${pr.number}`,
      ),
    );
  }

  for (const pr of prs?.yours_open ?? []) {
    if (!pr.pictures_open) continue;
    out.push(
      note(
        'INFO',
        'pictures-open',
        `PR #${pr.number} still owes its pictures or an answer (npm run screenshots:pr on its branch): ${pr.title}`,
      ),
    );
  }

  const stale = section(state, 'docs_stale')?.architecture ?? [];
  if (stale.length > 0) {
    const list = stale
      .map((d) => `${d.file} (${d.days == null ? 'no date' : `${d.days}d`})`)
      .join(', ');
    out.push(
      note(
        'INFO',
        'arch-docs-stale',
        `${stale.length} architecture doc(s) stale: ${list} (info only; the blocking gate is CI's)`,
      ),
    );
  }

  for (const h of section(state, 'handoffs')?.pending ?? []) {
    out.push(
      banner(
        'handoff-pending',
        `pending handoff .claude/handoffs/${h.name} (${h.age_days}d old)`,
        'read it and follow the skill that wrote it',
      ),
    );
  }
  return out;
}

module.exports = { typedLines, BANNER_IDS };
