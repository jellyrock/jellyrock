/**
 * scripts/pr-pictures-status.js: show on a pull request whether its pictures are answered for:
 * `node scripts/pr-pictures-status.js <number>`. `.github/workflows/pr-pictures.yml` runs it on
 * every push, so an agent or person who never ran a pictures command still leaves a visible
 * "Not answered". It reads the pull request through the API and never runs its code.
 */
import { refreshStatus } from './lib/pr-pictures-github.js';

const number = Number(process.argv[2]);
if (!Number.isInteger(number) || number < 1) {
  console.error('Usage: node scripts/pr-pictures-status.js <pull request number>');
  process.exit(1);
}
const status = refreshStatus(number);
console.log(status ? `${status.state}: ${status.description}` : 'No pictures question to answer');
