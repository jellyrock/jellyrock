---
name: translation-import
description: "Import translations for untranslated JellyRock keys from other Jellyfin clients, one reviewed batch at a time: rank unmapped keys by the cells a mapping would fill, judge each candidate's meaning and shape from its key name, its translations and, when those leave it unclear, the source's code, then write keymap.yml entries and rejections with reasons, run the seeder and commit locally for a PR. Use when the user wants more keys translated from other clients, or names keys to map. Not for adding a new English string (use /translation-add) or for Weblate suggestions."
model: opus
effort: high
---

# /translation-import: map keys to other clients' translations

A run maps one batch of untranslated keys, highest payoff first, to strings other Jellyfin clients' communities already translated, and ends with one local commit and a report of every decision and its evidence, for review in a PR.

**Watch for:** every mapping rests on named evidence (a key name, a value in a language you read, or a code line), never on English text alone: an entry in [`locale/seed/keymap.yml`](../../../locale/seed/keymap.yml) fills every language its sources translate, every release, and the same English in another project can mean something else.

The mapping rules are in [`docs/dev/translations.md`](../../../docs/dev/translations.md#map-a-key) and [`locale/CLAUDE.md`](../../../locale/CLAUDE.md); this skill applies them to a batch.

## Check the branch

Work on a branch, never `main` (`git rev-parse --abbrev-ref HEAD`). The batch is reviewed as a PR, so start one if needed as [`AGENTS.md`'s Agent rules](../../../AGENTS.md#agent-rules) say (for example `chore/translation-import-batch-2`). The working tree must be clean apart from this skill's own writes.

## Rank the batch

The arguments: `--limit N` takes the N keys with the highest payoff (default 60); `--key K …` maps those keys instead.

```bash
npm run translations:seed -- suggest --rank --limit {{N}} --show fr,de,es,it,pt,nl > "{{scratchpad}}/batch.yml"
```

With `--key`, pass each key and drop `--rank --limit`. The header gives the total cells at stake. Each key lists its candidates by source, each with its own French, German, Spanish, Italian, Portuguese and Dutch values. The would-fill count says what a mapping is worth, never that its candidate is right. The keys on the rank's second header line have no candidate: `suggest` matches English text only, so finding a source key by meaning for them is a manual search, outside this skill.

## Judge each key

For each key, work out both sides before deciding.

1. **What the JellyRock string is.** Find where it shows: `grep -rn "translationKeys\.{{Key}}\b" source components` and `grep -n '"{{Key}}"' settings/settings.json`. Note its role (a button, a heading, a status phrase, a setting description) and its shape (a bare word, a phrase with `{0}`, a sentence). If the code joins it to another string (`translate(…) + " " + …`), the code fixes the word order, which is wrong in languages that order words differently: the mapping can still be right, so judge it as usual and name the join in the report, since a placeholder string such as "Skip {0}" is the fix.
2. **What each candidate is.** Read the source key's name and its values in the shown languages. A name that names another thing (`Priority…`, `MediaInfo…` against a non-media string, `…Value` for a formatted value), or values that read with another meaning, rule it out.
3. **Unclear after both?** Only then read the source's code for those candidates, one call per source: `npm run translations:seed -- context --source {{id}} --key {{K1}} --key {{K2}} …`. Most keys settle without it, and its first run for a source downloads a full checkout of it. It shows where the source uses each key at its pinned commit. "No use outside the string files" means a key built at runtime or unused: treat that as unclear, not as a match.

Then give each candidate exactly one outcome:

- **map**: same meaning and same shape. Punctuation is shape: a trailing period, a colon or an ellipsis on one side only rules a candidate out. Map every source whose candidate qualifies; `sources.yml` order decides which fills first, and the others cover locales it lacks.
- **reject**: a different meaning or shape you can name. Record it under the key's `reject:` with that reason, so `suggest` never offers it again.
- **leave**: still unclear after the code. Write nothing for it, and list it in the report as needing a person. Never reject a candidate you could not prove wrong.

**A count key is one set.** Its `Zero`, `One` and `Many` forms fill a locale only together (the seeder refuses a partial set as `plural-set-incomplete`), because `translatePlural()` falls back to English per form. Judge all three; a set whose `Zero` has no exact-text candidate fills nothing, so search the sources for one by meaning ("No songs") and list the set in the report if none fits.

Casing does not decide a match. The seeder never re-cases a value and flags lowercase-first cells for [Run the seeder and read the result](#run-the-seeder-and-read-the-result).

## Write the entries

Edit `locale/seed/keymap.yml` in the shape its header describes. Copy both English strings exactly from `batch.yml`: an entry seeds only while both still match. Put each entry in the section for the screen or area where JellyRock shows the key. If none fits, start a section with the file's `# ── {{area}} ──` comment style and one line on what the keys are for. A key with only rejections still gets an entry (its `en` and its `reject:` list) so the rejections are kept.

## Run the seeder and read the result

```bash
npm run translations:seed > "{{scratchpad}}/dry.txt"
```

- **Needs re-review** must list none of this batch's keys: one there means an English string was copied wrong.
- **Casing to review:** for each flagged cell, apply the rule in the how-to (exclude it only when the base language gives a better-cased value; a lowercase word in the user's language still beats English). Lowercase count strings ("{0} álbumes") are expected, since most languages lowercase a counted noun: keep them without re-deriving the rule.
- **`plural-set-incomplete`** refusals are expected for a count set with no `Zero` in that locale; they are not a mapping error.
- **Not written:** a placeholder or markup refusal on many locales of one key means its shape differs after all; reconsider the mapping.
- **Values:** recheck each mapped key's values in the languages you read (from `batch.yml`). Drop a wrong cell with `exclude: { {{locale}}: {{reason}} }` under that source.

Then write it, keeping the commit body the seeder prints:

```bash
npm run translations:seed -- --write --summary-file "{{scratchpad}}/seed-body.txt"
npm run lint:translations
```

The seed ledger (`locale/seed/seeded.json`) records every fill, so a cell a reviewer later deletes is never refilled.

## Commit and report

Commit `locale/seed/keymap.yml`, `locale/seed/seeded.json` and the locale files in one commit: subject `chore(translations): Map {{n}} keys for seeding (batch {{k}})`, then the counts, then the contents of `seed-body.txt` (its `Translation-Source:` lines). Never push; the user opens the PR.

Report, for the user to review:

- The cells filled, and the total before and after (from the dry run's header).
- A table of every key in the batch: outcome, source keys mapped or rejected, and the evidence that decided it (key name, a value, or a code line).
- The **leave** list, each with what made it unclear.
- The languages checked by reading (`fr`, `de`, `es`, `it`, `pt`, `nl`), and that every other language was taken from its source's translators unread.
