# Xlp Reader (`xlp-reader`)

## Project Commands

- 先核对 Git 根目录、分支、HEAD、工作区与双远端（`origin` GitHub Public、`jiexin` Gitea Private）。读取 `package.json`、`README.md`、`CHANGE.md` 最新条目及 `.agent/handoff/LATEST_HANDOFF.md`。
- 本机校验命令：`npx tsc --noEmit`、`npm test`（Vitest）、`npm run build`。原生容器同步：`npx cap sync`。
- 本机无 Xcode/macOS 环境：移动端有代码/版本更新并推送 `main` 后，通过 GitHub Actions（`.github/workflows/build-mobile.yml`）云端自动构建 `xlp-reader-unsigned.ipa` 与 `xlp-reader-debug.apk`，并通过 `gh release create` 发布对应版本 Release。仅文档变更可附 `[skip ci]` 跳过编译。
- 每次对外输出前同步更新 `.agent/handoff/LATEST_HANDOFF.md`。

## Guidelines & Restrictions

- ✅ 默认简体中文。`CHANGE.md` 是唯一累计更新日志；`AGENTS.md` 仅记录长期命令与约束、`README.md` 仅写当前产品能力、架构与开发构建说明，二者均不留更新记录。
- ✅ 保持与桌面浏览器扩展 `xlp-universal-reader` 的跨端同步（不可变因果日志）、全量备份恢复、自定义字体、净化规则与百炼自定义音色双向同步协议互通。
- ✅ 出版物禁脚本、禁外链；EPUB 保持 `zipMod.configure({ useWebWorkers: false })` 防止 iOS WKWebView 解析挂起；表单输入保持 `font-size: 16px` 与 `maximum-scale=1.0` 防止 iOS 自动放大。
- ✅ 远程接口与百炼声音复刻 API 统一经原生 `nativeFetch`（`CapacitorHttp`）绕过 iOS WKWebView CORS；WebDAV 写入遵守强 ETag 条件保护。
- ❌ `origin`（`xlpppp/xlp-reader`）为 **Public** 仓库，严禁提交任何 API Key、Token、私有服务器 URL、签名证书或测试电子书。
- ❌ 禁止覆盖用户改动、强推、删除远端引用或擅自修改远端配置。提交使用 Conventional Commits，双远端（`origin` + `jiexin`）保持一致。
