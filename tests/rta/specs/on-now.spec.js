/**
 * Home's On Now row lists one program for each channel with a program on, and a program with no
 * picture of its own has its channel's logo, there and in the row on its page.
 *
 * A program can end between the server's answer and the app's, so the row is checked by channel,
 * which holds through the change. The cases skip on a server with nothing on now, as the demo
 * server is.
 */
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { RTA_CONFIG } from '../config.js';
import { expectChannelLogos, LOGO_FIELDS } from '../lib/channel-logos.js';
import { authenticate, channelLogos, getJson, tokenHeader } from '../lib/jellyfin.js';
import { home, itemDetails } from '../lib/screens/index.js';
import { Key, press, read, see } from '../lib/verbs.js';

const LOCALE = RTA_CONFIG.languages[0];
const ROW = 'livetv';
const CHANNEL_ROW = 'More on this Channel';

let session;
let logos;
let airing; // the channels with a program on now

beforeAll(async () => {
  session = await authenticate(RTA_CONFIG.server);
  logos = await channelLogos(session);
  const { Items } = await getJson(
    `${session.serverUrl}/LiveTv/Programs?userId=${session.userId}&isAiring=true`,
    tokenHeader(session.token),
  );
  airing = [...new Set(Items.map(({ ChannelId }) => ChannelId))];
});

beforeEach((testCtx) => {
  if (!airing.length) testCtx.skip('the server has no program on now');
});

/** Home with its On Now row loaded; returns the row's index. */
async function openOnNow() {
  await home.arrive({ session, locale: LOCALE, label: 'on-now' });
  const { rows } = await see(
    home.rows((snap) => home.row(snap, ROW)?.firstType === 'Program', 'On Now on Home'),
    { timeout: 20000 },
  );
  return rows.findIndex(({ sectionId }) => sectionId === ROW);
}

it('On Now lists the channels with a program on, each program with a picture', async () => {
  const tiles = await home.rowTiles(await openOnNow(), LOGO_FIELDS);
  const { limit } = await read({ limit: 'user.settings.uiHomeRowLimit' }, { from: 'global' });
  expect(limit, "the row's limit").toBeGreaterThan(0);

  const shown = tiles.map(({ channelId }) => channelId);
  expect(shown.length, 'one tile a channel, up to the limit').toBe(Math.min(airing.length, limit));
  expect(airing).toEqual(expect.arrayContaining(shown));
  expectChannelLogos(tiles, logos);
});

it("a program's page lists more on its channel, each program with a picture", async () => {
  await home.focusRow(await openOnNow(), ROW);
  await press(Key.Ok, { causes: itemDetails.shown, timeout: 15000, label: "the program's page" });
  await itemDetails.settled();
  await see(itemDetails.hasRows, { timeout: 20000, label: "the page's rows" });

  const { title } = await read({ title: '#extrasGrid.content.0.title' });
  expect(title).toBe(CHANNEL_ROW);
  expectChannelLogos(await itemDetails.rowTiles(0, LOGO_FIELDS), logos);
});
