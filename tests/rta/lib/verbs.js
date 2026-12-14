/**
 * The verbs a spec uses to act on the device, and the conditions they wait for.
 *
 * A spec imports screens (`lib/screens/`), these verbs and `expect`, plus the setup modules
 * (`config`, `jellyfin`, `seed`, `launch`, `failRequests`, `arrange`, `capture`). Verbs and screen
 * objects are the only callers of the transport (`roku-test-automation`) and of `steps.js`
 * and `nav.js`. The standard is docs/adr/0069-rta-verbs-and-screen-objects.md, and
 * the `no-restricted-imports` block for specs in eslint.config.js bans the rest in a spec.
 *
 * A condition is a frozen value `{ label, met(), wait(opts) }` that checks, waits for and
 * names itself. `press(key, { causes })` takes one, so it knows the effect to confirm, and
 * `press(key, { keeps })` takes one a key must leave alone. It
 * re-sends each key the scene counted as dropped on purpose, on its own tick beside the
 * condition's wait, and re-sends on a focus guess only
 * when the spec passes `resend: true`. The conditions are `focusIn`,
 * `focusOn`, `focusId`, `focusText`, `homeContent`, `fieldIs`, `fieldFrom`, `toast`,
 * `mediaPlaying` and `nothingPlaying`.
 */
import { ecp, odc } from 'roku-test-automation';
import {
  focusIsInside,
  getActiveVal,
  getActiveVals,
  getGlobalVal,
  getGlobalVals,
  getVal,
  getVals,
  PLAYING_STATES,
  resendWhileFocusAt,
  sendCounted,
  sleep,
  STEPPED_DROP_WAIT_MS,
  waitFocusInHomeContent,
  waitFocusInside,
  waitFocused,
  waitFor,
  waitMediaPlaying,
} from './steps.js';
import { diagnosedError, FAILURE_KINDS } from './diagnostics.js';
import { focusIsInHomeContent } from './home-list.js';

export const Key = ecp.Key;

/** The window `press(key, { keeps })` holds by default, for a spec that holds one by `see({ for })`. */
export { STEPPED_DROP_WAIT_MS };

export const nonEmpty = (v) => typeof v === 'string' && v.length > 0;

const readFocus = () => odc.getFocusedNode({ includeNode: true }).catch(() => null);

/** Focus is inside the container with id `containerId`. */
export function focusIn(containerId) {
  const label = `focus inside ${containerId}`;
  return Object.freeze({
    label,
    met: async () => focusIsInside((await readFocus())?.keyPath, containerId),
    wait: (opts = {}) => waitFocusInside(containerId, { ...opts, label: opts.label ?? label }),
  });
}

/**
 * The focused node is a `<subtype>`, for a node with no fixed id to ask by (the video player
 * is stamped with its item's id).
 */
export function focusOn(subtype) {
  const label = `focus on a ${subtype}`;
  return Object.freeze({
    label,
    met: async () => (await readFocus())?.node?.subtype === subtype,
    wait: (opts = {}) =>
      waitFocused((f) => f.node?.subtype === subtype, { ...opts, label: opts.label ?? label }),
  });
}

/**
 * The focused node's `id` is `id`. `arrived` is the same test as a predicate over a focus
 * read, for a walk that presses until focus gets there.
 */
export function focusId(id, { label = `focus on #${id}` } = {}) {
  const arrived = (focus) => focus?.node?.id === id;
  return Object.freeze({
    label,
    arrived,
    met: async () => arrived(await readFocus()),
    wait: (opts = {}) => waitFocused(arrived, { ...opts, label: opts.label ?? label }),
  });
}

/**
 * The focused node's `text` is `text`: a button, by the label read off the screen. `within`
 * (a container id) also requires focus to be inside that container. A `text` that is not a
 * non-empty string never arrives, since an unread label is `undefined`, which any node with no
 * text equals.
 */
