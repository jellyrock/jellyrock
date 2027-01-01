/**
 * BrighterScript plugin: a picture is drawn at the right size on every Roku.
 *
 * An image file is measured in screen pixels and the layout in 1080p units. On a Roku that
 * draws at 720p, a picture with no size set is drawn 1.5 times too big, and its `bitmapWidth`
 * reads 1.5 times the file's own. It looks right at 1080p, so nobody who tests there sees it.
 * A `$$RES$$` picture is right everywhere, because its 720p file is smaller.
 *
 * The four codes:
 *  - `picture-size-read`: `bitmapWidth` or `bitmapHeight` read outside
 *    `source/utils/imagePixels.bs`. Call `imagePixels.loadedSize()`.
 *  - `picture-without-size`: a Poster that never gets both a width and a height. Roku says to
 *    set both, so the layout is right before the picture loads. The one other way is a `scale`
 *    from `imagePixels.ratio()`, for a server picture whose shape is not known. `loadWidth` and
 *    `loadHeight` don't count: they only shrink a picture that is larger.
 *  - `picture-one-size`: a file in `images/` without an `_hd` and an `_fhd` version that
 *    ONE_SIZE_PICTURES does not list, a list entry that no longer applies, or code that names
 *    one file of a pair instead of `$$RES$$`.
 *  - `picture-drawn-by-roku`: a picture that is not the app's own, given to a field of a node
 *    Roku draws itself (a list's `focusBitmapUri`, the guide's `hdSmallIconUrl`). Such a node
 *    takes no size, so the picture must be asked for in screen pixels: the function has to
 *    call `imagePixels.fromUnits()`.
 *
 * What it cannot see: a Poster sized in another component's file, and whether the size is the
 * right one.
 *
 * Escape hatch: `' bsc-disable-line <code>` or `' bsc-disable-next-line <code>`, with the
 * reason after it. In XML, put the marker in a comment on the line above the element.
 */
'use strict';

const brighterscript = require('brighterscript');
const {
  createProgramRule,
  findCodebehind,
  referenceText,
  stringLiteralValue,
} = require('../lib/bsc-rule.cjs');

const SHARED_FILE = 'source/utils/imagePixels.bs';
const LOADED_SIZE_FIELDS = new Set(['bitmapwidth', 'bitmapheight']);
const IMAGE_FILE = /^images\/.*\.(?:png|jpe?g|webp|gif)$/i;
const ONE_OF_A_PAIR = /^(.*_)(sd|hd|fhd)((?:\.9)?\.\w+)$/i;

// The picture fields of Roku's own nodes and of the ContentNodes they read, from the SceneGraph
// reference (rokudev/dev-doc, branch v2.0, read 2027-01-01). A Poster's `uri` is not one.
const ROKU_DRAWN_FIELD =
  /^(?:[a-z]*bitmapuri|(?:sd|hd|fhd)[a-z]*url|maskuri|(?:focused)?(?:un)?checkediconuri|focusediconuri|(?:left|right)?divideruri|graphicuri)$/;

const STRETCHED = 'A color ramp, stretched to the size its Poster is given.';
const INVISIBLE = 'Transparent, so its size is never seen.';

// Pictures for which one file is right on every Roku, each with the reason.
const ONE_SIZE_PICTURES = {
  'images/1px-transparent.png': INVISIBLE,
  'images/transparent-16x9.png': INVISIBLE,
  'images/gradients/fade-h.png': STRETCHED,
  'images/gradients/fade-h180.png': STRETCHED,
  'images/gradients/fade-v.png': STRETCHED,
  'images/gradients/fade-v180.png': STRETCHED,
  'images/backgroundmask.png': "The guide's picture mask, drawn at its maskGroup's maskSize.",
  'images/branding/logo.png': 'Only drawn in Posters with a width and height.',
  'images/branding/logo-icon120.jpg': 'Only drawn in the server list, whose Poster has a size.',
  'images/media_type_icons/live_tv_white.png': 'Only drawn in a Poster with a width and height.',
};

const isOurs = (file) => !/(?:^|\/)roku_modules\//.test(destPath(file));

function destPath(file) {
  return (file.destPath ?? '').replace(/\\/g, '/');
}

