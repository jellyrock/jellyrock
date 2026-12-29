/**
 * The Live TV library's guide view (`#scheduleGrid`, a TimeGrid inside `BaseGridView`): its
 * channel rows, the program focused in a row, and the details pane. `channelFocused` and
 * `programFocused` keep their last value while the grid is not focused, so gate on `focused`
 * first.
 */
import { getActiveVal, press as sendKey, scrollFocus } from '../steps.js';
import { fieldFrom, fieldIs, focusIn, Key, press, read } from '../verbs.js';

/** The start, in seconds, of the program the guide's focus is on; undefined until it has one. */
async function focusedProgramStart() {
  const { row, index } = await read({
    row: '#scheduleGrid.channelFocused',
    index: '#scheduleGrid.programFocused',
  });
  if (typeof row !== 'number' || typeof index !== 'number' || row < 0 || index < 0)
    return undefined;
  return getActiveVal(`#scheduleGrid.content.${row}.${index}.PlayStart`);
}

/** The description held by the guide cell the focus is on: empty until its details load. */
async function focusedCellOverview() {
  const { row, index } = await read({
    row: '#scheduleGrid.channelFocused',
    index: '#scheduleGrid.programFocused',
  });
  if (typeof row !== 'number' || typeof index !== 'number' || row < 0 || index < 0)
    return undefined;
  return getActiveVal(`#scheduleGrid.content.${row}.${index}.overview`);
}

export const guide = Object.freeze({
  /** Focus is inside the guide. */
  focused: focusIn('#scheduleGrid'),
  /** How many channels the guide holds. */
  channels: (predicate) => fieldIs('#scheduleGrid.content.getChildCount()', predicate),
  /** What the guide says over an empty grid: no match, no favorites, or a schedule that failed. */
  message: (predicate) => fieldIs('#gridMessage.text', predicate),
  /** Whether that message shows, read once. */
  async isMessageShown() {
    return (await read({ shown: '#gridMessage.visible' })).shown;
  },
  /** The row the guide has focused. */
  channel: (predicate) => fieldIs('#scheduleGrid.channelFocused', predicate),
  /** The time at the guide's left edge, in seconds. */
  leftEdge: (predicate) => fieldIs('#scheduleGrid.leftEdgeTargetTime', predicate),
  /** The start, in seconds, of the program the guide has focused. */
  programStart: (predicate) =>
    fieldFrom('#scheduleGrid.programFocused', predicate, focusedProgramStart),
  /**
   * The description in the focused program's grid cell. A cell gets it with the program's
   * details, so an empty one is a row that has been loaded again and waits for them.
   */
  cellOverview: (predicate) =>
    fieldFrom('#scheduleGrid.content.overview', predicate, focusedCellOverview),
  /** Focus is on the details pane's View Channel button. */
  viewChannel: focusIn('#viewChannelButton'),
  /** What the details pane shows of its program, and which of its buttons is highlighted. */
  details: () =>
    read({
      overview: '#overview.text',
      picture: '#detailsPane.#image.uri',
      button: '#buttons.buttonFocused',
    }),
  /** OK on the focused program, then Right to its details' Record button. */
  async toRecord() {
    await press(Key.Ok, { causes: guide.viewChannel, timeout: 15000, label: 'the details' });
    await press(Key.Right, { causes: focusIn('#recordButton'), label: 'Record' });
  },
  /** OK on the focused program, then Right to its details' Record Series button. */
  async toRecordSeries() {
    await guide.toRecord();
    await press(Key.Right, { causes: focusIn('#recordSeriesButton'), label: 'Record Series' });
  },
  /** The row the TV guide has focused, read once. */
  focusedChannel: () => read({ channel: '#scheduleGrid.channelFocused' }),
  /** The channel ids in row order, as the app holds them. */
  async ids() {
    const { count } = await read({ count: '#scheduleGrid.content.getChildCount()' });
    if (typeof count !== 'number') {
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: the guide did not say how many channels it holds
      throw new TypeError(`the guide reported how many channels it holds as ${String(count)}`);
    }
    if (count === 0) return [];
    const fields = Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`id${i}`, `#scheduleGrid.content.${i}.id`]),
    );
    const found = await read(fields);
    return Object.keys(fields).map((name) => found[name]);
  },
  /** The start and length, in seconds, of each program in a guide row, in order. */
  async rowPrograms(row) {
    const { count } = await read({ count: `#scheduleGrid.content.${row}.getChildCount()` });
    if (typeof count !== 'number' || count < 1) return [];
    const fields = {};
    for (let i = 0; i < count; i++) {
      fields[`start${i}`] = `#scheduleGrid.content.${row}.${i}.PlayStart`;
      fields[`length${i}`] = `#scheduleGrid.content.${row}.${i}.PlayDuration`;
    }
    const found = await read(fields);
    return Array.from({ length: count }, (_, i) => ({
      start: found[`start${i}`],
      length: found[`length${i}`],
    }));
  },
  /** The title of the program the guide has focused. */
  async focusedProgramTitle() {
    const { row, index } = await read({
      row: '#scheduleGrid.channelFocused',
      index: '#scheduleGrid.programFocused',
    });
    return (await read({ title: `#scheduleGrid.content.${row}.${index}.title` })).title;
  },
  /** Whether the details pane's favorite badge shows. */
  favoriteBadge: () => read({ shown: '#detailsPane.#favorite.visible' }),
  /** Down or Up in the guide until its focused channel row is `target`. */
  toRow: (target, label) =>
    scrollFocus({
      keyPath: '#scheduleGrid.channelFocused',
      target,
      forwardKey: Key.Down,
      backKey: Key.Up,
      read: getActiveVal,
      label,
      timeout: 15000,
    }),
  /**
   * Right in the guide until the focus is `count` programs past the one on now in its row.
   * The target is counted from the row itself, because the server's guide fixture holds
   * programs only for the hours after it was set up, so a fixed offset from the clock can
   * fall past its end.
   */
  async toProgramsPastNow(count = 2) {
    const { channel: row } = await guide.focusedChannel();
    const programs = await guide.rowPrograms(row);
    const now = Math.floor(Date.now() / 1000);
    const nowIndex = programs.findIndex(
      ({ start, length }) =>
        typeof start === 'number' &&
        typeof length === 'number' &&
        start <= now &&
        now < start + length,
    );
    if (nowIndex < 0 || nowIndex + count >= programs.length)
      // eslint-disable-next-line no-restricted-syntax -- a fail-fast that names its cause: the fixture has no program that far past now
      throw new Error(
        `the guide fixture has no program ${count} past now; run epg-fixture.sh up again`,
      );
    const target = nowIndex + count;
    await scrollFocus({
      keyPath: '#scheduleGrid.programFocused',
      target,
      forwardKey: Key.Right,
      backKey: Key.Left,
      read: getActiveVal,
      label: `the guide on the program ${count} past now`,
      timeout: 30000,
    });
    return focusedProgramStart();
  },
  /**
   * Down `times` times with nothing waited on, for a capture of rows drawn the moment they
   * arrive. The keys go unconfirmed on purpose, since a wait would let the rows settle.
   */
  async downsUnsettled(times) {
    for (let i = 0; i < times; i++) await sendKey(Key.Down);
  },
});
