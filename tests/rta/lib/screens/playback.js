import { ecp } from 'roku-test-automation';

export function cast(itemId) {
  return ecp.sendInput({ params: { contentId: `id=${itemId}|action=play` } });
}

/** Send a voice transport command such as `next` or `shuffle`, as Roku's own voice remote does. */
export function say(command) {
  return ecp.sendInput({ params: { type: 'transport', command, id: 'rta' } });
}
