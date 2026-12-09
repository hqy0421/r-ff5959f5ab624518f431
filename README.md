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

1. 打开修次 1 和「展览图册」，在合同预检中确认四处展签与四项展出件数供给。玻璃风灯在两个公开展区各出现一次，内部筹备区不入刊。「展区公开票值区间」卡片按展区列出独立展品数、获准公开票值与刊出区间：水面为 0–3，岸边为 0–1。
2. 在「分页校样」打开水面或岸边展区的玻璃风灯。编辑校样仍保留展出件数零、设座否和公开材料——逐件票值继续用于原预检的栏目清点；但签发后的读者文件只在每个达标展区页交付区间（水面 0–3、岸边 0–1），不再出现 `units` 逐件栏。切到「公开简报」（未约定区间条款）后，读者仍看到该合同所需的全部逐件栏目。
3. 用图册合同打开「签发版库」，签发修次 1。通过「阅读当前版」打开静态页，也可下载读者包。读者静态页与 `edition.json` 只含两个区间单元格，参加计算的四件逐件展出件数已移除，展签等合同另行要求的明细栏目照常装订。修次 2 修改导言，区间核算不变，签发后可撤回第 2 期并恢复第 1 期。
4. 选择修次 3。河石拓片仍在校样中，待定的展签文案不计入合同供给，不能签发；其公开票值仍可核算出两个区间，但签发闸门以完整校样的合同核对为准。已签发的当前版本仍可阅读。

### 命令行交付

CLI 也可预检、签发、展开静态读者文件并独立核对。用单独的会话文件运行下面的示例。交付目录需要尚未存在。

```powershell
node scripts/cli.mjs review --draft samples/river-light-r1.json --contract catalog
node scripts/cli.mjs issue --session .runtime/cli.json --edition river-light@1 --contract catalog
node scripts/cli.mjs handoff --session .runtime/cli.json --edition river-light@1 --contract catalog --output .runtime/offline-r1
node scripts/cli.mjs audit --directory .runtime/offline-r1 --draft samples/river-light-r1.json --contract catalog
```

`offline-r1/index.html` 可直接在本机浏览器打开。`edition.json` 是读者数据，`delivery.json` 记录期次和两份文件的内容指纹。离线审查同时提供底稿与合同，可以复核公开文件和该底稿视图是否一致。`review` 默认输出精简结果，其中 `ranges` 是各展区区间核算；加 `--details yes` 可返回完整预检、装订记录、区间投影报告与投影后的读者文档。

### Chromium 验证

```powershell
$env:CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:DISCLOSURE_BUILD = '1'
npm.cmd run test:browser
```

构建结果位于 `dist/`，可通过 `node dist/scripts/start.mjs` 运行。浏览器测试自动打开本机回环工作台，使用临时浏览器配置，从实际 Chromium 采集网络应答、Resource Timing、公开页内容以及签发和撤回结果。将本地路径传给 `npm.cmd run test:browser -- <本地报告路径>` 可保存 JSON。

## 合同区间条款（展区票值小计）

合同可以在 `requirements` 之外声明可选的 `ranges` 数组（也接受单条 `range` 对象）。区间条款把一条已装订的逐件票值栏目按展区汇总成读者区间，示例（三份样本的 `catalog` 合同均已配置）：

```json
"ranges": [
  {
    "path": ["sections", "works", "units"],
    "minimum": 2,
    "label": "展区公开票值区间",
    "key": "units-range",
    "kind": "number",
    "mode": "span"
  }
]
```

- `path`：读者树中的栏目路径，末段是票值单元格的 `as` 名，前面各段是展区、作品分组的 `as` 名（与 `requirements` 的路径同一套命名）。
- `minimum`：起刊数，必须是 1–5000 的整数；按本展区内**独立展品节点**计数，同一展品在同一展区重复陈列（重复链接或重复装入）只贡献一次。同一件展品在不同展区各自陈列时，在每个本区分别计数。
- `label` / `key`：区间单元格的栏名与读者树内唯一标识；`key` 缺省为 `<末段路径>-range`，同一份合同内不得重复。
- `kind`：被汇总票值的类型，默认 `number`；`mode` 目前支持 `span`（最小–最大区间，缺省），核算报告同时保留 `total` 求和证据。

核算口径与公开装订完全一致：字典定义可见、取值可见、节点可见、链接可见且目标页视图匹配，四者全部为 `public`（或明确获准）才采用；`unclassified`、`internal`、缺失、歧义与类型不合的票值记入装订记录并排除。值为 `0` 的零票是合法数值，照样计为一份供给（例如某展区票值为 `[0, 3]` 时区间刊出为 `0–3`，只有零票时刊出 `0–0`）。

读者投影规则：签发的 `edition.json` 与 `index.html` 中，条款路径上参加计算的逐件票值单元格会被全部移除（包括未达起刊数的展区）；只有独立展品数达到 `minimum` 的展区页会新增一个 `kind: "range"` 单元格，值为 `[low, high]`，静态页与差异比对统一渲染为 `low–high`。未达起刊数的展区既不刊区间也不保留逐件票值；空页会按装订规则剪枝。区间只是票值的汇总交付，**不能替代或折算**合同 `requirements` 另行要求的展品明细（如 `sections/works/note` 至少 4 条展签）：预检与签发闸门始终针对未经区间投影的完整公开校样核算，明细条款不满足时仍然禁止签发。编辑审查接口的 `ranges` 字段返回每个展区的计数、票值清单、合计、区间与刊出结论，供「展区公开票值区间」卡片展示。

没有声明 `ranges`（或 `range`）的合同不做任何投影，读者包与历史行为逐字节一致；区间投影、规划与别名入口位于 `projection/range.mjs`，并在 `contract/range.mjs`、`publication/range.mjs` 提供转发入口。

## 底稿与职责

底稿由 `dictionary`、`nodes`、`views` 和 `contracts` 组成。合同选择一个根视图，声明精确读者栏目路径的供给要求、披露上限，以及可选的展区票值区间条款。引用、节点、字典条目和取值均需明确公开许可。重号、歧义、未分类、值类型不合和空页记录在编辑端。公开树驱动校样、合同清点与读者文件；区间投影是签发前叠加在公开树之上的读者交付层。签发会核对读者 JSON 与静态页，成功后才改变当前交付。

本机版本使用合成底稿，适合单进程编辑会话。内容指纹用于校对本地文件的一致性。离线副本一旦交付，由收件方保存和处置。