function walk(node, visitors) {
  node.walk(brighterscript.createVisitor(visitors), {
    walkMode: brighterscript.WalkMode.visitAllRecursive,
  });
}

function literal(expression) {
  if (!brighterscript.isLiteralExpression(expression)) return null;
  return stringLiteralValue(expression.tokens?.value?.text);
}

/** The text a string expression starts with, or null when it starts with a value. */
function leadingText(expression) {
  let first = expression;
  while (brighterscript.isBinaryExpression(first)) first = first.left;
  if (brighterscript.isTemplateStringExpression(first)) {
    return first.quasis?.[0]?.expressions?.[0]?.tokens?.value?.text ?? null;
  }
  return literal(first);
}

/** True when `node` contains a call of `imagePixels.<name>()`. */
function callsImagePixels(node, name) {
  let found = false;
  walk(node, {
    CallExpression: (call) => {
      if (referenceText(call.callee)?.toLowerCase() === `imagepixels.${name}`) found = true;
    },
  });
  return found;
}

function calledName(call) {
  return call.callee?.tokens?.name?.text?.toLowerCase();
}

/** `Poster` and every component that extends it, lowercased. */
function posterNames(xmlFiles) {
  const names = new Set(['poster']);
  for (let before = 0; before !== names.size;) {
    before = names.size;
    for (const file of xmlFiles) {
      if (names.has(file.parentComponentName?.text?.toLowerCase())) {
        names.add(file.componentName?.text?.toLowerCase());
      }
    }
  }
  return names;
}

/** The node type a `createObject("roSGNode", …)` or `createChild(…)` call makes, lowercased. */
function createdType(call) {
  const name = calledName(call);
  if (name === 'createchild') return literal(call.args[0])?.toLowerCase();
  if (name === 'createobject' && literal(call.args[0])?.toLowerCase() === 'rosgnode') {
    return literal(call.args[1])?.toLowerCase();
  }
  return undefined;
}

/**
 * What one code file does to the nodes it names.
 *
 * `usesOf(reference, func)` gives the fields written on a node, and `ids` maps each
 * reference that came from `findNode("id")` to that id. A local variable is kept apart per
 * function, and an `m.` reference is shared by the file.
 */
