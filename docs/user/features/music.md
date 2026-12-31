---
pitch: Browse your music by artist, album, or genre, play albums and instant mixes, and read a song's lyrics.
since: 1.0.0
server: 10.7.0
---

# Music

Play the music on your Jellyfin server: browse it by artist, album, or genre, play or shuffle an album, start an instant mix, and read along with the lyrics.

## What you need

- **Any Jellyfin server JellyRock supports.**
- **A music library on your server.**
- **For lyrics, Jellyfin 10.9 or later, and lyrics your server already has for the song.**

## Browse your music

Open your music library from Home. Its tabs at the top of the screen choose how to browse it: **Albums**, **Album Artists**, **Artists**, or **Genres**. In the row under the tabs, **Sort** orders the list by title, date added, or at random, and **Filter** narrows it to your favorites. See [Browse a library](browse-a-library.md).

## Play music

- On an album, artist, or song page, press **Play** to start it. On an album or artist page, **Shuffle** plays it in random order.
- Press **Instant Mix** on an artist, album, or song page for a mix of similar music from your library.

The now-playing screen shows the album art, the song, the artist, and the progress, with buttons for previous, play and pause, next, **shuffle**, and **repeat**. When your server has a backdrop for the artist, it fills the screen behind them. Press **Back** to leave it; the music stops.

A playlist can hold songs and videos. **Play** on its page plays each one in turn: a song on the now-playing screen, a video in the video player. **Back** from either returns to the playlist.

You can also control the music by voice, shuffle and repeat included: see [Voice control](voice-control.md).

When the music plays with no button pressed for as long as your Roku waits before its screensaver, JellyRock shows a screensaver of its own with the album art.

## Lyrics

A song's page shows the first lines of its lyrics when your server has them. To read them all, press **Up** from the buttons to reach the lyrics, then **OK**.

## Troubleshooting

- **No lyrics on a song.** Your server has no lyrics for it, or runs a Jellyfin release older than 10.9.
- **Moving to another point in a song takes a moment.** In FLAC files, and in many MP3, AAC, and Ogg files, your Roku can't find the right place itself. JellyRock asks your server for a new stream that starts there, so the song pauses briefly while it loads.
- **A song plays from the wrong place after you move in it.** Your account doesn't allow audio transcoding, so JellyRock can't ask your server for that stream, and your Roku guesses the place in some MP3, AAC, and Ogg files. Ask your server's administrator to allow audio transcoding for your account.
- **Seeking doesn't work in a FLAC song.** Your account doesn't allow audio transcoding, which a FLAC seek needs, so JellyRock shows a notice and the song keeps playing from where it was. You can still scrub back to the start. To seek anywhere, ask your server's administrator to allow audio transcoding for your account.
