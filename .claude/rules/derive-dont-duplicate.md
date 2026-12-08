# Don't write down what the code can answer

Prose must not store a fact the repository already derives. A reader can't see a number drift underneath the prose, so the freshness gate of [ADR 0033](../../docs/adr/0033-contextual-doc-freshness.md) passes a doc that is already wrong. Decision `doc-citations-cite-symbols` in [`docs/decisions.md`](../../docs/decisions.md) has the sample that showed it.

**The three forms:**

1. **Line numbers and lone colon-numbers.** Cite the symbol, and write a clock minute or a port in words, as [`writing-style.md`](writing-style.md) rule 12 says.
2. **Derived quantities as live claims.** No whole-file line counts ("3,600+ lines"), no "16 sites still to migrate" written as current fact. For a sense of size, say what shape makes it big ("16 per-type renderers, the `TrackDropdown` cluster embedded"), which is the part they can act on anyway.
3. **A number that is the point.** Date it, and name the hardware or the commit: "measured 2026-09-17 on a Stick 4K: 93 µs". A dated measurement is a historical fact and cannot rot.

**A count that must be enforced** goes in a committed baseline a script reads (`.voice-baseline.tsv`, `.promise-ratchet-baseline`), where it is checked rather than remembered.

**The tell:** you are copying a number out of `wc -l` or a grep count into a sentence, or refreshing such a number. Refreshing feels like maintenance and re-arms the same decay: delete the number or date it.

**Counterweight:** this is not a ban on numbers. Dated measurements are the core of `async.md` and `threading.md` and stay. Tool output in a fenced code block is a transcript, not a citation: rewriting it would falsify it, so the gate skips fenced blocks. Append-only dated records (a skill's `AUDIT-LOG.md`) are exempt too: they say what a run saw on a date.

**Enforced by** [`scripts/voice-check/voice-check.sh`](../../scripts/voice-check/voice-check.sh) (`npm run lint:voice`), a per-file ratchet over tracked Markdown in `.voice-baseline.tsv`: a file may only improve. It gates form 1 only. Judging whether a number is a live claim or a dated measurement needs reading, so forms 2 and 3 stay convention.
