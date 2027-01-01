// Tests for the picture-size plugin.
//
// Plugin under test: scripts/bsc-plugins/picture-size.cjs
// Diagnostic codes: picture-size-read, picture-without-size, picture-one-size,
// picture-drawn-by-roku
//
// What the plugin enforces: a picture is drawn at the same size on every Roku. Each case
// below is a shape the app has, or the fault it guards against.

import { describe, it, expect } from 'vitest';
import { runPluginOnSource, runPluginOnEdits, diagnosticsByCode } from '../_helpers/run-plugin.js';
import pictureSize from '../../../../scripts/bsc-plugins/picture-size.cjs';

const component = (children, name = 'Foo', parent = 'Group') =>
  `<?xml version="1.0" encoding="utf-8"?>
<component name="${name}" extends="${parent}">
  <script type="text/brightscript" uri="pkg:/components/${name}.bs" />
  <children>
    ${children}
  </children>
</component>`;

const withCode = (children, code) => ({
  'components/Foo.xml': component(children),
  'components/Foo.bs': code,
});

/** The messages reported under `code`, for a program with the given one-size list. */
const messages = (code, files, oneSize = {}) =>
  diagnosticsByCode(
    runPluginOnSource(() => pictureSize.create(oneSize), files),
    code,
  ).map((found) => found.message);

describe('picture-size-read', () => {
  const CODE = 'picture-size-read';
  const read = `
    sub onLoaded()
      size = m.poster.bitmapWidth
    end sub`;

  it('fails a loaded size read in a component', () => {
    const found = diagnosticsByCode(
      runPluginOnSource(pictureSize, { 'components/Foo.bs': read }),
      CODE,
    );
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe(1);
    expect(found[0].message).toContain('imagePixels.loadedSize()');
  });

  it('allows it in imagePixels.bs', () => {
    expect(messages(CODE, { 'source/utils/imagePixels.bs': read })).toEqual([]);
  });

  it('allows observing the field, and a marker with a reason', () => {
    const source = `
      sub init()
        m.poster.observeField("bitmapWidth", "onLoaded")
        ' bsc-disable-next-line picture-size-read: a test
        size = m.poster.bitmapHeight
      end sub`;
    expect(messages(CODE, { 'components/Foo.bs': source })).toEqual([]);
  });
});

describe('picture-without-size', () => {
  const CODE = 'picture-without-size';
  const check = (children, code = 'sub init()\nend sub') =>
    messages(CODE, withCode(children, code));

  it('fails a Poster with no size', () => {
    expect(check('<Poster id="logo" />')).toEqual([expect.stringContaining("Poster 'logo'")]);
  });

  it('fails a Poster with only a width, or only a load limit', () => {
    expect(check('<Poster id="a" width="10" />')).toHaveLength(1);
    expect(check('<Poster id="a" loadWidth="10" loadHeight="10" />')).toHaveLength(1);
  });

  it('allows a width and height', () => {
    expect(check('<Poster id="a" width="10" height="10" uri="pkg:/images/a.png" />')).toEqual([]);
  });

  it('fails a $$RES$$ picture with no size', () => {
    expect(check('<Poster id="a" uri="pkg:/images/a_$$RES$$.png" />')).toHaveLength(1);
  });

  it('allows a size set in a loop over the Posters, and only on those it names', () => {
    const code = `
      sub init()
        m.up = m.top.findNode("up")
        m.down = m.top.findNode("down")
        m.other = m.top.findNode("other")
        for each icon in [m.up, m.down]
          icon.width = 24
          icon.height = 24
        end for
      end sub`;
    expect(check('<Poster id="up" /><Poster id="down" />', code)).toEqual([]);
    expect(check('<Poster id="other" />', code)).toHaveLength(1);
    const sizesAnother = code.replaceAll('icon.width', 'box.width');
    expect(check('<Poster id="up" />', sizesAnother)).toHaveLength(1);
  });

  it('allows a size the interface gives through an alias, when it has a value', () => {
    const files = (value) => ({
      'components/Foo.xml': component('<Poster id="line" />').replace(
        '<children>',
        `<interface>
    <field id="w" alias="line.width,box.width" ${value} />
    <field id="h" alias="box.height, line.height" ${value} />
  </interface>
  <children>`,
      ),
      'components/Foo.bs': 'sub init()\nend sub',
    });
    expect(messages(CODE, files('value="60"'))).toEqual([]);
    expect(messages(CODE, files(''))).toHaveLength(1);
  });

  it('allows a size set in the codebehind', () => {
    const code = `
      sub init()
        m.logo = m.top.findNode("logo")
      end sub
      sub onLoaded()
        m.logo.width = 10
        m.logo.height = 10
      end sub`;
    expect(check('<Poster id="logo" />', code)).toEqual([]);
    expect(check('<Poster id="other" />', code)).toHaveLength(1);
  });

  it('allows a size set with setFields, given an object or a variable', () => {
    const code = (argument) => `
      sub init()
        m.logo = m.top.findNode("logo")
      end sub
      sub onSize()
        size = { width: m.top.width, height: m.top.height }
        m.logo.setFields(${argument})
      end sub`;
    expect(check('<Poster id="logo" />', code('size'))).toEqual([]);
    expect(check('<Poster id="logo" />', code('{ width: 1, height: 1 }'))).toEqual([]);
    expect(check('<Poster id="logo" />', code('{ width: 1 }'))).toHaveLength(1);
  });

  it('allows a scale from imagePixels.ratio(), and no other scale', () => {
    const code = (scale) => `
      sub init()
        m.logo = m.top.findNode("logo")
        m.logo.scale = ${scale}
      end sub`;
    expect(check('<Poster id="logo" />', code('imagePixels.ratio(m.res)'))).toEqual([]);
    expect(check('<Poster id="logo" />', code('[0.5, 0.5]'))).toHaveLength(1);
  });

  it('checks a component that extends Poster', () => {
    const files = {
      ...withCode('<BigPoster id="a" />', 'sub init()\nend sub'),
      'components/BigPoster.xml': component('', 'BigPoster', 'Poster'),
      'components/BigPoster.bs': 'sub init()\nend sub',
    };
    expect(messages(CODE, files)).toHaveLength(1);
  });

  it('checks a Poster made in code, each function apart', () => {
    const files = {
      'components/Foo.bs': `
        sub sized()
          poster = createObject("roSGNode", "Poster")
          poster.width = 10
          poster.height = 10
        end sub
        sub unsized()
          poster = createObject("roSGNode", "Poster")
          poster.uri = m.top.url
        end sub
        sub child()
          icon = m.holder.createChild("Poster")
        end sub
        sub unnamed()
          m.top.appendChild(createObject("roSGNode", "Poster"))
        end sub`,
    };
    expect(messages(CODE, files)).toHaveLength(3);
  });

  it('honors a marker in an XML comment on the line above', () => {
    expect(
      check(`<!-- ' bsc-disable-next-line picture-without-size: never drawn -->
    <Poster id="a" visible="false" />`),
    ).toEqual([]);
  });

  it('clears the finding when the other file fixes it', () => {
    const [before, after] = runPluginOnEdits(pictureSize, [
      withCode('<Poster id="a" />', 'sub init()\nend sub'),
      {
        'components/Foo.bs': `
          sub init()
            a = m.top.findNode("a")
            a.width = 1
            a.height = 1
          end sub`,
      },
    ]);
    expect(diagnosticsByCode(before, CODE)).toHaveLength(1);
    expect(diagnosticsByCode(after, CODE)).toEqual([]);
  });
});

