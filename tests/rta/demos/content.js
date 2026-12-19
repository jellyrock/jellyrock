/**
 * A demo take always drives a public demo server, so its content comes from the
 * public demo's own list (`DEMO_CONTENT`), never from `RTA_CONFIG`, which follows
 * the configured test server.
 */
import { DEMO_CONTENT } from '../config.js';
import { findMovie } from '../lib/jellyfin.js';

export const demoHero = (session) => findMovie(session, DEMO_CONTENT.heroMovie);