function readCode(file, posters) {
  const uses = new Map();
  const ids = [];
  const created = [];
  const aaLiterals = new Map();

  const keyOf = (reference, func) => {
    const text = reference.toLowerCase();
    return text.startsWith('m.') ? text : `${func?.location?.range?.start?.line ?? -1}:${text}`;
  };
  const usesOf = (key) => {
    if (!uses.has(key)) uses.set(key, { fields: new Set(), scaled: false });
    return uses.get(key);
  };
  const functionOf = (node) => node.findAncestor(brighterscript.isFunctionExpression);

  const write = (key, field, value) => {
    const use = usesOf(key);
    const name = field.toLowerCase();
    use.fields.add(name);
    if (name === 'scale' && callsImagePixels(value.parent ?? value, 'ratio')) use.scaled = true;
  };
  const assign = (reference, value, node) => {
    const key = keyOf(reference, functionOf(node));
    if (brighterscript.isAALiteralExpression(value)) aaLiterals.set(key, value);
    if (!brighterscript.isCallExpression(value)) return;
    if (calledName(value) === 'findnode') {
      const id = literal(value.args[0]);
      if (id) ids.push({ key, id: id.toLowerCase() });
    } else if (posters.has(createdType(value))) {
      created.push({ key, call: value });
    }
  };

  const setFieldsCalls = [];
  const createdCalls = [];
  walk(file.parser.ast, {
    AssignmentStatement: (statement) =>
      assign(statement.tokens.name.text, statement.value, statement),
    DottedSetStatement: (statement) => {
      const owner = referenceText(statement.obj);
      if (!owner) return;
      write(keyOf(owner, functionOf(statement)), statement.tokens.name.text, statement.value);
      assign(`${owner}.${statement.tokens.name.text}`, statement.value, statement);
    },
    CallExpression: (call) => {
      if (posters.has(createdType(call))) createdCalls.push(call);
      if (calledName(call) !== 'setfields' && calledName(call) !== 'update') return;
      const owner = referenceText(call.callee.obj);
      if (owner) setFieldsCalls.push({ owner, call });
    },
    // `for each icon in [m.up, m.down]`: what the body writes on `icon`, it writes on each
    ForEachStatement: (loop) => {
      if (!brighterscript.isArrayLiteralExpression(loop.target)) return;
      const item = loop.tokens.item.text.toLowerCase();
      const owners = loop.target.elements.map(referenceText).filter(Boolean);
      walk(loop.body, {
        DottedSetStatement: (statement) => {
          if (referenceText(statement.obj)?.toLowerCase() !== item) return;
          for (const owner of owners) {
            write(keyOf(owner, functionOf(loop)), statement.tokens.name.text, statement.value);
          }
        },
      });
    },
  });

  for (const { owner, call } of setFieldsCalls) {
    const func = functionOf(call);
    const argument = call.args[0];
    const name = referenceText(argument);
    const fields = name ? aaLiterals.get(keyOf(name, func)) : argument;
    if (!brighterscript.isAALiteralExpression(fields)) continue;
    for (const member of fields.elements) {
      const field = member.tokens?.key?.text?.replace(/"/g, '');
      if (field) write(keyOf(owner, func), field, member.value);
    }
  }

  const kept = new Set(created.map((entry) => entry.call));
  for (const call of createdCalls) if (!kept.has(call)) created.push({ key: null, call });
  return { usesOf, ids, created };
}

/** True when a Poster with these uses is drawn at the same size on every Roku. */
function hasSize({ fields, scaled }) {
  return scaled || (fields.has('width') && fields.has('height'));
}

/** The node fields an interface gives a value through `alias="a.width,b.width"`, lowercased. */
function aliasedFields(xmlFile) {
  const targets = new Set();
  for (const field of xmlFile.ast?.componentElement?.interfaceElement?.fields ?? []) {
    if (!field.getAttributeValue('value')) continue;
    for (const target of (field.getAttributeValue('alias') ?? '').split(',')) {
      targets.add(target.trim().toLowerCase());
    }
  }
  return targets;
}

function checkCode({ file, code, report }) {
  const isShared = destPath(file) === SHARED_FILE;

  const checkRokuDrawn = (field, value, at) => {
    if (!field || !ROKU_DRAWN_FIELD.test(field.toLowerCase())) return;
    if (brighterscript.isLiteralExpression(value) && literal(value) === null) return; // invalid
    if (literal(value) === '' || leadingText(value)?.startsWith('pkg:/')) return;
    const func = at.findAncestor(brighterscript.isFunctionExpression);
    if (func && callsImagePixels(func, 'fromunits')) return;
    report({
      code: 'picture-drawn-by-roku',
      message: `Roku draws '${field}' itself, at the picture's own size, so a picture that is not the app's comes out 1.5 times too big at 720p. Ask the server for it in screen pixels, with imagePixels.fromUnits() in this function.`,
      location: at.location,
      file,
    });
  };

  walk(file.parser.ast, {
    DottedGetExpression: (get) => {
      const field = get.tokens.name.text;
      if (isShared || !LOADED_SIZE_FIELDS.has(field.toLowerCase())) return;
      report({
        code: 'picture-size-read',
        message: `'${field}' is in layout units, not the file's pixels, so at 720p it reads 1.5 times too big for a server picture. Call imagePixels.loadedSize() instead.`,
        location: get.location,
        file,
      });
    },
    DottedSetStatement: (statement) =>
      checkRokuDrawn(statement.tokens.name.text, statement.value, statement),
    AAMemberExpression: (member) =>
      checkRokuDrawn(member.tokens?.key?.text?.replace(/"/g, ''), member.value, member),
    CallExpression: (call) => {
      if (calledName(call) === 'setfield')
        checkRokuDrawn(literal(call.args[0]), call.args[1], call);
    },
    LiteralExpression: (expression) =>
      checkNamesPair({ text: literal(expression), location: expression.location, file, report }),
  });

  for (const { key, call } of code.created) {
    if (key && hasSize(code.usesOf(key))) continue;
    report({
      code: 'picture-without-size',
      message:
        'This Poster is created with no width and height, so at 720p its picture is drawn 1.5 times too big. Keep it in a variable and set both in this function.',
      location: call.location,
      file,
    });
  }
}

function checkNamesPair({ text, location, file, report }) {
  if (!text?.startsWith('pkg:/images/') || !ONE_OF_A_PAIR.test(text)) return;
  report({
    code: 'picture-one-size',
    message: `'${text}' is the file for one screen size. Write $$RES$$ in place of its ending, so each Roku loads its own.`,
    location,
    file,
  });
}

function checkComponent({ xmlFile, code, posters, report }) {
  const aliased = aliasedFields(xmlFile);

  const visit = (element) => {
    for (const attribute of element.attributes ?? []) {
      checkNamesPair({
        text: attribute.value,
        location: attribute.location ?? element.location,
        file: xmlFile,
        report,
      });
    }
    if (posters.has(element.tokens?.startTagName?.text?.toLowerCase())) checkPoster(element);
    for (const child of element.elements ?? []) visit(child);
  };

  const checkPoster = (element) => {
    const attribute = (name) => element.getAttributeValue(name);
    const use = { fields: new Set(), scaled: false };
    const id = attribute('id')?.toLowerCase();
    for (const name of ['width', 'height']) {
      if (attribute(name) || aliased.has(`${id}.${name}`)) use.fields.add(name);
    }
    for (const entry of code?.ids ?? []) {
      if (entry.id !== id) continue;
      const inCode = code.usesOf(entry.key);
      for (const field of inCode.fields) use.fields.add(field);
      use.scaled ||= inCode.scaled;
    }
    if (hasSize(use)) return;
    report({
      code: 'picture-without-size',
      message: `Poster '${attribute('id') ?? ''}' never gets both a width and a height, so at 720p its picture is drawn 1.5 times too big. Set both here or in the codebehind.`,
      location: element.location,
      file: xmlFile,
    });
  };

  const children = xmlFile.ast?.componentElement?.childrenElement;
  if (children) visit(children);
}

function checkImages({ files, pluginFile, report, oneSize }) {
  const images = files.filter((file) => IMAGE_FILE.test(destPath(file)));
  const paths = new Set(images.map(destPath));
  const start = brighterscript.util.createRange(0, 0, 0, 0);
  const fail = (srcPath, message) =>
    report({
      code: 'picture-one-size',
      message,
      location: { uri: brighterscript.util.pathToUri(srcPath), range: start },
    });

  const isPaired = (path) => {
    const match = ONE_OF_A_PAIR.exec(path);
    return (
      match !== null && ['hd', 'fhd'].every((size) => paths.has(`${match[1]}${size}${match[3]}`))
    );
  };

  for (const image of images) {
    const path = destPath(image);
    if (isPaired(path) || Object.hasOwn(oneSize, path)) continue;
    fail(
      image.srcPath,
      `'${path}' has one size. Add an _hd and an _fhd file (npm run icons:build makes both from an SVG), or list it in ONE_SIZE_PICTURES in scripts/bsc-plugins/picture-size.cjs with the reason one file is right.`,
    );
  }

  // A program with no images is a test's: the app always has them.
  if (images.length === 0) return;
  for (const path of Object.keys(oneSize)) {
    if (paths.has(path) && !isPaired(path)) continue;
    fail(
      pluginFile,
      `ONE_SIZE_PICTURES lists '${path}', which is gone or has two sizes now. Delete its entry.`,
    );
  }
}

/** @param {Record<string, string>} [oneSize] The list of one-size pictures, for a test. */
function create(oneSize = ONE_SIZE_PICTURES) {
  return createProgramRule({
    name: 'jellyrock-picture-size',
    analyze({ program, report }) {
      const files = Object.values(program.files).filter(isOurs);
      const xmlFiles = files.filter((file) => brighterscript.isXmlFile(file));
      const posters = posterNames(xmlFiles);
      const codeOf = new Map();
      for (const file of files) {
        if (!brighterscript.isBrsFile(file)) continue;
        const code = readCode(file, posters);
        codeOf.set(file, code);
        checkCode({ file, code, report });
      }
      for (const xmlFile of xmlFiles) {
        const code = codeOf.get(findCodebehind(program, xmlFile));
        checkComponent({ xmlFile, code, posters, report });
      }
      checkImages({ files, pluginFile: __filename, report, oneSize });
    },
  });
}

module.exports = () => create();
module.exports.create = create;
