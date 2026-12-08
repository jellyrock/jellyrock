---
paths:
  - "components/**"
  - "source/**"
---

# Roku runtime: thread crossings and device timings

Rules for code that runs on a Roku, in `components/` and `source/`.

## Count thread crossings, not bytes

**Crossing a thread boundary costs a rendezvous, so the number of crossings matters more than their size.** A Task thread that writes a field on, or appends a child to, a node the render thread owns waits until that thread reaches a safe point, then copies the payload. The same operation on the owning thread costs far less. The cost model and its measurements: [async.md](../../docs/architecture/async.md#crossing-the-thread-boundary-costs-a-rendezvous--budget-crossings-not-bytes).

- **Who owns the node decides the cost, not how the code looks.** Nodes are owned by the render thread by default, `m.global` and every Task node included. Component code (`init()`, observers, `onKeyEvent`, `callFunc` targets) runs on the render thread, so touching them there is cheap. A `source/` helper runs on whichever thread called it: cheap when a component calls it, expensive when a Task does.
- **The owning thread is not free.** A walk over many nodes is still interpreter work no thread placement removes, so budget the loop as well as the crossing ([threading.md](../../docs/architecture/threading.md#measured-findings)).
- **Make fewer crossings.** For several `m.global.<child>` reads in a hot path, keep the node in a local first (`globalUser = m.global.user`, then `globalUser.foo`). Prefer `node.setFields({ a: 1, b: 2 })` to a run of assignments, and `transformBaseItemArray` to per-item `transformBaseItem`.

When you design a handoff from a Task to the UI:

- **Batch it.** Delivering per item or per row is the expensive shape.
- **Send the cheapest form.** Strings and small AAs copy far more cheaply than node trees: hand over IDs and titles, and let the render thread build its own nodes (`HomeRows.createSkeletonRows()` is the reference).
- **Expect a busy render thread to slow the Task too.** Rendering that overlaps the run lengthens the Task's network wait.
- **Measure the redesign before and after.** The cost doesn't show in review or in a build.

## Learn a device timing and bound it; don't hard-code it

When code aims by how long a device takes (writing a resume early by its lag, seeking ahead by a seek's time), learn the value from that device as it runs. Keep it between a floor and a ceiling held as named constants. A fixed number or a per-model table is wrong on the next device, and nobody updates it. A ceiling is a viewing choice, so its comment says what the viewer gets when it is reached. A limit for spotting a failure, such as how long a stall lasts before the group hears of it, stays a named constant. `syncPlayPlayer.learnResumeLag()` and `syncPlayConverge.catchUp()` are the reference.