export function focusText(text, { within, label = `focus on the "${text}" button` } = {}) {
  const arrived = (focus) =>
    nonEmpty(text) &&
    focus?.node?.text === text &&
    (within === undefined || focusIsInside(focus?.keyPath, within));
  return Object.freeze({
    label,
    arrived,
    met: async () => arrived(await readFocus()),
    wait: (opts = {}) => waitFocused(arrived, { ...opts, label: opts.label ?? label }),
  });
}

/** Focus is inside Home's content, whichever list the selected tab put there. */
export function homeContent() {
  const label = "focus inside Home's content";
  return Object.freeze({
    label,
    met: async () => {
      const f = await readFocus();
      return f ? focusIsInHomeContent(f) : false;
    },
    wait: (opts = {}) => waitFocusInHomeContent({ ...opts, label: opts.label ?? label }),
  });
}

const READERS = { active: getActiveVal, scene: getVal, global: getGlobalVal };
const BATCH_READERS = { active: getActiveVals, scene: getVals, global: getGlobalVals };
const FROM_VALUES = "'active', 'scene' or 'global'";

/**
 * A field of the active routed view (`from: 'active'`), of the scene (`from: 'scene'`) or of
 * `m.global` (`from: 'global'`) satisfies `predicate`. `jellyrock-rta/wait-justified` judges it where it is built.
 */
export function fieldIs(keyPath, predicate, { from = 'active' } = {}) {
  const reader = READERS[from];
  if (!reader) {
    throw new TypeError(`fieldIs(): from must be ${FROM_VALUES}, got ${String(from)}`); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: nothing was read
  }
  // eslint-disable-next-line jellyrock-rta/wait-justified -- classified where fieldIs() is called
  return fieldFrom(keyPath, predicate, reader);
}

/** A field checked through a specialized reader that takes the relative keyPath. */
export function fieldFrom(keyPath, predicate, reader) {
  const label = `${keyPath} as expected`;
  return Object.freeze({
    label,
    met: async () => predicate(await reader(keyPath)),
    wait: (opts = {}) =>
      // eslint-disable-next-line jellyrock-rta/wait-justified -- classified where fieldIs() or fieldFrom() is called
      waitFor(keyPath, predicate, { read: reader, ...opts, label: opts.label ?? label }),
  });
}

const isCondition = (c) => typeof c?.wait === 'function' && typeof c?.met === 'function';

/** How often `press` checks for a dropped key while it waits for the condition. */
const TICK_MS = 250;

/**
 * Run `action` every `intervalMs` while `waiting` is unsettled, and return what `waiting`
 * settles to only after the last tick has finished, so no key is sent after `press` returns.
 */
async function tickWhile(waiting, action, intervalMs) {
  let settled = false;
  const done = waiting.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  const ticks = (async () => {
    while (!settled) {
      await Promise.race([sleep(intervalMs), done]);
      if (settled) break;
      await action().catch(() => {});
    }
  })();
  try {
    return await waiting;
  } finally {
    await ticks;
  }
}

