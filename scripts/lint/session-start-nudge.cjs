// scripts/lint/session-start-nudge.cjs: local-only state check fired on
// SessionStart. Prints a one-line advisory only when actionable local
// state exists; silent (exit 0, no output) when clean.
//
// Two checks, all offline:
//   1. Pending handoffs in .claude/handoffs/ (count + max age)
//   2. An install that no longer matches package-lock.json or patches/
//
// Network-dependent banners (failed CI, PR review requested) stay in
// the triage itself: this hook is cheap and offline-tolerant by design so it
// can't slow down session start or hit gh rate limits on heavy automation.
//
// Always exits 0. Never blocks.
//
// Usage:
//   node scripts/lint/session-start-nudge.cjs

'use strict';

const { existsSync, readdirSync, statSync } = require('fs');
const { join } = require('path');

const { checkInstall } = require('../lib/install-freshness.cjs');

const REPO_ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const HANDOFFS_DIR = join(REPO_ROOT, '.claude/handoffs');

const HANDOFF_RETENTION_DAYS = 30;

function checkHandoffs() {
  if (!existsSync(HANDOFFS_DIR)) return null;
  const cutoff = Date.now() - HANDOFF_RETENTION_DAYS * 86400 * 1000;
  const files = readdirSync(HANDOFFS_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      try {
        return { name: f, mtime: statSync(join(HANDOFFS_DIR, f)).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x) => x && x.mtime >= cutoff);
  if (files.length === 0) return null;
  const maxAgeDays = Math.floor((Date.now() - Math.min(...files.map((f) => f.mtime))) / 86400000);
  return { count: files.length, maxAgeDays };
}

function checkInstallStale() {
  if (!existsSync(join(REPO_ROOT, 'package-lock.json'))) return null;
  try {
    const { fresh, problems } = checkInstall(REPO_ROOT);
    return fresh ? null : { count: problems.length };
  } catch {
    return null;
  }
}

function main() {
  const handoffs = checkHandoffs();
  const installStale = checkInstallStale();

  if (!handoffs && !installStale) {
    process.exit(0);
  }

  const parts = [];
  if (handoffs) {
    parts.push(
      `${handoffs.count} pending handoff${handoffs.count === 1 ? '' : 's'} (oldest ${handoffs.maxAgeDays}d)`,
    );
  }

  if (installStale) {
    parts.push(
      'installed packages differ from package-lock.json or patches/ (run `npm run check:install` to see how, then `npm ci`)',
    );
  }

  console.log('');
  console.log(
    `💡 Session start — actionable state: ${parts.join('; ')}. Consider a triage of the next move, or a state-only briefing.`,
  );
  console.log('');

  process.exit(0);
}

if (require.main === module) {
  main();
}

module.exports = { checkHandoffs, checkInstallStale };
