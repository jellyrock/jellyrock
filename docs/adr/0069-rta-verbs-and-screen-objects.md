# ADR 0069: RTA specs drive the device through verbs and screen objects

**Status:** Accepted
**Date:** 2026-12-10

**related-files**: `tests/rta/lib/verbs.js`, `tests/rta/lib/screens/index.js`, `tests/rta/lib/steps.js`, `scripts/lint/eslint-rules/rta-spec-uses-verbs.js`, `scripts/lint/eslint-rules/rta-wait-justified.js`, `tests/rta/old-style-calls.json`, `tests/rta/specs/focus.spec.js`

An RTA spec acts on the device through five verbs in `tests/rta/lib/verbs.js`. `press(key, { causes })` states what the key should cause, refuses an effect that already holds, confirms it, and re-sends the key only when its effect moves focus and focus has not moved. `see(condition)` is the one wait. `read(fields)` is one batched read. `type(text, { into, shows })` waits for the field's focus and confirms the text. `settled(screen)` waits for the screen's own readiness signal, which covers content and not images, as [ADR 0068](0068-readiness-flag-and-per-screen-signal.md) says. A condition (`focusIn`, `homeContent`, `fieldIs`) is a value that checks, waits for and names itself. Each screen is one object in `tests/rta/lib/screens/`: how to arrive, where its readiness is read, and its regions. A spec imports screens, verbs, `expect` and the setup modules, never the transport, `steps.js` or `nav.js`. `jellyrock-rta/spec-uses-verbs` holds each spec to an exact allowance of such references in `tests/rta/old-style-calls.json`, and 0 for a spec not listed. The migration lowers the allowances file by file.

A spec that wires its own re-sends and labels debugs the same lost-key and early-read failures again (the north star in `tests/rta/CLAUDE.md`). A condition passed as a value lets `press` know both the effect to confirm and when a re-send is safe. A ratchet with exact allowances turns the migration into a count that only goes down.

**Ruled out:** an options bag per verb, the shape `waitFor` has (each spec keeps choosing its own re-send); counting only `ecp` and `odc` (specs could keep calling raw `press` and `waitFor`); a `views/` folder (two words for one idea, while the app says screen); renaming the screen registry now (outside this change; phase H).