/**
 * Send `key`, then wait for the condition it should cause.
 *
 * Refuses a condition that already holds before the press, since it could not confirm the
 * key.
 *
 * Every press, in every shape, re-sends each key `JRScene` dropped on purpose and counted
 * (`dropKey()`, in RTA builds; see `resendDroppedKeys` in `steps.js`), on its own tick beside the
 * condition's wait, so it works whatever the condition. A key the app accepted is never counted,
 * so a slow screen is never pressed twice. Two drops are not counted on purpose: a covered screen
 * still takes keys during a forward navigation, and `AppWaitHost` swallows every key but Back
 * while an app wait holds the remote, which specs assert with `keeps: appWait.holdsRemote`.
 * `resend: true` adds a focus-based guess for a key the app drops without counting: the key is
 * re-sent while focus is still where it started (see `resendWhileFocusAt`), and the guess
 * stands down once the counter has acted. It is refused with `times`, `while` and `keeps`.
 *
 * `times` sends a burst of the same key, each send awaited in turn, then waits for `causes`
 * once. Each counted drop in the burst is re-sent.
 *
 * `while` is an invariant condition checked on every tick of the wait, as in `see(…, { while })`.
 *
 * `keeps` is for a key whose correct effect is that nothing changes (a Right at the last chip,
 * OK on the tab already selected). It takes the condition that must hold before the press and
 * on every tick of a window after the send (or after the `times` burst), by the same check as
 * `see(…, { for })`, so a break fails as `condition-broke`. `for` sets the window in
 * milliseconds and defaults to `STEPPED_DROP_WAIT_MS`, the one recorded bound on how long a
 * key takes to show. A dropped key looks the same as an ignored one, so a later step that
 * proves the key arrived is preferred where one exists. Pass exactly one of `causes` and
 * `keeps`; `keeps` combines with `times`, `interval` and `label`, never with `resend`,
 * `while` or `timeout`.
 */
