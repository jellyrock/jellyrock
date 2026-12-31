/**
 * Take the device lock, waiting while another run holds it. A lock refused for any other reason
 * (no network, no sign-in) throws at once, since waiting would not change it.
 */

/** The minutes `--wait` asks for: none without it, two hours when it is bare. */
export function waitMinutes(value) {
  if (value === undefined) return 0;
  if (value === true) return 120;
  if (!/^\d+$/.test(value)) throw new Error(`--wait takes whole minutes, not "${value}"`);
  return Number(value);
}

/** The device lock refuses a busy device with "The Roku at <host> is in use by ...". */
const isBusy = (error) => String(error?.message).includes('is in use by');

/**
 * @param {() => Promise<object>} acquire takes the lock, or throws
 * @param {{ minutes: number, everyMs?: number, sleep: (ms: number) => Promise<void>,
 *   now?: () => number, log?: (line: string) => void }} options `minutes: 0` never waits
 */
export async function waitForLock(
  acquire,
  { minutes, everyMs = 20_000, sleep, now = Date.now, log = console.log },
) {
  const giveUpAt = now() + minutes * 60_000;
  let said = false;
  for (;;) {
    try {
      return await acquire();
    } catch (error) {
      if (!isBusy(error) || now() + everyMs > giveUpAt) throw error;
      if (!said) log(`${error.message.split('\n')[0]} Waiting up to ${minutes} minutes for it ...`);
      said = true;
      await sleep(everyMs);
    }
  }
}
