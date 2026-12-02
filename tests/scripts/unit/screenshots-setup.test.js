import { describe, expect, it } from 'vitest';
import { setupAction } from '../../../scripts/lib/screenshot-gallery.js';

describe('setupAction', () => {
  it('leaves a working setup alone', () => {
    expect(setupAction({ keySet: true, folder: 'other' })).toBe('already');
  });

  it('clones when the default folder is missing', () => {
    expect(setupAction({ keySet: false, folder: 'missing' })).toBe('clone');
  });

  it('only sets the key when the default folder is already the clone', () => {
    expect(setupAction({ keySet: false, folder: 'clone' })).toBe('set-key');
  });

  it('refuses a default folder that is something else', () => {
    expect(setupAction({ keySet: false, folder: 'other' })).toBe('blocked');
  });
});
