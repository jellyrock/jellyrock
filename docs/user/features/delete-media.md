---
pitch: Delete a movie, an episode, or any other item from your server, right from your Roku, if your account allows it.
since: 1.13.0
server: 10.7.0
screenshots: movieDetails, movieDeleteQuestion, seriesDetails, seasonDetails, episodeDetails, musicAlbumDetails, musicArtistDetails, audioDetails, playlistDetails, musicVideoDetails, homeVideoDetails, photoPage
highlight: 3
---

# Delete media

The **Delete** button on an item's details page deletes that item from your Jellyfin server. It takes the item out of your library and deletes its files from the server's disk.

You can delete movies, shows, seasons, episodes, artists, albums, songs, music videos, home videos and photos, and playlists you own. An administrator can delete any playlist. You can't delete a cast member.

> [!CAUTION]
> Deleting can't be undone. The files are gone from your server, not only hidden from the library.

## What you need

- **Any Jellyfin server JellyRock supports.**
- **Permission to delete media on your Jellyfin account.** An admin sets it for each user in the Jellyfin dashboard, for every library or only some of them.

JellyRock shows **Delete** only on items your server says your account may delete, so you never see a button that can't work.

## Delete an item

1. Open the item's details page.
2. Select **Delete**.
3. JellyRock asks "Are you sure you want to delete this item? This action cannot be undone." Select **Delete** to delete it, or **Cancel** to keep it.

JellyRock waits while your server deletes the item. Then it goes back to the screen you came from, and that library loads again without the item. A large item can take a while. You can press **Back** to stop waiting, and your server still finishes the delete.

## Troubleshooting

- **There is no Delete button.** Your account may not delete this item. Ask your server's admin to let your account delete media, for every library or for this item's library, then open the item again.
- **An item won't delete.** JellyRock says "Failed to delete item". Your server turned the delete down or couldn't finish it. Your account may no longer be allowed to delete the item, or the server may not be able to delete its files. Ask your server's admin to check.
- **You can't tell whether an item was deleted.** JellyRock says "The server didn't answer. The item may still be deleted." It lost the connection or stopped waiting, so it doesn't know how the delete ended. Go back to the library: it loads again and shows whether the item is gone.