describe('picture-one-size', () => {
  const CODE = 'picture-one-size';
  const images = (...paths) => Object.fromEntries(paths.map((path) => [path, '']));

  it('fails an image with one size, and one missing its pair', () => {
    const found = messages(CODE, images('images/a.png', 'images/b_fhd.png', 'images/c_hd.9.png'));
    expect(found).toEqual([
      expect.stringContaining("'images/a.png'"),
      expect.stringContaining("'images/b_fhd.png'"),
      expect.stringContaining("'images/c_hd.9.png'"),
    ]);
  });

  it('allows a pair, a pair with an _sd file, and a listed picture', () => {
    const files = images(
      'images/a_hd.9.png',
      'images/a_fhd.9.png',
      'images/s_sd.png',
      'images/s_hd.png',
      'images/s_fhd.png',
      'images/one.png',
    );
    expect(messages(CODE, files, { 'images/one.png': 'a reason' })).toEqual([]);
  });

  it('fails a list entry whose picture is gone or has two sizes', () => {
    const files = images('images/a_hd.png', 'images/a_fhd.png');
    const list = { 'images/gone.png': 'a reason', 'images/a_hd.png': 'a reason' };
    expect(messages(CODE, files, list)).toEqual([
      expect.stringContaining("'images/gone.png'"),
      expect.stringContaining("'images/a_hd.png'"),
    ]);
  });

  it('fails code and XML that name one file of a pair', () => {
    const files = withCode(
      '<Poster id="a" width="1" height="1" uri="pkg:/images/a_fhd.png" />',
      `
      sub init()
        m.a = "pkg:/images/icons/play_hd.png"
        m.b = "pkg:/images/icons/play_$$RES$$.png"
      end sub`,
    );
    expect(messages(CODE, files)).toHaveLength(2);
  });
});

describe('picture-drawn-by-roku', () => {
  const CODE = 'picture-drawn-by-roku';
  const check = (body) => messages(CODE, { 'components/Foo.bs': `sub load()\n${body}\nend sub` });

  it('fails a server picture, however the field is written', () => {
    expect(check('node.hdSmallIconUrl = ImageURL(id)')).toHaveLength(1);
    expect(check('node.setField("focusBitmapUri", url)')).toHaveLength(1);
    expect(check('node.update({ HDPosterUrl: url })')).toHaveLength(1);
    expect(check('node.hdSmallIconUrl = `${server}/a.png`')).toHaveLength(1);
  });

  it("allows the app's own picture, and clearing the field", () => {
    expect(check('node.hdSmallIconUrl = "pkg:/images/icons/dot_$$RES$$.png"')).toEqual([]);
    expect(check('node.focusBitmapUri = "pkg:/images/" + name')).toEqual([]);
    expect(check('node.focusBitmapUri = `pkg:/images/${name}.png`')).toEqual([]);
    expect(check('node.hdSmallIconUrl = ""')).toEqual([]);
    expect(check('node.hdSmallIconUrl = invalid')).toEqual([]);
  });

  it('allows a picture asked for in screen pixels', () => {
    expect(
      check('size = imagePixels.fromUnits(60, 1.0)\nnode.hdSmallIconUrl = ImageURL(id, size)'),
    ).toEqual([]);
  });

  it("leaves a Poster's own uri alone", () => {
    expect(check('m.poster.uri = url')).toEqual([]);
  });
});
