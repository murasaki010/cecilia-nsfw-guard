# NSFW 防护 (`cecilia-nsfw-guard`)

[Cecilia](https://github.com/Wesley-Young/Cecilia) 纯渲染层外部插件，用于对指定群聊或用户发送的图片、表情包与视频封面应用高斯模糊（鼠标悬停即可清晰预览）。

## 功能特性

- **群聊顶栏一键开关**：在群聊右上角显示盾牌图标，点击即可为当前群聊开启或关闭 NSFW 防护（支持快捷键 `⌘⇧N` / `Ctrl+Shift+N`）。
- **右键对某人开启**：
  - 右键他人发送的消息或图片，选择「对「昵称」开启/关闭 NSFW 模式」。
  - 右键侧边栏中的好友或群聊会话，也可直接快捷开关。
- **纯高斯模糊 + 悬停清晰**：无格点、无确认弹窗，悬停在缩略图上平滑变清晰，移开自动恢复模糊。
- **简洁设置面板**：
  - 顶部无边框展示**原图**（左）与**模糊**（右）实时对比。
  - 单个滑槽控制**模糊程度（1%–100%）**。
  - 分类管理已开启防护的**群聊**与**用户**列表，自动解析并显示群名称、好友备注/昵称与群名片，支持手动输入号码添加或一键移除。

## 权限说明

- `contacts:read`：用于读取群名称、好友备注/昵称与群成员名片以便在设置列表与右键菜单中展示。本插件不包含主进程（`main`）代码，不访问网络，也不读写聊天记录。

## 安装

1. 在 Cecilia 的 **设置 → 插件** 中直接通过 GitHub 安装 `murasaki010/cecilia-nsfw-guard`，或从 [Releases](https://github.com/murasaki010/cecilia-nsfw-guard/releases) 下载 `media-privacy-<version>.zip` 后拖入插件设置页。
2. 确认权限后启用即可使用，后续支持应用内自动检查 GitHub Releases 更新。

## 本地开发

```bash
npm install
npm run typecheck
npm test
npm run build
```

如需热重载开发，在 Cecilia 开启 **开发者模式** 后链接 `dist/` 目录并运行 `npm run dev`。