export async function press(
  key,
  {
    causes,
    keeps,
    for: holdMs,
    resend = false,
    times = 1,
    timeout,
    interval,
    label,
    while: invariant,
  } = {},
) {
  if (causes !== undefined && keeps !== undefined) {
    throw new TypeError('press() takes exactly one of causes and keeps, not both'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (keeps === undefined && holdMs !== undefined) {
    throw new TypeError('press(): for belongs to keeps; a causes wait takes timeout'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (keeps === undefined && !isCondition(causes)) {
    throw new TypeError('press() needs causes: the condition this key should bring about'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (keeps !== undefined && !isCondition(keeps)) {
    throw new TypeError('press(): keeps must be a condition'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (!Number.isInteger(times) || times < 1) {
    throw new TypeError(`press(): times must be a whole number of 1 or more, got ${String(times)}`); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (times > 1 && resend) {
    throw new TypeError('press(): resend re-sends one key; it cannot be combined with times'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (invariant !== undefined && resend) {
    throw new TypeError('press(): resend cannot be combined with while'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (keeps !== undefined) {
    return pressKeeping(key, keeps, { holdMs, resend, times, timeout, invariant, interval, label });
  }
  const focusBefore = await readFocus();
  await refuseIfHeld(`press(${key})`, causes, 'the press', 'the key');
  const counted = await sendCounted(key, times);
  const before = focusBefore?.keyPath;
  const guessed =
    resend && typeof before === 'string' ? resendWhileFocusAt(key, before) : undefined;
  const action = guessed
    ? async () => {
        if ((await counted()) > 0 || counted.resent() > 0) return 0;
        const n = await guessed();
        if (n > 0) counted.credit(n);
        return n;
      }
    : counted;
  if (invariant !== undefined)
    return see(causes, { while: invariant, timeout, interval, label, action });
  return tickWhile(causes.wait({ timeout, interval, label }), action, interval ?? TICK_MS);
}

/**
 * Refuse an action whose effect already holds, since it could not confirm the action. For lib
 * modules whose action confirms an effect (`deepLink`); specs use `press`. `action` names the
 * caller in the message, `moment` is what the effect held before ("the press") and `noun` is
 * what it cannot confirm ("the key").
 */
export async function refuseIfHeld(action, causes, moment, noun) {
  if (await causes.met()) {
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: nothing was sent
    throw new Error(
      `${action}: "${causes.label}" already held before ${moment}, so it cannot confirm ${noun}. Nothing was sent.`,
    );
  }
}

async function pressKeeping(
  key,
  keeps,
  { holdMs = STEPPED_DROP_WAIT_MS, resend, times, timeout, invariant, interval, label },
) {
  if (resend || invariant !== undefined || timeout !== undefined) {
    throw new TypeError('press(): keeps cannot be combined with resend, while or timeout'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (!Number.isInteger(holdMs) || holdMs < 1) {
    throw new TypeError(`press(): for must be a whole number of 1 or more, got ${String(holdMs)}`); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
  }
  if (!(await keeps.met())) {
    // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: no key was sent
    throw new Error(
      `press(${key}): "${keeps.label}" did not hold before the press, so it cannot show the key left it alone. Nothing was sent.`,
    );
  }
  const counted = await sendCounted(key, times);
  return seeHolding(keeps, holdMs, { interval, label, action: counted });
}

/**
 * The scene toast says `message`. `#toast.message` holds the last text after the toast hides,
 * so `press` refuses a toast that already showed: start from a relaunch or a different message.
 */
export function toast(message) {
  const label = `the toast "${message}"`;
  const said = fieldIs('#toast.message', (v) => v === message, { from: 'scene' });
  return Object.freeze({
    label,
    met: said.met,
    wait: (opts = {}) => said.wait({ ...opts, label: opts.label ?? label }),
  });
}

// The OS media player's state over ECP, or undefined when the read failed or ECP answered
// an error, so neither condition below can be met by a read that did not complete.
async function readMediaState() {
  const mp = await ecp.getMediaPlayer().catch(() => null);
  return mp && !mp.error ? mp.state : undefined;
}

/**
 * Playback is live on the OS media player (video or audio), read over ECP. It waits through
 * `waitMediaPlaying`, so a timeout keeps its own failure kind.
 */
export function mediaPlaying() {
  const label = 'the media player playing';
  return Object.freeze({
    label,
    met: async () => PLAYING_STATES.includes(await readMediaState()),
    wait: (opts = {}) => waitMediaPlaying(opts.label ?? label, opts.timeout),
  });
}

/** Nothing is playing on the OS media player: a read that succeeded shows a state that is not live. */
export function nothingPlaying() {
  const stopped = fieldFrom(
    'mediaPlayer.state',
    (state) => typeof state === 'string' && !PLAYING_STATES.includes(state),
    readMediaState,
  );
  const label = 'nothing playing on the media player';
  return Object.freeze({
    label,
    met: stopped.met,
    wait: (opts = {}) => stopped.wait({ ...opts, label: opts.label ?? label }),
  });
}

/**
 * The one wait a spec calls: wait for the condition.
 *
 * `for: ms` is for a non-event: the condition must hold on every tick across the window, and
 * the call returns when the window ends. `while: invariant` is for an invariant across a wait:
 * the invariant (a condition) is read first on every tick, and the call fails the moment it
 * breaks, or returns when `condition` arrives. The two do not combine.
 *
 * A read that did not complete reads as the condition not holding, so a `condition-broke`
 * record can name a read failure; its message says so.
 */
export async function see(condition, { for: holdMs, while: invariant, ...opts } = {}) {
  if (holdMs !== undefined && invariant !== undefined) {
    throw new TypeError('see(): for and while do not combine'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: nothing was read
  }
  if (holdMs !== undefined) return seeHolding(condition, holdMs, opts);
  if (invariant !== undefined) return seeWhile(condition, invariant, opts);
  return condition.wait(opts);
}

// How long a press keeps re-sending a key the app drops before it fails, the same as a wait's default timeout.
const DROPPED_KEY_LIMIT_MS = 15000;

async function seeHolding(
  condition,
  holdMs,
  { interval = 250, label, action, dropLimitMs = DROPPED_KEY_LIMIT_MS } = {},
) {
  if (!Number.isInteger(holdMs) || holdMs < 1) {
    throw new TypeError(`see(): for must be a whole number of 1 or more, got ${String(holdMs)}`); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: nothing was read
  }
  const name = label ?? condition.label;
  const firstSent = Date.now();
  let started = firstSent;
  for (;;) {
    // A re-sent key reaches the app only now, so its effect is watched for a whole window.
    const resentNow = action ? await action() : 0;
    if (resentNow > 0 && Date.now() - firstSent > dropLimitMs) {
      const ms = Date.now() - firstSent;
      throw await diagnosedError(
        `the app kept dropping the key for ${ms} ms, so "${name}" cannot show the key left it alone`,
        {
          kind: FAILURE_KINDS.WAIT_FOR_TIMEOUT,
          label: name,
          waitedMs: ms,
          observed: { condition: condition.label, droppedForMs: ms, resent: action.resent?.() },
        },
      );
    }
    if (resentNow > 0) started = Date.now();
    const elapsed = Date.now() - started;
    if (!(await condition.met())) {
      throw await diagnosedError(
        `${name} stopped holding after ${elapsed} ms of ${holdMs} (or its read did not complete)`,
        {
          kind: FAILURE_KINDS.CONDITION_BROKE,
          label: name,
          waitedMs: elapsed,
          observed: { condition: condition.label, windowMs: holdMs },
        },
      );
    }
    const left = holdMs - (Date.now() - started);
    if (left <= 0) return undefined;
    await sleep(Math.min(interval, left));
  }
}

async function seeWhile(
  condition,
  invariant,
  { timeout = 15000, interval = 500, label, action } = {},
) {
  if (!isCondition(invariant)) {
    throw new TypeError('see(): while must be a condition'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: nothing was read
  }
  const name = label ?? condition.label;
  const started = Date.now();
  for (;;) {
    if (action) await action();
    const waitedMs = Date.now() - started;
    if (!(await invariant.met())) {
      throw await diagnosedError(`${invariant.label} broke while waiting for ${name}`, {
        kind: FAILURE_KINDS.CONDITION_BROKE,
        label: name,
        waitedMs,
        observed: { invariant: invariant.label, condition: condition.label },
      });
    }
    if (await condition.met()) return undefined;
    const left = timeout - (Date.now() - started);
    if (left <= 0) {
      throw await diagnosedError(`timed out waiting for ${name}`, {
        kind: FAILURE_KINDS.WAIT_FOR_TIMEOUT,
        label: name,
        waitedMs: Date.now() - started,
        observed: { invariant: invariant.label },
      });
    }
    await sleep(Math.min(interval, left));
  }
}

/** Read several fields in one device round trip, by name. */
export async function read(fields, { from = 'active' } = {}) {
  const names = Object.keys(fields);
  if (!names.length) return {};
  const batch = BATCH_READERS[from];
  if (!batch) {
    throw new TypeError(`read(): from must be ${FROM_VALUES}, got ${String(from)}`); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: nothing was read
  }
  const values = await batch(names.map((n) => fields[n]));
  return Object.fromEntries(names.map((n, i) => [n, values[i]]));
}

/**
 * Type `text` into a focused field and confirm the field shows it. Waits for `into` (a
 * focus condition), reads the field (`shows`, a keyPath) once, sends the text once, then waits
 * for the field to read the text it showed before plus `text`. A fresh field (before is `''`)
 * and a letter added to a query already typed are the same case, and a field that already
 * showed `text` cannot pass the wait. Typed text holds until the next key, so the state is
 * terminal, not a pulse.
 */
export async function type(text, { into, shows, timeout, label } = {}) {
  if (!isCondition(into) || typeof shows !== 'string') {
    throw new TypeError('type() needs into (a focus condition) and shows (a keyPath)'); // eslint-disable-line no-restricted-syntax -- a fail-fast that names its cause: no text was sent
  }
  await see(into);
  const shown = await getActiveVal(shows);
  const expected = `${typeof shown === 'string' ? shown : ''}${text}`;
  await ecp.sendText(text);
  // eslint-disable-next-line jellyrock-rta/wait-justified -- text typed into a field holds until the next key, so the state is terminal, not a pulse
  return waitFor(shows, (v) => v === expected, {
    read: getActiveVal,
    timeout,
    label: label ?? `${shows} shows "${expected}"`,
  });
}

/** Wait for the screen's own readiness signal (content, not images). */
export function settled(screen, opts) {
  return screen.settled(opts);
}
