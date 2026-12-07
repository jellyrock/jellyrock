/**
 * Readiness of the user-select screen, for the screenshot and the functional specs.
 *
 * The row's content fills first; the tile images, the buttons and the splashscreen backdrop
 * paint after it. A RowList's cells are not addressable by scene keyPath, so the tiles come from
 * a node census with `includeArrayGridChildren` and are read through their stored refs.
 */
import { odc } from 'roku-test-automation';
import { getActiveVals, getVals } from './steps.js';

/**
 * The pure decision. The backdrop is expected only when the app put a uri on its fader
 * (`UserSelect.applySplashscreen` through `JRScene.setBackgroundImage`); it is then ready once
 * the poster behind it has loaded and its fade-in (`BackdropFader`) has finished.
 *
 * Every user tile's `#profileImage` Poster always has a uri (the user's image or the person
 * placeholder, `UserItem.onItemContentChanged`), so a tile is painted when it has one and its
 * `loadStatus` is `ready`, and the screen has one tile per user.
 *
 * @param {{rowCount?: number, tiles?: {uri?: string, loadStatus?: string}[], manualVisible?: boolean, quickVisible?: boolean, buttonCount?: number,
 *   backdrop?: {uri?: string, loadStatus?: string, opacity?: number}}} s
 */
export function userSelectReady(s) {
  const tileList = s.tiles ?? [];
  const tiles =
    typeof s.rowCount === 'number' &&
    s.rowCount > 0 &&
    tileList.length === s.rowCount &&
    tileList.every(
      (t) => typeof t.uri === 'string' && t.uri.length > 0 && t.loadStatus === 'ready',
    );
  // `UserSelect.removeQuickConnectButton` takes the button out when the server disables it.
  const quick = s.quickVisible === true || (s.quickVisible === undefined && s.buttonCount === 1);
  const buttons = s.manualVisible === true && quick;
  const expected = typeof s.backdrop?.uri === 'string' && s.backdrop.uri.length > 0;
  const backdrop = !expected || (s.backdrop.loadStatus === 'ready' && s.backdrop.opacity >= 1);
  return { ready: tiles && buttons && backdrop, tiles, buttons, backdrop, expected };
}

/**
 * One census, then one batch read for the tiles' refs. The census walks the whole scene with the
 * RowList cells included, which costs hundreds of milliseconds, so `assertUserSelect` polls this
 * at 500 ms rather than 250 ms.
 */
async function readTiles() {
  const census = await odc.storeNodeReferences({
    nodeRefKey: 'userSelectTiles',
    includeArrayGridChildren: true,
  });
  const refs = (census?.flatTree ?? []).filter(
    (n) => n.id === 'profileImage' && n.subtype === 'Poster' && n.ref >= 0,
  );
  if (!refs.length) return [];
  const requests = Object.fromEntries(
    refs.flatMap((n, i) =>
      ['uri', 'loadStatus'].map((f) => [
        `${f}${i}`,
        { base: 'nodeRef', nodeRefKey: 'userSelectTiles', keyPath: `${n.ref}.${f}` },
      ]),
    ),
  );
  const { results } = await odc.getValues({ requests });
  return refs.map((_, i) => ({
    uri: results?.[`uri${i}`]?.value,
    loadStatus: results?.[`loadStatus${i}`]?.value,
  }));
}

/** Read the screen in one batch per base (the screen is the active view; the fader is in the scene). */
export async function readUserSelect() {
  const [rowCount, manualVisible, quickVisible, buttonCount] = await getActiveVals([
    '#userRow.content.0.getChildCount()', // the users: the content's first row's items
    '#manualLoginButton.visible',
    '#quickConnect.visible',
    '#buttons.getChildCount()',
  ]);
  const [uri, loadStatus, opacity] = await getVals([
    '#imageFader.uri',
    '#imageFader.#background.loadStatus',
    '#imageFader.#background.opacity',
  ]);
  return userSelectReady({
    rowCount,
    tiles: await readTiles(),
    manualVisible,
    quickVisible,
    buttonCount,
    backdrop: { uri, loadStatus, opacity },
  });
}
