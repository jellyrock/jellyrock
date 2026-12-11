import { ecp } from 'roku-test-automation';

export function cast(itemId) {
  return ecp.sendInput({ params: { contentId: `id=${itemId}|action=play` } });
}
