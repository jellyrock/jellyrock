# ADR 0075: A seek the Roku would guess at loads a stream the server starts at the target

**Status:** Accepted (partially supersedes [ADR 0052](0052-flac-seek-server-stream.md): the native seek of MP3, AAC and Ogg files)
**Date:** 2026-12-31

**related-files**: `source/utils/audioSeek.bs`, `source/api/items.bs`, `components/music/AudioPlayerView.bs`, `docs/architecture/playback.md`

For a raw MP3, AAC or Ogg file, Roku works out where a second is from the bit rate so far. When the bit rate changes, a seek lands elsewhere, and the clock stays wrong for the rest of the song. ADR 0052 recorded that these formats "seek and end cleanly", but it had measured only the end. Measured 2026-12-31 on a Stick 4K and a low-end Stick (Roku OS 16.0.4): a seek to 202 s in a 277 s MP3 landed 66 and 71 s early. In 60 s clips, MP3 and AAC landed 8 to 12 s early and Vorbis 1 to 4 s late.

So these files take ADR 0052's path: a FLAC stream the server starts at the target, which adds no quality loss. An MP3 with a fixed bit rate keeps its native seek, because the guess is right there. The server reports a fixed rate as a round number and a changing one as its average (`audioSeek.isSeekGuessed()`). Without the right to transcode audio, the native seek stays, because the song still plays to its end. That differs from FLAC ([ADR 0067](0067-flac-seek-refused-without-transcoding.md)), where a native seek can end the song early.

**Ruled out:** correcting the target from Roku's own length, which moved between 310 and 522 s for one song. A server stream for every MP3, which adds a pause to seeks that are right today.

**Check again:** a Roku OS release that reads the seek table of an MP3.
