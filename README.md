# Xlp Reader (`xlp-reader`)

**Xlp's Universal Reader** 的跨平台移动客户端（**iOS 优先，同步支持 Android**），基于最新现代前端技术栈与原生容器构建，完整支持本地与远程文件源、多格式安全阅读、跨端进度同步、AI 辅助阅读与智能听书，并与桌面浏览器扩展（S215+）协议互通。

## 核心特性

- **现代前端 + 原生能力**：React 19 + TypeScript 5 + Vite 6 + Tailwind CSS v4 + Capacitor 7（iOS Swift / Android Kotlin）。
- **全格式安全阅读**（出版物禁脚本、禁外链）：
  - **Markdown**（`.md` / `.markdown`）：GFM、目录大纲、代码高亮、KaTeX 数学公式、Mermaid 图表。
  - **EPUB**（`.epub`）：内置固定版 Foliate-js，流式排版、目录、全文搜索、书签与划词批注。
  - **MOBI / AZW / AZW3**：无 DRM 电子书章节与插图解析。
  - **PDF**（`.pdf`）：内置固定版 PDF.js 5.4.624，高清渲染、缩放、PDF 目录与页内文字搜索。
  - **TXT**（`.txt`）：自动编码检测（UTF-8 / GB18030 / UTF-16）与智能中文章节切分。
- **本地与远程文件源**：
  - 本地导入（iOS「文件」App / iCloud Drive / AirDrop / Open In），原书持久化于 App 沙盒文件系统，避免被 iOS 清理。
  - 远程文件源：**Seafile 原生 API**（支持账密一次性换取 Token）、**WebDAV**（强 ETag 保护）、**Memos 笔记源**；移动端通过原生 HTTP 桥接彻底绕过 CORS 限制。
- **跨端同步与全量备份**：
  - 兼容桌面扩展 S215 不可变因果日志同步（进度、书签、批注、收藏分类、排版预设），冲突可视化手工选择。
  - 兼容桌面扩展 S208 全量备份（`/xlp-reader-backup`），新设备一键拉取书架、配置与缓存书籍；凭据在 iOS 自动存入原生 Keychain。
- **AI 助手与智能听书**：
  - 支持阿里云百炼（Qwen4 / MiniMax `speech-2.8-turbo` & `hd` / CosyVoice / Qwen3-TTS）、DeepSeek 原生（含思维链）、Gemini、OpenAI 兼容及本机/局域网语音端点，支持跨配置复用 API Key 与锁屏媒体控制。

## 本地开发与验证

```bash
npm ci
npm test
npm run build
npx cap sync
```

## 云端自动编译 iOS `.ipa` 与 Android `.apk`

推送至 `main` 分支或在 GitHub Actions 手动触发 **Build Mobile App (iOS IPA & Android APK)** 工作流即可自动产出：
- `xlp-reader-unsigned.ipa`（可使用 AltStore / SideStore / Sideloadly / TrollStore 安装至 iPhone / iPad）
- `xlp-reader-debug.apk`（可直接安装至 Android 设备）

## 开源许可

MIT License — 详见 [LICENSE](LICENSE) 与 [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)。
