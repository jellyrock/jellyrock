/**
 * A library's grid. A spec arrives with `arrive()`, which navigates Home to the library of a
 * collection type and lands focus on a tile. The grid has no readiness ledger, so readiness is
 * its own `loadState`, read by `waitGridLoaded()`.
 */
import { navLibraryByType, waitGridLoaded } from '../nav.js';
import { focusIn } from '../verbs.js';

export const libraryGrid = Object.freeze({
  arrive: ({ collectionType, libraryId }) => navLibraryByType(collectionType, libraryId),
  settled: ({ label } = {}) => waitGridLoaded(label ?? 'library grid loaded'),
  focused: focusIn('#itemGrid'),
});
