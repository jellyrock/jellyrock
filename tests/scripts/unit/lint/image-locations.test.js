// Tests for scripts/lint/image-locations.cjs: which tracked paths count as misplaced images.

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const { misplacedImages } = createRequire(import.meta.url)(
  '../../../../scripts/lint/image-locations.cjs',
);

describe('misplacedImages', () => {
  it('allows an image in an allowed folder', () => {
    expect(misplacedImages(['images/branding/logo.png', 'resources/store.jpg'])).toEqual([]);
    expect(misplacedImages(['docs/dev/images/flow.svg'])).toEqual([]);
  });

  it('flags a .webp outside the allowed folders', () => {
    expect(misplacedImages(['docs/shots/home.webp'])).toEqual(['docs/shots/home.webp']);
  });

  it('flags an uppercase extension', () => {
    expect(misplacedImages(['docs/x.PNG'])).toEqual(['docs/x.PNG']);
  });

  it('ignores a file that is not an image', () => {
    expect(misplacedImages(['docs/readme.md', 'source/main.bs'])).toEqual([]);
  });

  it('flags a folder that only shares a prefix with an allowed one', () => {
    expect(misplacedImages(['docs/dev/images-old/x.png'])).toEqual(['docs/dev/images-old/x.png']);
  });
});
