# Cecilia NSFW Guard

A Gaussian blur privacy plugin for [Cecilia](https://github.com/Wesley-Young/Cecilia).

## Features

- **Per-group toggle**: Left-click the shield icon in any group chat header (or right-click a group in the sidebar / press `⌘⇧N` or `Ctrl+Shift+N`) to toggle NSFW blur for that group.
- **Whitelist & blacklist per group**: Right-click the shield icon in the group chat header to target specific members in that group:
  - **Whitelist mode**: Blur everyone in the group except selected members.
  - **Blacklist mode**: Blur only selected members in the group.
- **Hover to preview**: Media thumbnails (images, stickers, and video covers) blur smoothly with Gaussian blur and reveal on hover.
- **Settings panel**:
  - Live side-by-side preview comparing the original and blurred image.
  - Adjustable blur strength (`1%–100%`).
  - Manage protected groups and their whitelisted/blacklisted members with resolved group names and member nicknames.

## Permissions

- `contacts:read` — Resolves group names and group member cards/nicknames for display in the member selector and settings.

## Installation

Install `murasaki010/cecilia-nsfw-guard` directly in Cecilia under **Settings → Plugins**, or download `nsfw-guard-<version>.zip` from [Releases](https://github.com/murasaki010/cecilia-nsfw-guard/releases) and drag it into the Plugins page.

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

For hot reload, enable **Developer Mode** in Cecilia, link the `dist/` directory, and run `npm run dev`.
