// Prints the gallery screen names as JSON. The screen registry has a top-level await,
// so CommonJS callers run this script instead of requiring it.
import { SCREENS } from '../../tests/rta/screens.js';
import { galleryScreens } from './screenshot-gallery.js';

console.log(JSON.stringify(galleryScreens(SCREENS).map((s) => s.name)));
