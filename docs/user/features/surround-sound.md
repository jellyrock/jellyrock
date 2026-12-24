---
pitch: Hear 5.1 and 7.1 sound on your soundbar or receiver, kept as surround even when the server has to convert it.
since: 1.0.0
server: 10.7.0
---

# Surround sound

JellyRock asks your Roku which surround formats your TV, soundbar, or receiver can play, and tells your Jellyfin server. Surround audio your system can play goes to it as it is. When the server has to convert the sound, JellyRock asks for surround, not stereo.

## What you need

- **Any Jellyfin server JellyRock supports.**
- **A soundbar, receiver, or TV that plays surround sound, connected to your Roku.**
- **Your Roku's audio settings set to send surround to it.** The formats your Roku reports are the ones JellyRock asks for.

## How each format plays

- **Dolby Digital (AC3) and Dolby Digital Plus (EAC3)** play as they are when your audio system supports them. When it doesn't, your Roku decodes them itself if it can, and your server converts them if it can't.
- **DTS** plays as it is, up to 5.1, when your audio system supports it.
- **Dolby TrueHD, DTS-HD, and DTS:X** are converted by your server to Dolby Digital Plus or Dolby Digital, still in surround. Roku doesn't play these formats reliably, so JellyRock never asks for them as they are. When such a track is the file's default and the file also has a track in the same language that your system plays as it is, JellyRock starts on that track instead, as long as it has as many channels as the converted sound would. The **Audio** menu still offers the original.
- **FLAC, ALAC, Opus, and Vorbis** in surround are decoded by your Roku itself when it can, unless you turn off [Decode Multichannel Audio](../app-settings.md#playbackDecodeMultichannelAudio).
- **AAC** in surround works the same way on a Roku that can decode it in surround. Some Streaming Sticks play AAC only in stereo, so your server converts it for them.
- **PCM** in surround is always converted by your server.
- **Stereo sound** stays stereo: JellyRock never asks the server to turn it into surround.

When you switch audio tracks during a video, the new track plays as it is if your system supports it. Otherwise the video reloads at the same point with the converted track.

**Playback Info** in the player shows the audio format of the file and what the server converts it to. See [Watch in original quality](original-quality.md#see-how-something-is-playing).

## Settings

- [Decode Multichannel Audio](../app-settings.md#playbackDecodeMultichannelAudio): on by default. Turn it off if surround sound is garbled or distorted, or to have the server convert these formats into one your receiver plays itself.
- [Preferred Surround Audio Codec](../app-settings.md#playbackPreferredMultichannelCodec): the format the server converts surround sound to: Dolby Digital Plus (EAC3), the default, or Dolby Digital (AC3) for older receivers. The menu also offers DTS, and picking it currently gets you Dolby Digital Plus.

## Troubleshooting

- **Garbled or distorted surround sound.** Turn off [Decode Multichannel Audio](../app-settings.md#playbackDecodeMultichannelAudio).
- **Stereo where you expected surround.** Check your Roku's audio settings, then open **Playback Info** to see which format the file has and what the server sends.
- **No sound at all.** See [Playback troubleshooting](../playback-troubleshooting.md).
