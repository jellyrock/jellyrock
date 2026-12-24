<!-- markdownlint-disable -->

<h1 id="top">App settings</h1>

<!--
  Generated file: edit settings/settings.json, then run npm run docs:settings.
  Changes made here by hand are lost on the next run.
-->

Every setting you can change in JellyRock, grouped as in the app's **Settings** screen. Each entry shows its default, its options, and the name JellyRock stores it under.

_Generated from `settings/settings.json` by `npm run docs:settings`. To change this page, edit that file and run the command._


- [Global](#global)
- [Playback](#playback)
- [User Interface](#user-interface)

## Global

<a id="global"></a>

Global settings that affect everyone that uses this Roku device.

- [Remember Me?](#globalRememberMe)
- [Splash Screen Image](#globalSplashScreen)
- [Sign-in Screen Language](#globalTranslationLocale)

<h3 id="globalRememberMe">Remember Me?</h3>

<a href="#global">Global</a> › <a href="#globalRememberMe">Remember Me?</a>

Remember the currently logged in user and try to log them in again next time you start the JellyRock app.

| Property | Value |
| --- | --- |
| Setting Name | `globalRememberMe` |
| Type | `bool` |
| Default | `false` |

<h3 id="globalSplashScreen">Splash Screen Image</h3>

<a href="#global">Global</a> › <a href="#globalSplashScreen">Splash Screen Image</a>

Control whether the server's splash screen image is displayed on the User Select screen. Server admin must enable this feature in branding settings.

| Property | Value |
| --- | --- |
| Setting Name | `globalSplashScreen` |
| Type | `radio` |
| Default | `enabled` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Enabled</td><td><code>enabled</code></td></tr><tr><td>Disabled</td><td><code>disabled</code></td></tr></tbody></table> |

<h3 id="globalTranslationLocale">Sign-in Screen Language</h3>

<a href="#global">Global</a> › <a href="#globalTranslationLocale">Sign-in Screen Language</a>

Language for the sign-in screens, shown before anyone logs in. 'Automatic' uses the Roku device language. Takes effect next time you sign in.

| Property | Value |
| --- | --- |
| Setting Name | `globalTranslationLocale` |
| Type | `languagePicker` |
| Default | `` |

<p><a href="#top">⬆️ Back to top</a></p>

## Playback

<a id="playback"></a>

Settings relating to playback and supported codec and media types.

- [Bitrate Limit](#playback-bitrate-limit)
  - [Enable Limit](#playbackBitrateMaxLimited)
  - [Maximum Bitrate](#playbackBitrateLimit)
- [Cinema Mode](#playbackCinemaMode)
- [Custom Subtitles](#playbackSubsCustom)
- [Decode Multichannel Audio](#playbackDecodeMultichannelAudio)
- [Language Preferences](#playback-language-preferences)
  - [Audio Language Preference](#playbackAudioLanguagePreference)
  - [Custom Audio Language Code](#playbackAudioLanguageCustom)
  - [Subtitle Language Preference](#playbackSubtitleLanguagePreference)
  - [Custom Subtitle Language Code](#playbackSubtitleLanguageCustom)
- [Maximum Resolution](#playbackResolutionMax)
- [Media Segments](#playback-media-segments)
  - [Commercial Action](#playbackSegmentActionCommercial)
  - [Intro Action](#playbackSegmentActionIntro)
  - [Outro Action](#playbackSegmentActionOutro)
  - [Preview Action](#playbackSegmentActionPreview)
  - [Recap Action](#playbackSegmentActionRecap)
  - [Unknown Action](#playbackSegmentActionUnknown)
- [Instant Replay Duration](#playbackInstantReplaySeconds)
- [Next Episode Button Time](#playbackNextUpButtonSeconds)
- [Play Default Audio Track](#playbackPlayDefaultAudioTrack)
- [Play Next Episode Automatically](#playbackPlayNextEpisode)
- [Preferred Surround Audio Codec](#playbackPreferredMultichannelCodec)
- [Preserve DoVi](#playbackPreserveDovi)
- [Still Watching Prompt](#playbackStillWatching)
- [SyncPlay Time Offset](#playbackSyncPlayTimeOffsetMs)
- [Text Subtitles Only](#playbackSubsOnlyText)
- [Video Codec Support](#playback-video-codec-support)
  - [Force Transcode Anamorphic Video](#playbackForceTranscodeAnamorphic)
  - [MPEG-2](#playbackMpeg2)
  - [MPEG-4](#playbackMpeg4)
- [Video Profile Level Support](#playback-video-profile-level-support)
  - [H.264](#playbackTryDirectH264ProfileLevel)
  - [HEVC](#playbackTryDirectHevcProfileLevel)

<h3 id="playbackCinemaMode">Cinema Mode</h3>

<a href="#playback">Playback</a> › <a href="#playbackCinemaMode">Cinema Mode</a>

Bring the theater experience straight to your living room with the ability to play custom intros before the main feature.

| Property | Value |
| --- | --- |
| Setting Name | `playbackCinemaMode` |
| Type | `bool` |
| Default | `false` |

<h3 id="playbackSubsCustom">Custom Subtitles</h3>

<a href="#playback">Playback</a> › <a href="#playbackSubsCustom">Custom Subtitles</a>

Let JellyRock draw subtitles that come in a separate text file, such as SRT or VTT, instead of your Roku. It uses the server's fallback font when there is one, and removes some stray formatting tags. Some Roku caption preferences may not apply.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSubsCustom` |
| Type | `bool` |
| Default | `true` |

<h3 id="playbackDecodeMultichannelAudio">Decode Multichannel Audio</h3>

<a href="#playback">Playback</a> › <a href="#playbackDecodeMultichannelAudio">Decode Multichannel Audio</a>

When on, your Roku decodes surround FLAC, ALAC, Opus, Vorbis and AAC when it can. If surround sounds garbled, turn this off: the server then converts them to Dolby Digital Plus or Dolby Digital, or to stereo for music or if your system can't play those.

| Property | Value |
| --- | --- |
| Setting Name | `playbackDecodeMultichannelAudio` |
| Type | `bool` |
| Default | `true` |

<h3 id="playbackResolutionMax">Maximum Resolution</h3>

<a href="#playback">Playback</a> › <a href="#playbackResolutionMax">Maximum Resolution</a>

The highest resolution to play. The server converts anything higher, even when your Roku could play the file as it is. Auto follows your Roku's display type and never goes below 1080p. Off sets no limit, but H.264 above 1080p is still converted.

| Property | Value |
| --- | --- |
| Setting Name | `playbackResolutionMax` |
| Type | `radio` |
| Default | `auto` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Off - Attempt to direct play all resolutions</td><td><code>off</code></td></tr><tr><td>Auto - Use TV resolution</td><td><code>auto</code></td></tr><tr><td>360p</td><td><code>360</code></td></tr><tr><td>480p</td><td><code>480</code></td></tr><tr><td>720p</td><td><code>720</code></td></tr><tr><td>1080p</td><td><code>1080</code></td></tr><tr><td>4k</td><td><code>2160</code></td></tr><tr><td>8k</td><td><code>4320</code></td></tr></tbody></table> |

<h3 id="playbackInstantReplaySeconds">Instant Replay Duration</h3>

<a href="#playback">Playback</a> › <a href="#playbackInstantReplaySeconds">Instant Replay Duration</a>

How many seconds the "replay" voice command goes back in a video or music. The Replay button on your remote uses this only in a SyncPlay group. Otherwise your Roku sets how far it goes back.

| Property | Value |
| --- | --- |
| Setting Name | `playbackInstantReplaySeconds` |
| Type | `integer` |
| Default | `10` |

<h3 id="playbackNextUpButtonSeconds">Next Episode Button Time</h3>

<a href="#playback">Playback</a> › <a href="#playbackNextUpButtonSeconds">Next Episode Button Time</a>

Set how many seconds before the end of an episode the Next Episode button should appear. Set to 0 to disable.

| Property | Value |
| --- | --- |
| Setting Name | `playbackNextUpButtonSeconds` |
| Type | `integer` |
| Default | `30` |

<h3 id="playbackPlayDefaultAudioTrack">Play Default Audio Track</h3>

<a href="#playback">Playback</a> › <a href="#playbackPlayDefaultAudioTrack">Play Default Audio Track</a>

Override web client audio preference. When enabled, use the IsDefault flag to select audio track. When disabled, prefer language match and ignore IsDefault.

| Property | Value |
| --- | --- |
| Setting Name | `playbackPlayDefaultAudioTrack` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Enabled</td><td><code>enabled</code></td></tr><tr><td>Disabled</td><td><code>disabled</code></td></tr></tbody></table> |

<h3 id="playbackPlayNextEpisode">Play Next Episode Automatically</h3>

<a href="#playback">Playback</a> › <a href="#playbackPlayNextEpisode">Play Next Episode Automatically</a>

When finished playing a single episode, play the next one automatically.

| Property | Value |
| --- | --- |
| Setting Name | `playbackPlayNextEpisode` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Enabled</td><td><code>enabled</code></td></tr><tr><td>Disabled</td><td><code>disabled</code></td></tr></tbody></table> |

<h3 id="playbackPreferredMultichannelCodec">Preferred Surround Audio Codec</h3>

<a href="#playback">Playback</a> › <a href="#playbackPreferredMultichannelCodec">Preferred Surround Audio Codec</a>

The format the server converts surround sound to when your system can't play the original. Dolby Digital Plus (EAC3) has better compression. Dolby Digital (AC3) works with more receivers. Both carry up to 5.1. DTS currently gives you Dolby Digital Plus.

| Property | Value |
| --- | --- |
| Setting Name | `playbackPreferredMultichannelCodec` |
| Type | `radio` |
| Default | `eac3` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Dolby Digital Plus (EAC3)</td><td><code>eac3</code></td></tr><tr><td>Dolby Digital (AC3)</td><td><code>ac3</code></td></tr><tr><td>DTS</td><td><code>dts</code></td></tr></tbody></table> |

<h3 id="playbackPreserveDovi">Preserve DoVi</h3>

<a href="#playback">Playback</a> › <a href="#playbackPreserveDovi">Preserve DoVi</a>

Have the server repackage Dolby Vision MKV files, without converting the picture, so they can play in Dolby Vision on a Roku and TV that support it. Needs Jellyfin 10.9 or later. Does not apply to AV1 video.

| Property | Value |
| --- | --- |
| Setting Name | `playbackPreserveDovi` |
| Type | `bool` |
| Default | `true` |

<h3 id="playbackStillWatching">Still Watching Prompt</h3>

<a href="#playback">Playback</a> › <a href="#playbackStillWatching">Still Watching Prompt</a>

Ask if you're still watching when videos keep playing on their own with no button pressed. If nobody answers, playback pauses.

| Property | Value |
| --- | --- |
| Setting Name | `playbackStillWatching` |
| Type | `radio` |
| Default | `default` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Disabled</td><td><code>disabled</code></td></tr><tr><td>2 videos or 60 minutes</td><td><code>short</code></td></tr><tr><td>3 videos or 90 minutes</td><td><code>default</code></td></tr><tr><td>5 videos or 150 minutes</td><td><code>long</code></td></tr><tr><td>8 videos or 240 minutes</td><td><code>veryLong</code></td></tr></tbody></table> |

<h3 id="playbackSyncPlayTimeOffsetMs">SyncPlay Time Offset</h3>

<a href="#playback">Playback</a> › <a href="#playbackSyncPlayTimeOffsetMs">SyncPlay Time Offset</a>

How many milliseconds ahead of the group this Roku plays while in a SyncPlay group, to make up for the delay your TV or sound system adds. Raise it if this Roku sounds behind the others. 0 keeps it on the group's clock.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSyncPlayTimeOffsetMs` |
| Type | `integer` |
| Default | `0` |
| Range | `0` to `500` |

<h3 id="playbackSubsOnlyText">Text Subtitles Only</h3>

<a href="#playback">Playback</a> › <a href="#playbackSubsOnlyText">Text Subtitles Only</a>

Leave picture-based subtitles out of automatic selection and the player's subtitle list, because the server must transcode the video to show them. You can still pick one on an item's details screen.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSubsOnlyText` |
| Type | `bool` |
| Default | `false` |

### Bitrate Limit

<a id="playback-bitrate-limit"></a>

Configure the maximum playback bitrate.

<h4 id="playbackBitrateMaxLimited">Enable Limit</h4>

<a href="#playback">Playback</a> › <a href="#playback-bitrate-limit">Bitrate Limit</a> › <a href="#playbackBitrateMaxLimited">Enable Limit</a>

Enable or disable the 'Maximum Bitrate' setting.

| Property | Value |
| --- | --- |
| Setting Name | `playbackBitrateMaxLimited` |
| Type | `bool` |
| Default | `false` |

<h4 id="playbackBitrateLimit">Maximum Bitrate</h4>

<a href="#playback">Playback</a> › <a href="#playback-bitrate-limit">Bitrate Limit</a> › <a href="#playbackBitrateLimit">Maximum Bitrate</a>

Set the maximum bitrate in Mbps. 0 means no limit. This setting must be enabled to take effect.

| Property | Value |
| --- | --- |
| Setting Name | `playbackBitrateLimit` |
| Type | `integer` |
| Default | `0` |

### Language Preferences

<a id="playback-language-preferences"></a>

Override the web client's audio and subtitle language preferences for this device.

<h4 id="playbackAudioLanguagePreference">Audio Language Preference</h4>

<a href="#playback">Playback</a> › <a href="#playback-language-preferences">Language Preferences</a> › <a href="#playbackAudioLanguagePreference">Audio Language Preference</a>

Choose which audio language to prefer, instead of the web client's choice. While Play Default Audio Track is on, a file's default track still comes first. Set it to Disabled to go by language.

| Property | Value |
| --- | --- |
| Setting Name | `playbackAudioLanguagePreference` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Use Roku Language</td><td><code>roku</code></td></tr><tr><td>Custom</td><td><code>custom</code></td></tr></tbody></table> |

<h4 id="playbackAudioLanguageCustom">Custom Audio Language Code</h4>

<a href="#playback">Playback</a> › <a href="#playback-language-preferences">Language Preferences</a> › <a href="#playbackAudioLanguageCustom">Custom Audio Language Code</a>

Enter a 3-letter ISO 639-2 language code (e.g., eng, jpn, fra, deu, spa).

| Property | Value |
| --- | --- |
| Setting Name | `playbackAudioLanguageCustom` |
| Type | `alpha` |
| Default | `` |

<h4 id="playbackSubtitleLanguagePreference">Subtitle Language Preference</h4>

<a href="#playback">Playback</a> › <a href="#playback-language-preferences">Language Preferences</a> › <a href="#playbackSubtitleLanguagePreference">Subtitle Language Preference</a>

Override the web client's subtitle language preference. Controls which language subtitle track is preferred during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSubtitleLanguagePreference` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Use Audio Language</td><td><code>audio</code></td></tr><tr><td>Use Roku Language</td><td><code>roku</code></td></tr><tr><td>Custom</td><td><code>custom</code></td></tr></tbody></table> |

<h4 id="playbackSubtitleLanguageCustom">Custom Subtitle Language Code</h4>

<a href="#playback">Playback</a> › <a href="#playback-language-preferences">Language Preferences</a> › <a href="#playbackSubtitleLanguageCustom">Custom Subtitle Language Code</a>

Enter a 3-letter ISO 639-2 language code (e.g., eng, jpn, fra, deu, spa).

| Property | Value |
| --- | --- |
| Setting Name | `playbackSubtitleLanguageCustom` |
| Type | `alpha` |
| Default | `` |

### Media Segments

<a id="playback-media-segments"></a>

Control how media segments (Intro, Outro, etc.) are handled during playback. Requires Jellyfin server 10.10.0 or newer with segment detection configured.

<h4 id="playbackSegmentActionCommercial">Commercial Action</h4>

<a href="#playback">Playback</a> › <a href="#playback-media-segments">Media Segments</a> › <a href="#playbackSegmentActionCommercial">Commercial Action</a>

Action to take when a Commercial segment is detected during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSegmentActionCommercial` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Auto Skip</td><td><code>skip</code></td></tr><tr><td>Show Skip Button</td><td><code>askToSkip</code></td></tr><tr><td>Do Nothing</td><td><code>none</code></td></tr></tbody></table> |

<h4 id="playbackSegmentActionIntro">Intro Action</h4>

<a href="#playback">Playback</a> › <a href="#playback-media-segments">Media Segments</a> › <a href="#playbackSegmentActionIntro">Intro Action</a>

Action to take when an Intro segment is detected during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSegmentActionIntro` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Auto Skip</td><td><code>skip</code></td></tr><tr><td>Show Skip Button</td><td><code>askToSkip</code></td></tr><tr><td>Do Nothing</td><td><code>none</code></td></tr></tbody></table> |

<h4 id="playbackSegmentActionOutro">Outro Action</h4>

<a href="#playback">Playback</a> › <a href="#playback-media-segments">Media Segments</a> › <a href="#playbackSegmentActionOutro">Outro Action</a>

Action to take when an Outro segment is detected during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSegmentActionOutro` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Auto Skip</td><td><code>skip</code></td></tr><tr><td>Show Skip Button</td><td><code>askToSkip</code></td></tr><tr><td>Do Nothing</td><td><code>none</code></td></tr></tbody></table> |

<h4 id="playbackSegmentActionPreview">Preview Action</h4>

<a href="#playback">Playback</a> › <a href="#playback-media-segments">Media Segments</a> › <a href="#playbackSegmentActionPreview">Preview Action</a>

Action to take when a Preview segment is detected during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSegmentActionPreview` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Auto Skip</td><td><code>skip</code></td></tr><tr><td>Show Skip Button</td><td><code>askToSkip</code></td></tr><tr><td>Do Nothing</td><td><code>none</code></td></tr></tbody></table> |

<h4 id="playbackSegmentActionRecap">Recap Action</h4>

<a href="#playback">Playback</a> › <a href="#playback-media-segments">Media Segments</a> › <a href="#playbackSegmentActionRecap">Recap Action</a>

Action to take when a Recap segment is detected during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSegmentActionRecap` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Auto Skip</td><td><code>skip</code></td></tr><tr><td>Show Skip Button</td><td><code>askToSkip</code></td></tr><tr><td>Do Nothing</td><td><code>none</code></td></tr></tbody></table> |

<h4 id="playbackSegmentActionUnknown">Unknown Action</h4>

<a href="#playback">Playback</a> › <a href="#playback-media-segments">Media Segments</a> › <a href="#playbackSegmentActionUnknown">Unknown Action</a>

Action to take when an Unknown segment type is detected during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackSegmentActionUnknown` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Auto Skip</td><td><code>skip</code></td></tr><tr><td>Show Skip Button</td><td><code>askToSkip</code></td></tr><tr><td>Do Nothing</td><td><code>none</code></td></tr></tbody></table> |

### Video Codec Support

<a id="playback-video-codec-support"></a>

Enable or disable Direct Play support for certain codecs.

<h4 id="playbackForceTranscodeAnamorphic">Force Transcode Anamorphic Video</h4>

<a href="#playback">Playback</a> › <a href="#playback-video-codec-support">Video Codec Support</a> › <a href="#playbackForceTranscodeAnamorphic">Force Transcode Anamorphic Video</a>

Force transcoding of anamorphic video (non-square pixels). Enable this if you see squished or stretched video during playback.

| Property | Value |
| --- | --- |
| Setting Name | `playbackForceTranscodeAnamorphic` |
| Type | `bool` |
| Default | `false` |

<h4 id="playbackMpeg2">MPEG-2</h4>

<a href="#playback">Playback</a> › <a href="#playback-video-codec-support">Video Codec Support</a> › <a href="#playbackMpeg2">MPEG-2</a>

Direct Play MPEG-2 video instead of transcoding it, which uses significantly more bandwidth. Does not apply to Live TV or other MPEG-TS sources, which are always transcoded.

| Property | Value |
| --- | --- |
| Setting Name | `playbackMpeg2` |
| Type | `bool` |
| Default | `false` |

<h4 id="playbackMpeg4">MPEG-4</h4>

<a href="#playback">Playback</a> › <a href="#playback-video-codec-support">Video Codec Support</a> › <a href="#playbackMpeg4">MPEG-4</a>

Support Direct Play of MPEG-4 content. This may need to be disabled for playback of DIVX encoded video files.

| Property | Value |
| --- | --- |
| Setting Name | `playbackMpeg4` |
| Type | `bool` |
| Default | `true` |

### Video Profile Level Support

<a id="playback-video-profile-level-support"></a>

Attempt Direct Play of potentially unsupported profile levels

<h4 id="playbackTryDirectH264ProfileLevel">H.264</h4>

<a href="#playback">Playback</a> › <a href="#playback-video-profile-level-support">Video Profile Level Support</a> › <a href="#playbackTryDirectH264ProfileLevel">H.264</a>

Attempt Direct Play for H.264 media with unsupported profile levels before falling back to transcoding if it fails.

| Property | Value |
| --- | --- |
| Setting Name | `playbackTryDirectH264ProfileLevel` |
| Type | `bool` |
| Default | `false` |

<h4 id="playbackTryDirectHevcProfileLevel">HEVC</h4>

<a href="#playback">Playback</a> › <a href="#playback-video-profile-level-support">Video Profile Level Support</a> › <a href="#playbackTryDirectHevcProfileLevel">HEVC</a>

Attempt Direct Play for HEVC media with unsupported profile levels before falling back to transcoding if it fails.

| Property | Value |
| --- | --- |
| Setting Name | `playbackTryDirectHevcProfileLevel` |
| Type | `bool` |
| Default | `false` |

<p><a href="#top">⬆️ Back to top</a></p>

## User Interface

<a id="user-interface"></a>

Settings relating to how the application looks.

- [General](#user-interface-general)
  - [Display Language](#translationLocale)
  - [Backdrop Images](#uiShowBackdrop)
  - [Fallback Fonts](#uiFontFallback)
  - [Hide Clock](#uiDesignHideClock)
  - [Theme](#uiTheme)
  - [Custom Theme Colors](#user-interface-general-custom-theme-colors)
    - [Background - Primary](#uiThemeColorBackgroundPrimary)
    - [Background - Secondary](#uiThemeColorBackgroundSecondary)
    - [Primary](#uiThemeColorPrimary)
    - [Secondary](#uiThemeColorSecondary)
    - [Text - Disabled](#uiThemeColorTextDisabled)
    - [Text - Primary](#uiThemeColorTextPrimary)
    - [Text - Secondary](#uiThemeColorTextSecondary)
- [Home](#user-interface-home)
  - [Episode Images Next Up](#uiGeneralEpisodeImages)
  - [Max Days Next Up](#uiDetailsMaxDaysNextUp)
  - [Max Items per Row](#uiHomeRowLimit)
  - [Rewatching Next Up](#uiDetailsEnableRewatchingNextUp)
  - [Row Layout](#uiRowLayout)
  - [Use Web Client's Home Section Arrangement](#uiHomeUseWebArrangement)
- [Libraries](#user-interface-libraries)
  - [General](#user-interface-libraries-general)
    - [Grid View Settings](#user-interface-libraries-general-grid-view-settings)
      - [Item Count](#itemGridShowItemCount)
      - [Item Titles](#itemGridShowTitles)
    - [Community and Critical Ratings](#uiMoviesShowRatings)
    - [Hide Taglines](#uiDetailsHideTagline)
    - [Return to Top](#itemGridReset)
  - [Photos](#user-interface-libraries-photos)
    - [Slideshow](#photosSlideshow)
    - [Random Order](#photosRandom)
  - [TV Shows](#user-interface-libraries-tv-shows)
    - [Blur Unwatched Episodes](#uiTvShowsBlurUnwatched)
    - [Disable Community Rating for Episodes](#uiTvShowsDisableCommunityRating)
    - [Disable Unwatched Episode Count](#uiTvShowsDisableUnwatchedCount)

### General

<a id="user-interface-general"></a>

Settings relating to the appearance of the app in general.

<h4 id="translationLocale">Display Language</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#translationLocale">Display Language</a>

Choose the app's language once you are signed in. 'Automatic' uses your Jellyfin language, or your Roku's if none is set. Changes take effect after leaving Settings, but switching to Automatic uses your Roku's language until the next time you open JellyRock.

| Property | Value |
| --- | --- |
| Setting Name | `translationLocale` |
| Type | `languagePicker` |
| Default | `` |

<h4 id="uiShowBackdrop">Backdrop Images</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#uiShowBackdrop">Backdrop Images</a>

Show backdrop images everywhere, only when an item is open, or never. Turning them off can help performance and accessibility.

| Property | Value |
| --- | --- |
| Setting Name | `uiShowBackdrop` |
| Type | `radio` |
| Default | `enabled` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Enabled</td><td><code>enabled</code></td></tr><tr><td>Only on item details</td><td><code>details</code></td></tr><tr><td>Disabled</td><td><code>disabled</code></td></tr></tbody></table> |

<h4 id="uiFontFallback">Fallback Fonts</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#uiFontFallback">Fallback Fonts</a>

Replace Roku's system font with the fallback font provided by the Jellyfin server. Fallback fonts must be configured and enabled by the server admin for this to work. JellyRock will need to be restarted.

| Property | Value |
| --- | --- |
| Setting Name | `uiFontFallback` |
| Type | `bool` |
| Default | `false` |

<h4 id="uiDesignHideClock">Hide Clock</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#uiDesignHideClock">Hide Clock</a>

Hide the clock on every screen and in the player, along with the time a video ends. Takes effect after leaving Settings.

| Property | Value |
| --- | --- |
| Setting Name | `uiDesignHideClock` |
| Type | `bool` |
| Default | `false` |

<h4 id="uiTheme">Theme</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#uiTheme">Theme</a>

Select a color theme, or choose 'Custom' to set each color yourself. Custom uses the colors you last set there, not the colors of the theme you had.

| Property | Value |
| --- | --- |
| Setting Name | `uiTheme` |
| Type | `radio` |
| Default | `jellyrock` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>JellyRock</td><td><code>jellyrock</code></td></tr><tr><td>JellyRock (Black)</td><td><code>jellyrock-black</code></td></tr><tr><td>Emerald</td><td><code>emerald</code></td></tr><tr><td>Ember</td><td><code>ember</code></td></tr><tr><td>Rose</td><td><code>rose</code></td></tr><tr><td>Ocean</td><td><code>ocean</code></td></tr><tr><td>Dusk</td><td><code>dusk</code></td></tr><tr><td>Midnight</td><td><code>midnight</code></td></tr><tr><td>High Contrast</td><td><code>high-contrast</code></td></tr><tr><td>Custom</td><td><code>custom</code></td></tr></tbody></table> |

#### Custom Theme Colors

<a id="user-interface-general-custom-theme-colors"></a>

Manually set individual theme colors.

<h5 id="uiThemeColorBackgroundPrimary">Background - Primary</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#user-interface-general-custom-theme-colors">Custom Theme Colors</a> › <a href="#uiThemeColorBackgroundPrimary">Background - Primary</a>

The app's main background behind all content, and the background of popups.

| Property | Value |
| --- | --- |
| Setting Name | `uiThemeColorBackgroundPrimary` |
| Type | `text` |
| Default | `0D1117` |

<h5 id="uiThemeColorBackgroundSecondary">Background - Secondary</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#user-interface-general-custom-theme-colors">Custom Theme Colors</a> › <a href="#uiThemeColorBackgroundSecondary">Background - Secondary</a>

Background for cards, panels, buttons, and dropdown menus.

| Property | Value |
| --- | --- |
| Setting Name | `uiThemeColorBackgroundSecondary` |
| Type | `text` |
| Default | `161B22` |

<h5 id="uiThemeColorPrimary">Primary</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#user-interface-general-custom-theme-colors">Custom Theme Colors</a> › <a href="#uiThemeColorPrimary">Primary</a>

Focus borders and highlights that show where you are.

| Property | Value |
| --- | --- |
| Setting Name | `uiThemeColorPrimary` |
| Type | `text` |
| Default | `8B5CF6` |

<h5 id="uiThemeColorSecondary">Secondary</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#user-interface-general-custom-theme-colors">Custom Theme Colors</a> › <a href="#uiThemeColorSecondary">Secondary</a>

Selected tabs, progress bars, and visual accents.

| Property | Value |
| --- | --- |
| Setting Name | `uiThemeColorSecondary` |
| Type | `text` |
| Default | `3B82F6` |

<h5 id="uiThemeColorTextDisabled">Text - Disabled</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#user-interface-general-custom-theme-colors">Custom Theme Colors</a> › <a href="#uiThemeColorTextDisabled">Text - Disabled</a>

Text color for disabled or inactive elements.

| Property | Value |
| --- | --- |
| Setting Name | `uiThemeColorTextDisabled` |
| Type | `text` |
| Default | `4A4A4A` |

<h5 id="uiThemeColorTextPrimary">Text - Primary</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#user-interface-general-custom-theme-colors">Custom Theme Colors</a> › <a href="#uiThemeColorTextPrimary">Text - Primary</a>

Primary text color used throughout the app.

| Property | Value |
| --- | --- |
| Setting Name | `uiThemeColorTextPrimary` |
| Type | `text` |
| Default | `F0F0F0` |

<h5 id="uiThemeColorTextSecondary">Text - Secondary</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-general">General</a> › <a href="#user-interface-general-custom-theme-colors">Custom Theme Colors</a> › <a href="#uiThemeColorTextSecondary">Text - Secondary</a>

Subtitles, hints, and less prominent text.

| Property | Value |
| --- | --- |
| Setting Name | `uiThemeColorTextSecondary` |
| Type | `text` |
| Default | `A8A8A8` |

### Home

<a id="user-interface-home"></a>

Settings relating to what the Home screen shows and how its rows are laid out.

<h4 id="uiGeneralEpisodeImages">Episode Images Next Up</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-home">Home</a> › <a href="#uiGeneralEpisodeImages">Episode Images Next Up</a>

What type of images to use for Episodes shown in the 'Next Up' and 'Continue Watching' sections.

| Property | Value |
| --- | --- |
| Setting Name | `uiGeneralEpisodeImages` |
| Type | `radio` |
| Default | `webclient` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Use Web Client Setting</td><td><code>webclient</code></td></tr><tr><td>Use Episode Image</td><td><code>episode</code></td></tr><tr><td>Use Show Image</td><td><code>show</code></td></tr></tbody></table> |

<h4 id="uiDetailsMaxDaysNextUp">Max Days Next Up</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-home">Home</a> › <a href="#uiDetailsMaxDaysNextUp">Max Days Next Up</a>

Set the maximum amount of days a show should stay in the 'Next Up' list without watching it.

| Property | Value |
| --- | --- |
| Setting Name | `uiDetailsMaxDaysNextUp` |
| Type | `integer` |
| Default | `0` |

<h4 id="uiHomeRowLimit">Max Items per Row</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-home">Home</a> › <a href="#uiHomeRowLimit">Max Items per Row</a>

Sets how many items the Recently Added, On Now and Active Recordings rows load; Continue Watching and Next Up always show your full list. Higher values load more slowly, especially on older devices or with many libraries. Applies next time Home loads.

| Property | Value |
| --- | --- |
| Setting Name | `uiHomeRowLimit` |
| Type | `integer` |
| Default | `32` |
| Range | `1` to `100` |

<h4 id="uiDetailsEnableRewatchingNextUp">Rewatching Next Up</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-home">Home</a> › <a href="#uiDetailsEnableRewatchingNextUp">Rewatching Next Up</a>

Show already watched episodes in 'Next Up' sections.

| Property | Value |
| --- | --- |
| Setting Name | `uiDetailsEnableRewatchingNextUp` |
| Type | `bool` |
| Default | `false` |

<h4 id="uiRowLayout">Row Layout</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-home">Home</a> › <a href="#uiRowLayout">Row Layout</a>

Choose how the rows on Home and its Favorites tab are laid out.

| Property | Value |
| --- | --- |
| Setting Name | `uiRowLayout` |
| Type | `radio` |
| Default | `fullwidth` |
| Options | <table cellspacing="0" cellpadding="0"><thead><tr><th align="left">Name</th><th align="left">ID</th></tr></thead><tbody><tr><td>Original</td><td><code>original</code></td></tr><tr><td>Full Width</td><td><code>fullwidth</code></td></tr></tbody></table> |

<h4 id="uiHomeUseWebArrangement">Use Web Client's Home Section Arrangement</h4>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-home">Home</a> › <a href="#uiHomeUseWebArrangement">Use Web Client's Home Section Arrangement</a>

Make the arrangement of the Roku home view sections match the web client's home screen. JellyRock will need to be closed and reopened for change to take effect.

| Property | Value |
| --- | --- |
| Setting Name | `uiHomeUseWebArrangement` |
| Type | `bool` |
| Default | `true` |

### Libraries

<a id="user-interface-libraries"></a>

Settings relating to the appearance of Library pages.

#### General

<a id="user-interface-libraries-general"></a>

Settings relating to the appearance of pages in all Libraries.

<h5 id="uiMoviesShowRatings">Community and Critical Ratings</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-general">General</a> › <a href="#uiMoviesShowRatings">Community and Critical Ratings</a>

Show community and critic ratings on details screens, in a library's Grid with details layout and in the player.

| Property | Value |
| --- | --- |
| Setting Name | `uiMoviesShowRatings` |
| Type | `bool` |
| Default | `true` |

<h5 id="uiDetailsHideTagline">Hide Taglines</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-general">General</a> › <a href="#uiDetailsHideTagline">Hide Taglines</a>

Hides tagline text on details pages.

| Property | Value |
| --- | --- |
| Setting Name | `uiDetailsHideTagline` |
| Type | `bool` |
| Default | `false` |

<h5 id="itemGridReset">Return to Top</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-general">General</a> › <a href="#itemGridReset">Return to Top</a>

Use the replay button to slowly animate to the first item in the folder. (If disabled, the folder will reset to the first item immediately).

| Property | Value |
| --- | --- |
| Setting Name | `itemGridReset` |
| Type | `bool` |
| Default | `true` |

##### Grid View Settings

<a id="user-interface-libraries-general-grid-view-settings"></a>

Settings that apply when Grid views are enabled.

<h6 id="itemGridShowItemCount">Item Count</h6>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-general">General</a> › <a href="#user-interface-libraries-general-grid-view-settings">Grid View Settings</a> › <a href="#itemGridShowItemCount">Item Count</a>

Show item count in the library and index of selected item.

| Property | Value |
| --- | --- |
| Setting Name | `itemGridShowItemCount` |
| Type | `bool` |
| Default | `true` |

<h6 id="itemGridShowTitles">Item Titles</h6>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-general">General</a> › <a href="#user-interface-libraries-general-grid-view-settings">Grid View Settings</a> › <a href="#itemGridShowTitles">Item Titles</a>

Show each item's title under its poster.

| Property | Value |
| --- | --- |
| Setting Name | `itemGridShowTitles` |
| Type | `bool` |
| Default | `true` |

#### Photos

<a id="user-interface-libraries-photos"></a>

Settings for viewing photos.

<h5 id="photosSlideshow">Slideshow</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-photos">Photos</a> › <a href="#photosSlideshow">Slideshow</a>

Has no effect at the moment. To play an album as a slideshow, open the album and press Slideshow.

| Property | Value |
| --- | --- |
| Setting Name | `photosSlideshow` |
| Type | `bool` |
| Default | `false` |

<h5 id="photosRandom">Random Order</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-photos">Photos</a> › <a href="#photosRandom">Random Order</a>

Has no effect at the moment. To see an album's photos in random order, open the album and press Shuffle.

| Property | Value |
| --- | --- |
| Setting Name | `photosRandom` |
| Type | `bool` |
| Default | `false` |

#### TV Shows

<a id="user-interface-libraries-tv-shows"></a>

Settings relating to the appearance of pages in TV Libraries.

<h5 id="uiTvShowsBlurUnwatched">Blur Unwatched Episodes</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-tv-shows">TV Shows</a> › <a href="#uiTvShowsBlurUnwatched">Blur Unwatched Episodes</a>

Blur images of unwatched episodes in rows, such as on Home. An episode's own details screen and library grids still show its image.

| Property | Value |
| --- | --- |
| Setting Name | `uiTvShowsBlurUnwatched` |
| Type | `bool` |
| Default | `false` |

<h5 id="uiTvShowsDisableCommunityRating">Disable Community Rating for Episodes</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-tv-shows">TV Shows</a> › <a href="#uiTvShowsDisableCommunityRating">Disable Community Rating for Episodes</a>

Hide the community and critic ratings of episodes, on their details screens and in the player, so a rating cannot spoil an upcoming episode. The details screens of Live TV programs and recordings still show ratings.

| Property | Value |
| --- | --- |
| Setting Name | `uiTvShowsDisableCommunityRating` |
| Type | `bool` |
| Default | `false` |

<h5 id="uiTvShowsDisableUnwatchedCount">Disable Unwatched Episode Count</h5>

<a href="#user-interface">User Interface</a> › <a href="#user-interface-libraries">Libraries</a> › <a href="#user-interface-libraries-tv-shows">TV Shows</a> › <a href="#uiTvShowsDisableUnwatchedCount">Disable Unwatched Episode Count</a>

Hide the number of unwatched episodes on posters, and the checkmark on everything you have watched, movies included.

| Property | Value |
| --- | --- |
| Setting Name | `uiTvShowsDisableUnwatchedCount` |
| Type | `bool` |
| Default | `false` |

<p><a href="#top">⬆️ Back to top</a></p>

