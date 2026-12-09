# PreviewDisclosure · 发布校样室

展览通讯编辑部用同一份合成底稿生成公开简报和展览图册。工作台先装订公开视图，再核对实收栏目与合同，最后签发静态 HTML 和读者 JSON。编辑审查、签发和读者阅读都在本机进行。

## Windows 本机运行

需要 Node.js 22.15 或更新版本，浏览器验证使用本机 Google Chrome 或 Chromium Edge。应用没有 npm 依赖。以下命令从本目录运行。

```powershell
npm.cmd ci --offline
npm.cmd test
npm.cmd run build
npm.cmd start
```

打开本机地址 http://127.0.0.1:4179。可用 `$env:PORT = '4180'` 改端口，默认将导入底稿和已签发期次保存在 `.runtime/session.json`。使用 `DISCLOSURE_SESSION` 可指定另一份本地会话。每份会话文件由一个编辑进程写入。

### 走一遍样本

1. 打开修次 1 和「展览图册」，在合同预检中确认四处展签。玻璃风灯在两个公开展区各出现一次，内部筹备区不入刊。
2. 在「分页校样」打开水面或岸边展区的玻璃风灯。图册保留展出件数零、设座否和公开材料。切到「公开简报」后读者仅看到该合同所需的栏目。
3. 用图册合同打开「签发版库」，签发修次 1。通过「阅读当前版」打开静态页，也可下载读者包。修次 2 修改导言，签发后可撤回第 2 期并恢复第 1 期。
4. 选择修次 3。河石拓片仍在校样中，待定的展签文案不计入合同供给，不能签发。已签发的当前版本仍可阅读。

### 命令行交付

CLI 也可预检、签发、展开静态读者文件并独立核对。用单独的会话文件运行下面的示例。交付目录需要尚未存在。

```powershell
node scripts/cli.mjs review --draft samples/river-light-r1.json --contract catalog
node scripts/cli.mjs issue --session .runtime/cli.json --edition river-light@1 --contract catalog
node scripts/cli.mjs handoff --session .runtime/cli.json --edition river-light@1 --contract catalog --output .runtime/offline-r1
node scripts/cli.mjs audit --directory .runtime/offline-r1 --draft samples/river-light-r1.json --contract catalog
```

`offline-r1/index.html` 可直接在本机浏览器打开。`edition.json` 是读者数据，`delivery.json` 记录期次和两份文件的内容指纹。离线审查同时提供底稿与合同，可以复核公开文件和该底稿视图是否一致。

### Chromium 验证

```powershell
$env:CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:DISCLOSURE_BUILD = '1'
npm.cmd run test:browser
```

构建结果位于 `dist/`，可通过 `node dist/scripts/start.mjs` 运行。浏览器测试自动打开本机回环工作台，使用临时浏览器配置，从实际 Chromium 采集网络应答、Resource Timing、公开页内容以及签发和撤回结果。将本地路径传给 `npm.cmd run test:browser -- <本地报告路径>` 可保存 JSON。

## 底稿与职责

底稿由 `dictionary`、`nodes`、`views` 和 `contracts` 组成。合同选择一个根视图，声明精确读者栏目路径的供给要求和披露上限。引用、节点、字典条目和取值均需明确公开许可。重号、歧义、未分类、值类型不合和空页记录在编辑端。公开树驱动校样、合同清点与读者文件。签发会核对读者 JSON 与静态页，成功后才改变当前交付。

本机版本使用合成底稿，适合单进程编辑会话。内容指纹用于校对本地文件的一致性。离线副本一旦交付，由收件方保存和处置。
