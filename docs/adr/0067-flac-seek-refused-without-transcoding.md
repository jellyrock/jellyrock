# ADR 0067: Without audio transcoding, a FLAC seek is refused

**Status:** Accepted (partially supersedes [ADR 0052](0052-flac-seek-server-stream.md): its fallback when the account can't transcode audio)
**Date:** 2026-12-03

**related-files**: `source/utils/audioSeek.bs`, `components/music/AudioPlayerView.bs`, `source/api/items.bs`, `docs/architecture/playback.md`

When the user's policy forbids audio transcoding, `audioSeek.startAction()` refuses a FLAC seek above 0. The stream that is playing carries on where it was, focus stays on the seek bar, and a toast says why, on every refused seek. A seek to 0 still reloads the direct stream, and every other case keeps ADR 0052's routing.

The fallback this replaces skipped audio: a native seek, or the direct stream with a `PlayStart`, with the end guard as backstop and a one-time toast. On 2026-12-03, a native seek to 130 s on Jellyfin 12.0.0 ended with Roku error `-5` ("malformed data") after 0.514 s of audio, and the public demo ended early too. The end guard ends a stuck track but can't bring back skipped audio. With no caller left asking for a direct stream past 0, `AudioStream()` no longer sets `PlayStart`.

**Ruled out:** keeping the fallback (the track skips or ends); telling apart the FLACs whose last frame is short (it needs each file's frame layout, and ADR 0052 found the short frame in most FLACs).
