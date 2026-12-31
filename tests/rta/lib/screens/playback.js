import { ecp } from 'roku-test-automation';

export function cast(itemId) {
  return ecp.sendInput({ params: { contentId: `id=${itemId}|action=play` } });
}

/** Send a voice transport command such as `next` or `shuffle`, as Roku's own voice remote does. */
export function say(command) {
  return ecp.sendInput({ params: { type: 'transport', command, id: 'rta' } });
}

/** Seconds in the `m:ss` or `h:mm:ss` text a player shows, `NaN` for anything else. */
export function toSeconds(text) {
  if (typeof text !== 'string' || !/^\d+(:\d{2}){1,2}$/.test(text)) return NaN;
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}
