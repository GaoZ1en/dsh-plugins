# 验证记录 — 0.2.13

- Node.js 的 `npm run check` 重新生成 `lib/client.js`，通过 JavaScript 语法检查与 35 项独立测试；5 项需要 Desktop 工件的测试默认跳过。生成的客户端与对应的 0.2.13 安装工件逐字节一致。
- 在 macOS arm64 上用 DSH **0.2.2-rc.5** 随附的 Electron 以 Node 模式运行整个测试集：40 项通过，无跳过。可选检查读取本机配色消费链、窗口框架、输入框和用户消息工件，并用真实 Cordis 与 SlotRegistry 验证注册及卸载；不是运行中界面的测试。
- `npm pack --dry-run --ignore-scripts` 确认包包含构建输出、Host 入口、清单、补丁、双语元数据、原创 SVG 图标及许可证和文档，不含测试、开发输入、浏览器快照或第三方运行时。
- `engines.dsh` 只列出 **0.2.2-rc.1、0.2.2-rc.3 或 0.2.2-rc.5**；本次没有重新验证 rc.1、rc.3、其他平台或实际窗口像素／点击。快照验证不需要安装插件、修改桌面应用或更改配置。

## 运行可选的 Desktop 测试

只使用可信的 DSH Desktop 发行工件。`DSH_SDK_ROOT` 指向工件中包含 `node_modules/` 的 `dsh` 运行时根目录，`DSH_INSTALL_DIR` 指向其 `@deepseek-ai/dsh` CLI 包。在目录路径经过 ASAR 时，使用该发行版随附的 Electron，而不是普通 Node。把下面两个占位路径替换为自己的安装位置：

```sh
runtime=/path/to/app.asar/dsh
electron=/path/to/dsh-electron
ELECTRON_RUN_AS_NODE=1 \
  DSH_SDK_ROOT="$runtime" \
  DSH_INSTALL_DIR="$runtime/node_modules/@deepseek-ai/dsh" \
  "$electron" --test test/*.test.mjs
```

Desktop 测试在运行时借用本机工件中的 Acorn、Cordis 与客户端代码；这些内容没有复制到本仓库或软件包中。
