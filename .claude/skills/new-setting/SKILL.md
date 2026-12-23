---
name: new-setting
description: "Walk through adding a user or global setting to JellyRock's Settings screen: pick the kind, add the settings/settings.json entry, its strings and the JellyfinUserSettings field, read it in code, test it and check it on a Roku, following docs/dev/new-user-setting.md. Use when adding a toggle, a choice, a number or a text setting users can change. Not for a value the server owns, renaming or removing a setting (use /new-migration), or a developer debug flag (docs/dev/debug-flags.md)."
model: sonnet
effort: medium
---

# /new-setting: a guided workflow

A run adds one setting, from its `settings/settings.json` entry to a check on a Roku, following [`docs/dev/new-user-setting.md`](../../../docs/dev/new-user-setting.md). The guide is the source of truth; this skill makes sure no step is skipped. Read the guide's section for each step before doing it.

**Watch for:** a field `id` that differs from its `settingName`, or a `global` prefix on a user setting (or none on a global one), saves the value where nothing loads it, and no check catches either.

## Confirm a setting is the right answer

There are three kinds of settings-shaped state ([the guide's table](../../../docs/dev/new-user-setting.md#three-kinds-of-setting)):

1. **User setting:** saved in the user's registry section, for one user. Named by area: `playback*`, `ui*`, `itemGrid*`.
2. **Global setting:** saved in the `JellyRock` registry section, for everyone on the device. Named `global*` (**Remember Me?** is `globalRememberMe`). The prefix is what decides where the value is saved: `isGlobalSetting()` in `source/utils/config.bs` checks it.
3. **User configuration:** owned by the Jellyfin server. JellyRock never stores it; read it from `m.global.user`.

Search `settings/settings.json` for a setting that already covers the behavior (a new "Show clock on the player" would overlap `uiDesignHideClock`). If one does, ask whether to extend it instead. If the server already tracks the value per user, stop: don't add a setting, read it from `m.global.user`. Don't add one for state that lasts one session, or for something the app can detect on the device either. If unsure between the first two, pick a user setting; it is the common case.

## Add the entry to `settings/settings.json`

This is the one source of truth for defaults. `user.settings.SaveDefaults()` fills every field from it at start-up and at sign-in, and a default is never written to the registry: only a value the user changed is, so a changed default reaches every user who never changed the setting. Give the entry a `default`: without one, the field reads its type's default (an empty string, 0, false), and code that reads it may misbehave.

Follow [the guide's "Add the entry"](../../../docs/dev/new-user-setting.md#1-add-the-entry-to-settingsjson): put the entry in its category's `children`, in order of `title`. `settingName` is `lowerCamelCase` with its area's prefix, and specific (`playbackPlayDefaultAudioTrack`, not `playbackAudio`). Pick the `type` from the guide's table, which also gives the field type it needs. Read [`settings/settings.json`](../../../settings/settings.json) for the shape before editing.

The Settings screen (`components/settings/settings.bs`) builds its menu from this file, so a setting of an existing `type` needs no UI code. `visibleWhen` and `presetValues` cover showing an entry conditionally and setting several values at once.

Name the setting in its feature's [catalog entry](../../../docs/dev/definition-of-done.md#write-a-catalog-entry), because `npm run lint:feature-catalog` fails until you do.

## Add the strings

Add each new `titleKey` and `descriptionKey` (and each option's `titleKey`) to `locale/custom/en_US.json` through [`/translation-add`](../translation-add/SKILL.md). The `settings.json` entry is what uses these keys, so `update-translations` won't remove them as unused (the **Watch for:** line in `/translation-add` is about keys only code uses). `npm run lint:translations` checks the keys `settings.json` uses.

## Add the field to `JellyfinUserSettings`

Add a field to [`components/data/jellyfin/JellyfinUserSettings.xml`](../../../components/data/jellyfin/JellyfinUserSettings.xml), in its area's section, as [the guide's "Add the field"](../../../docs/dev/new-user-setting.md#3-add-the-field) shows:

- the `id` matches `settingName` exactly, because the value is saved and loaded under it;
- the type comes from the guide's table (a `radio` setting is a `string`);
- give it no `value`: the default comes from `settings.json`.

No `.bs` change is needed. `JellyfinUserSettings.bs` observes every field and saves a change once auto-sync is on, and `user.Login()` (`source/utils/session.bs`) loads every registry key that names a field through `user.settings.Save()`, which converts it to the field's type.

## Read it in code

Read `m.global.user` into a local once, then `localUser.settings.<settingName>`. When the setting overrides a server value, write one function that decides between them and call it everywhere; [the guide's "Use it"](../../../docs/dev/new-user-setting.md#4-use-it) shows `resolvePlayDefaultAudioTrack()`. Search for every place the behavior lives (`git grep -n "<related term>" -- source components`) so the setting changes all of them.

## Test it

A plain on/off setting read in one place may need no unit test, only the on-device checks in [Verify](#verify). Otherwise follow [the guide's "Test it"](../../../docs/dev/new-user-setting.md#5-test-it): unit-test a resolving function in `tests/source/unit/<area>/` (cover each option, the server's value, `invalid` nodes and an unexpected value). A suite that touches the registry uses `test-` section names and sets `m.needsRegistrySetup = true` before `super.setup()`, so its sections are cleared after each test and never leak into the next suite ([`unit-tests.md`](../../../docs/dev/unit-tests.md)).

## Verify

```bash
npm run validate
npm run lint:translations
npm run lint:feature-catalog
```

Then on hardware: `npm run device:check`, and when a device answers, `npm run test:tdd` with your spec listed, then the guide's on-device checks (the setting shows, survives a restart, changes the behavior, and the default applies to a user who never changed it). If the probe fails, say the probe failed; never claim "tested" without a green run.

`docs/user/app-settings.md` is generated from `settings.json`. The `jellyrock-bot` workflow regenerates it after the change merges, and `npm run docs:settings` does the same locally. Never edit it by hand.
