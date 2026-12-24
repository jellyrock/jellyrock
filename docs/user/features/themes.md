---
pitch: Pick a color theme for JellyRock, or set every color yourself.
since: 1.11.0
server: 10.7.0
---

# Color themes

Pick the colors JellyRock uses: one of its ready-made themes, or your own colors for the background, the highlights, and the text. Each user on your Roku has a theme of their own.

## What you need

- **Any Jellyfin server JellyRock supports.**

## Pick a theme

1. Open **Settings**, then **User Interface**, then **General**, then **Theme**.
2. Pick a theme.
3. Leave Settings. Home rebuilds in the new colors.

The themes are **JellyRock**, **JellyRock (Black)**, **Emerald**, **Ember**, **Rose**, **Ocean**, **Dusk**, **Midnight**, **High Contrast**, and **Custom**.

## Set your own colors

Pick **Custom**, then open **Custom Theme Colors** below **Theme**. Each color is a six-digit hex code, like `8B5CF6`:

- **Background - Primary**: the main background behind everything, and the background of popups.
- **Background - Secondary**: cards, panels, buttons, and dropdown menus.
- **Primary**: the focus border and highlights that show where you are.
- **Secondary**: selected tabs, progress bars, and other accents.
- **Text - Primary**, **Text - Secondary**, and **Text - Disabled**: the main text, smaller hints, and items you can't select.

A code that isn't six hex digits is ignored, and that color stays as it was.

## Settings

- [Theme](../app-settings.md#uiTheme) and [Custom Theme Colors](../app-settings.md#uiThemeColorBackgroundPrimary).
- [Backdrop Images](../app-settings.md#uiShowBackdrop): show the large background pictures everywhere, only when an item is open, or never. **Only on item details** keeps the screen plain while you browse and shows the picture on an item's details screen and while it plays. The picture beside the movie list in the **Movies (Presentation)** view counts as a backdrop too, so it shows only when backdrops are **Enabled**.

## Troubleshooting

- **The sign-in screens are in the standard colors.** That's expected: your theme applies once you sign in, and signing out goes back to the standard colors.
