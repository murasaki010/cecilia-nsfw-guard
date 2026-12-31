# Cecilia NSFW Guard

A Gaussian blur privacy plugin for [Cecilia](https://github.com/Wesley-Young/Cecilia).

## Features

- **Per-group toggle**: Click the shield icon in any group chat header (or press `⌘⇧N` / `Ctrl+Shift+N`) to toggle NSFW blur for that group.
- **Per-user toggle**: Click any user's avatar to open their profile card (or open their contact details / right-click their conversation) and toggle **NSFW 开启 / NSFW 关闭** across both group and private chats.
- **Hover to preview**: Media thumbnails (images, stickers, and video covers) blur smoothly with Gaussian blur and reveal on hover.
- **Settings panel**:
  - Live side-by-side preview comparing the original and blurred image.
  - Adjustable blur strength (`1%–100%`).
  - Manage protected groups and users with resolved nicknames, group names, and quick add/remove controls.

## Permissions

- `contacts:read` — Resolves group names, friend remarks/nicknames, and group member cards for display in settings and context menus.

## Installation

Install `murasaki010/cecilia-nsfw-guard` directly in Cecilia under **Settings → Plugins**, or download `media-privacy-<version>.zip` from [Releases](https://github.com/murasaki010/cecilia-nsfw-guard/releases) and drag it into the Plugins page.

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

For hot reload, enable **Developer Mode** in Cecilia, link the `dist/` directory, and run `npm run dev`.
