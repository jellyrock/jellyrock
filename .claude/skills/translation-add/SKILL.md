---
name: translation-add
description: "Add a new user-visible string to JellyRock's translations: pick the key prefix, add it to locale/custom/en_US.json in sorted order, handle plurals (Zero/One/Many keys) and indexed placeholders, add ISO 639-2 aliases for a Language key, use it in BrighterScript, look for an existing translation in another Jellyfin client, then run the translation lints. Use when code shows the user new text. Not for developer-only text (debug logs, agent-only errors), protocol constants (paths, identifiers, API field names), or rewording an existing translation, which translators own in Weblate."
model: sonnet
effort: medium
---

# /translation-add: a guided workflow

A run adds one key (or a plural's three) to `locale/custom/en_US.json` and the code that uses it, following [`locale/CLAUDE.md`](../../../locale/CLAUDE.md) and [`docs/dev/translations.md`](../../../docs/dev/translations.md). English is the source of truth: every push to `main` sends it to Weblate, and translations come back at release prep.

**Watch for:** use the key in code, as [Use the key in BrighterScript](#use-the-key-in-brighterscript) does, before running `npm run update-translations` or pushing. Fix mode removes every `en_US.json` key the code doesn't use, and the pre-push hook runs it whenever a `.bs` or `locale/` file changed, so a key added but not yet used is deleted.

## Pick the key prefix

Keys are PascalCase and start with a prefix that says what kind of text they hold. The prefixes and an example of each are in [`docs/dev/translations.md`](../../../docs/dev/translations.md#key-names). No lint checks the prefix, so pick it by what the string is on screen. If none fits, pick the closest; a new prefix needs a recorded decision first.

## Add the key to `en_US.json`, sorted

Edit [`locale/custom/en_US.json`](../../../locale/custom/en_US.json) and put the key in sorted order; `npm run lint:translations` fails on an unsorted file. The lint sorts by character code, so capitals come before lowercase (`LabelTrackCount` before `LabelTracks`). A button label is Title Case, everything else sentence case (`locale/CLAUDE.md`). For a single key:

```json
"ButtonSaveChanges": "Save Changes",
```

Match the surrounding entries' indentation and quoting, and don't reformat the file. Edit no other `locale/custom/<locale>.json` by hand: translators own the wording in Weblate, and the only other writers are `translations:seed` and release prep's merge.

## Add plural keys, if the string has a count

JellyRock uses a zero/one/many model, three keys per phrase. These are the existing episode keys, whose Title Case values predate the casing rule; a new count phrase is sentence case:

```json
"LabelEpisodeCountZero": "No episodes",
"LabelEpisodeCountOne": "1 Episode",
"LabelEpisodeCountMany": "{0} Episodes",
```

Languages with more plural forms (Polish, Russian, Arabic) read this approximately; full Unicode CLDR plural support is a known limitation. Don't add `Few`, `Two` or other variants without a recorded decision that changes the rule for the whole project.

In BrighterScript, call `translatePlural(translationKeys.LabelEpisodeCount, count, [stri(count).trim()])`. Pass the base key, with no suffix: `translatePlural` picks the variant. `npm run lint:translations` fails when one of the three keys is missing.

## Add placeholders, if the string has values

Use indexed placeholders: `{0}`, `{1}`, `{2}`. Every locale file keeps the same placeholders as `en_US.json`, and `npm run lint:translations` fails on a missing or extra one.

```json
"MessageCouldNotReachServer": "Couldn't reach '{0}'.",
```

In BrighterScript: `translate(translationKeys.MessageCouldNotReachServer, [serverUrl])`.

## Add the ISO 639-2 aliases, for a `Language*` key

A new `LanguageX` key also needs its 3-letter ISO 639-2 codes in the alias map in [`source/utils/languages.bs`](../../../source/utils/languages.bs). Without them, tracks that ffmpeg tags with the 3-letter code show the English name in every UI locale. `npm run lint:language-coverage` fails when an alias is missing.

## Use the key in BrighterScript

The translation-keys BSC plugin ([`scripts/bsc-plugins/translation-keys.cjs`](../../../scripts/bsc-plugins/translation-keys.cjs)) watches `en_US.json` and regenerates the `translationKeys` constants live, so the new key is available as soon as you save.

```brightscript
m.label.text = translate(translationKeys.ButtonSaveChanges)
```

`translate()` and `translatePlural()` live in [`source/utils/translate.bs`](../../../source/utils/translate.bs).

## Look for an existing translation in another Jellyfin client

Another Jellyfin client's community has often translated the same string already. Check before the key ships untranslated in every locale. `suggest` reads the key from `en_US.json`, so save it there first, and run it once per key (each of a plural's three):

```bash
npm run translations:seed -- suggest --key <YourKey>
```

If a candidate means the same thing and has the same shape (a bare label against `Codec: %1$s`; a standalone label against a word from inside a sentence), add a reviewed entry to [`locale/seed/keymap.yml`](../../../locale/seed/keymap.yml), run `npm run translations:seed` (a dry run; only `--write` writes) and read the values it would write. Release prep seeds the key from then on. Full checklist: [`docs/dev/translations.md`](../../../docs/dev/translations.md#seeding-translations-from-other-jellyfin-clients). No candidate is a normal outcome: Weblate translators take it from there.

## Verify

```bash
npm run lint:translations         # sort order, unused keys, placeholders, plurals
npm run lint:language-coverage    # only for Language* keys
npm run validate                  # the BrighterScript reference resolves
```

An unused-key error means the code doesn't use the key yet. For a sort-order failure, run `npm run update-translations`, only once the code uses the key. The pre-push hook runs `update-translations` and `validate`, and `lint:language-coverage` when its inputs changed, so a missed run is caught at push.
