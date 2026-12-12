<!-- markdownlint-disable MD041 -->
[![JellyRock](resources/branding/release/channel-poster_sd.png "Download JellyRock ")](https://channelstore.roku.com/details/232f9e82db11ce628e3fe7e01382a330:a85d6e9e520567806e8dae1c0cabadd5/jellyrock)

[![Current Release](https://img.shields.io/github/release/jellyrock/jellyrock.svg?logo=github "Current Release")](https://github.com/jellyrock/jellyrock/releases)
[![Chat on Matrix](https://img.shields.io/matrix/jellyrock-app:matrix.org.svg?logo=matrix "Chat on Matrix")](https://matrix.to/#/#jellyrock-app:matrix.org)
[![Translation Status](https://translate.jellyrock.app/widget/jellyrock/svg-badge.svg "Translation Status")](https://translate.jellyrock.app/engage/jellyrock/)
[![License](https://img.shields.io/github/license/jellyrock/jellyrock.svg "GPL 2.0 License")](LICENSE)
[![Build Status](https://img.shields.io/github/actions/workflow/status/jellyrock/jellyrock/build.yml?logo=github&branch=main "Build Status")](https://github.com/jellyrock/jellyrock/actions/workflows/build.yml?query=branch%3Amain)

JellyRock is a Jellyfin client for Roku, built to be fast, stable and polished. Menus keep moving while things load, and your media plays in its original quality whenever your Roku can.

It's the first Roku client for Jellyfin with SyncPlay, casting from other Jellyfin apps and display mirroring, and it comes in 98 languages.

Made by a former maintainer of the original Jellyfin Roku app. Open source, with no ads and no tracking.

## Features

<!-- BEGIN generated features (npm run docs:features) -->

- **[SyncPlay (watch together)](docs/user/features/syncplay.md):** Watch together. Join a SyncPlay group and play, pause and seek in step with people on other Jellyfin apps.
- **[Cast from another Jellyfin app](docs/user/features/cast-to-jellyrock.md):** Cast from a Jellyfin app on your phone or browser to your Roku, then pause, seek and skip from there.
- **[Delete media](docs/user/features/delete-media.md):** Delete a movie, an episode or any other item from your server, right from your Roku, if your account allows it.
- **[Watch in original quality](docs/user/features/original-quality.md):** Play your files as they are, with no conversion, whenever your Roku can, and see why when it can't.

See [all features](docs/user/features/index.md).

<!-- END generated features -->

## Screenshots

  <a href="https://github.com/jellyrock/screenshots" target="_blank" title="User Select">
    <img src="https://raw.githubusercontent.com/jellyrock/screenshots/main/en_US/userSelect.webp" width="400" alt="User Select" />
  </a>
  <a href="https://github.com/jellyrock/screenshots" target="_blank" title="Home">
    <img src="https://raw.githubusercontent.com/jellyrock/screenshots/main/en_US/home.webp" width="400" alt="Home" />
  </a>
  <a href="https://github.com/jellyrock/screenshots" target="_blank" title="Library grid">
    <img src="https://raw.githubusercontent.com/jellyrock/screenshots/main/en_US/libraryGrid.webp" width="400" alt="Library grid" />
  </a>
  <a href="https://github.com/jellyrock/screenshots" target="_blank" title="Movie Details">
    <img src="https://raw.githubusercontent.com/jellyrock/screenshots/main/en_US/movieDetails.webp" width="400" alt="Movie Details" />
  </a>
  <a href="https://github.com/jellyrock/screenshots" target="_blank" title="On-Screen Display(OSD)">
    <img src="https://raw.githubusercontent.com/jellyrock/screenshots/main/en_US/osd.webp" width="400" alt="On-Screen Display(OSD)" />
  </a>
  <a href="https://github.com/jellyrock/screenshots" target="_blank" title="Trickplay">
    <img src="https://raw.githubusercontent.com/jellyrock/screenshots/main/en_US/trickplay.webp" width="400" alt="Trickplay" />
  </a>

View [all screenshots](https://github.com/jellyrock/screenshots).
The media in them is openly licensed or public domain: [credits](https://github.com/jellyrock/screenshots/blob/main/CREDITS.md).

## What you need

- A Roku on Roku OS 15.1 or later
- A Jellyfin server, 10.7.0 or later. Some features need a newer one: see the [Jellyfin server feature matrix](docs/user/jellyfin-server-feature-matrix.md).

## Install

### Using your Roku device

- Go to **Home → Search** and search for "JellyRock".

### Using your browser

- Visit the [Roku Channel Store](https://channelstore.roku.com/details/232f9e82db11ce628e3fe7e01382a330:a85d6e9e520567806e8dae1c0cabadd5/jellyrock), select **Add app** and sign in. JellyRock installs on **all** devices linked to your Roku account.

## Companion server plugin (optional)

[JellyRock Companion](https://github.com/jellyrock/jellyfin-plugin-jellyrock) is a plugin for your Jellyfin server. It adds:

- **Cast to JellyRock while it's closed.** Your Roku shows up as a cast target and opens straight into what you picked. Your server must be on the same network as your Roku.
- **Remote control and SyncPlay on HTTPS servers.** On an HTTP server, these already work without the plugin.
- **Fast cleanup after you press Home on HTTPS servers.** Jellyfin ends the playback session within about a minute and keeps the right resume point. On an HTTP server, this already works without the plugin.

It needs Jellyfin server 10.11 or later. To install it, and to see the other plugins JellyRock supports, read [Jellyfin Server Plugins](docs/user/jellyfin-server-plugins.md).

## Docs and help

- [App settings](docs/user/app-settings.md)
- [Features](docs/user/features/index.md)
- [Jellyfin server feature matrix](docs/user/jellyfin-server-feature-matrix.md)
- [Jellyfin server plugins](docs/user/jellyfin-server-plugins.md)
- [Playback troubleshooting](docs/user/playback-troubleshooting.md)
- [Changelog](CHANGELOG.md)

Have a question? Ask in [GitHub Discussions](https://github.com/jellyrock/jellyrock/discussions) or the [Matrix chat](https://matrix.to/#/#jellyrock-app:matrix.org). Found a bug or want a feature? [Open an issue](https://github.com/jellyrock/jellyrock/issues/new/choose).

## Sideload / beta test

To run the latest version of JellyRock before it hits the Roku Channel Store:

1. Put your Roku device in [Developer Mode](docs/dev/developer-mode.md). Save your password!
2. Download the latest [build](https://github.com/jellyrock/jellyrock/actions/workflows/build.yml?query=branch%3Amain) created by GitHub Actions. Select the first item listed then click one of the links at the bottom of the page, for example `JellyRock-prod-main-e34f4f169ff47531abd23ae3a11c102f6811f907`. This will download a zip file to your computer.
3. Put your Roku's IP from step 1 into a browser, for example `http://192.0.2.10`, and press enter.
4. Log in with credentials from step 1.
5. Upload and install the zip file downloaded in step 2.

> NOTE: The app will always be at the bottom of your Roku's channel list and it will *not* automatically update.

## Translations

JellyRock uses Weblate for translations: <https://translate.jellyrock.app/projects/jellyrock>

[![Translation status](https://translate.jellyrock.app/widget/jellyrock/multi-auto.svg)](https://translate.jellyrock.app/engage/jellyrock/)

## How JellyRock is built

I build JellyRock with the help of AI coding tools. All of the code is covered by unit tests and by automated tests that drive the app on a real Roku. I test by hand on top of that. I'm personally accountable for all of it.

### Contributing

Contributions are welcome on the same terms, with or without AI:

- **You've reviewed it.** You've read the change, you understand what it does, and you can explain it in review.
- **You're accountable for it.** The same bar for correctness and quality applies however the code was written.

Start with the [contributing guide](docs/dev/contributing.md). It covers setup, the checks to run and opening a pull request. For anything deeper, see the [list of developer guides](docs/architecture/README.md#existing-dev-guides).

## Support JellyRock

I build JellyRock on my own, in my spare time. If it's earned a spot on your home screen, here's how to say thanks.

**[Buy me a coffee](https://buymeacoffee.com/cewert)** · **[Sponsor on GitHub](https://github.com/sponsors/cewert)** · **[Other ways to help](https://jellyrock.app/donate)**

Thanks for using JellyRock! I hope you enjoy it as much as I do.

## History

From 2019 to 2025, I worked on the original Jellyfin client for Roku as a member of the Jellyfin team, and was its sole maintainer for part of that time.

That client is now archived as [jellyfin-roku-legacy](https://github.com/jellyfin-archive/jellyfin-roku-legacy). For its [v3 release](https://github.com/jellyfin/jellyfin-roku/releases/tag/3.0.0), the [official client](https://github.com/jellyfin/jellyfin-roku) adopted a different fork as its new base, one that had branched from the original back at v2.1.4.

JellyRock continues the original's own line. I forked it at [v2.2.5](https://github.com/jellyfin-archive/jellyfin-roku-legacy/releases/tag/v2.2.5), the last release I'd personally vetted as stable, and have rebuilt and refined it independently ever since, cherry-picking select fixes from later commits along the way.
