# Xlp Reader (`xlp-reader`)

**Xlp's Universal Reader** 的跨平台独立移动客户端（**iOS 优先，同步支持 Android**），基于现代前端技术栈与 Capacitor 原生容器构建，完整支持本地与远程文件源、多格式安全阅读、跨端进度同步与全量备份、AI 辅助阅读与智能听书，并与桌面浏览器扩展 `xlp-universal-reader` 协议互通。

## 当前核心能力

- **全格式安全阅读**（出版物禁脚本、禁外链）：
  - **Markdown**（`.md` / `.markdown`）：GFM、目录大纲、代码高亮、KaTeX 数学公式、Mermaid 图表与多套阅读风格。
  - **EPUB / MOBI / AZW / AZW3**：内置固定版 Foliate-js（禁用 zip.js Web Workers 避免 iOS 挂起，支持按需懒加载与进度条），支持真水平分页、横屏双页、横屏独立左右边距避让灵动岛、自动滚动/翻页与翻页动画。
  - **PDF**（`.pdf`）：内置固定版 PDF.js 5.4.624，高清渲染、缩放、目录、页内搜索与 AI 视觉 OCR。
  - **TXT / CBZ 漫画**：TXT 自动编码检测（UTF-8 / GB18030 / UTF-16）与自定义章节规则；支持 CBZ 漫画阅读。
  - **个性化排版与净化**：12 套主题与自定义背景、自定义字体上传（上限 128 MiB，自动提取 SFNT 字体名）、内容净化规则订阅与繁简瞬时切换。
- **本地与远程文件源**：
  - 本地导入（iOS「文件」App / iCloud Drive / AirDrop / Open In），768 KiB 分块写入 App 沙盒持久化，支持直读模式、单本/批量多模式删除（仅移书架 / 删本地 / 删远端）与缓存云端卸载。
  - 远程文件源：**Seafile 原生 API**（账密换 Token、全资料库浏览、默认目录直达与共享直链上传）、**WebDAV**（强 ETag 保护）、**Memos 笔记源**、**OPDS** 与多实例 **hectorqin/reader 书源**；全部经原生 `CapacitorHttp` 绕过 iOS WKWebView CORS。
- **跨端同步与全量备份**：
  - 兼容桌面扩展不可变因果日志同步（进度、书签、批注、分类与排版预设，支持冲突可视化手工选择）。
  - 兼容桌面扩展全量备份与选择性在线恢复（书架、远程源、AI/TTS 配置、净化规则、自定义字体与自定义音色库）；凭据在 iOS 自动存入原生 Keychain，并支持 Face ID / 生物识别应用锁。
- **AI 助手与智能听书**：
  - 内置 5 大快捷 AI 阅读分析（总结本章、分析本章伏笔、总结全书、人物分析、提取角色及单角色点击深度分析）、中英互译与生词本。
  - 支持阿里云百炼（Qwen4 / MiniMax `speech-2.8-turbo` & `hd` / CosyVoice / Qwen3-TTS）、DeepSeek（含思维链）、Gemini、OpenAI 兼容与系统语音回退。
  - 支持**百炼声音复刻与自定义音色库**（本地多选音频自动合并为 24kHz 单声道 16-bit WAV、CosyVoice 复用 Seafile 自动上传生成直链、已生成音色持久化下拉与全模型云端双向同步）。

## 技术栈与目录结构

| 模块 | 技术 / 路径 |
|---|---|
| 前端框架 | React 19 + TypeScript 5 + Vite 6 + Tailwind CSS v4 + Zustand + Lucide Icons |
| 原生容器 | Capacitor 7（`ios/App/App/` Swift、`android/app/src/main/` Java/Kotlin） |
| 平台桥接 | `src/core/platform/bridge.ts`（`CapacitorHttp`、分块沙盒文件读写、Keychain、生物识别、缓存管理） |
| 阅读引擎 | `src/core/engines/book-parser.ts`、PDF.js 5.4.624、Foliate-js、`src/components/PdfReaderView.tsx`、`ComicReaderView.tsx` |
| 文件源与同步 | `src/core/sources/remote-sources.ts`、`src/core/sync/sync-engine.ts` |
| AI 与听书 | `src/core/ai-tts/providers.ts`、`src/core/ai-tts/audio-merge.ts`、`src/components/BailianVoiceCloneCard.tsx` |
| 页面与状态 | `src/pages/`（`LibraryPage`、`SourcesPage`、`ReaderPage`、`AudioPage`、`SettingsPage`）、`src/stores/app-store.ts` |
| 测试与 CI | Vitest + jsdom（`tests/`）、`.github/workflows/build-mobile.yml` |

## 本地开发与验证

```bash
npm ci
npx tsc --noEmit
npm test
npm run build
npx cap sync
```

## 云端自动构建与发布

推送至 `main` 分支或在 GitHub Actions 手动触发 **Build Mobile App (iOS IPA & Android APK)** 工作流即可自动产出：
- `xlp-reader-unsigned.ipa`（可使用 AltStore / SideStore / Sideloadly / TrollStore 安装至 iPhone / iPad）
- `xlp-reader-debug.apk`（可直接安装至 Android 设备）

## 文档分工与开源许可

- [CHANGE.md](CHANGE.md)：唯一累计版本更新日志（完整更新记录仅存放于此）。
- [AGENTS.md](AGENTS.md)：本机开发命令与长期约束（不放更新记录）。
- MIT License — 详见 [LICENSE](LICENSE) 与 [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)。
