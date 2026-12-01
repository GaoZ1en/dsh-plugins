# Markdown 复制增强 / Markdown copy

为 DeepSeek Harness (DSH) 提供助手正文选区复制。插件只在用户复制时读取当前选区，不改消息、会话记录或原生按钮；浏览器运行代码不加载第三方依赖，不发送网络请求。`0.1.1` 声明兼容 DSH `0.2.2-rc.1`、`0.2.2-rc.3` 和 `0.2.2-rc.5`，验证范围见 [验证记录](VERIFICATION.md)。

## 使用

安装并确认 Client 加载后，在一条已完成助手回复的正文内划选，按 `⌘C` / `Ctrl+C`，或使用浏览器的选区复制，粘贴到 Markdown 编辑器。公式读取 KaTeX 的 LaTeX 注解：行内为 `$...$`，行间为 `$$...$$`。选区落在公式中间时，复制完整公式，但屏幕上的选区不改变。

原生回复底部的复制按钮仍走 DSH 自己的数据复制路径。代码块内部划选复制原始所选代码，不加围栏；正文与代码混选时生成带语言信息的围栏。保留代码空行、缩进和尾随空格。原生代码块复制按钮不被替换。

成功转换时剪贴板事件的 `text/plain` 与 `text/markdown` 都是同一份 Markdown，不提供 HTML 载荷。普通选中文字不受同条回复中其他未选择公式的影响。

## 安装与停用

从 [GaoZ1en/dsh-plugins](https://github.com/GaoZ1en/dsh-plugins) 获取源码，通过 DSH 插件管理器安装 `markdown-copy` 子目录或从该目录生成的 `.tgz`。包名为 `@koishi/dsh-markdown-copy`，bundle 配置项 ID 为 `koishi-markdown-copy`。仓库保留已构建的 Client，直接安装子目录并不需要开发依赖；`private: true` 表示不向 npm 发布，不影响本地安装。启停和卸载均在插件管理器完成，作用于当前 profile 下的所有会话。不要为未声明的 DSH 版本绕过版本限制。

安装结果如果提示需要刷新或重启，请按提示操作。仅 Host 安装成功不代表 Client 已加载，也不代表系统剪贴板已实测。

## 明确限制

- 只处理同一条已完成助手消息中的同一个正文 Markdown 区域；跨消息、跨正文块、多选区、流式输出、推理、工具卡片、输入框及编辑区不接管。
- 选区是从已渲染结构重建 Markdown，不保证逐字等于原始 Markdown。精确原文请使用 DSH 原生整条复制按钮。
- 没有 TeX 注解、KaTeX 渲染错误、图片/附件、合并/嵌套/不完整表格或未知选区结构保留浏览器默认复制；回退结果可能仍是渲染文本。
- 整个普通表格可生成 GFM；不将局部数据行提升成表头。公式缺源码时不将 MathML 文本伪装成 LaTeX。
- 链接只使用渲染后仍存在的 href；不猜测被 DSH 移除的原始地址。代码语言无法确认时省略，不从本地化的“代码”标签猜语言。
- 不同时开启其他选区复制拦截插件；多个插件的事件顺序可能冲突。只尊重先前已 preventDefault 的复制事件，不强行抢占。
- 用户复制须由浏览器触发可写 clipboardData 的 copy 事件。异常时不取消默认复制；插件不调用 Clipboard API，也不会主动读取或覆盖系统剪贴板。

## 开发与测试

使用 Node 24 或其他满足 `engines.node` 的版本，在此目录运行：

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run check
npm pack --dry-run --ignore-scripts
```

`pnpm pack` 可以创建本地安装包；运行 `node scripts/check-package.mjs <tgz-path>` 检查实际内容。运行时没有 npm 依赖；JSDOM 与 KaTeX 仅用于测试。测试覆盖真实 KaTeX 输出、Range 选区、复制事件、模块工厂与监听清理。检查 DSH 静态前端标记的可选测试需要本机 DSH 文件，不测试 GUI 或系统剪贴板；详见 [验证记录](VERIFICATION.md)。

## English summary

Copy selections inside a single completed assistant prose region as Markdown. KaTeX annotations supply TeX, code-internal selections stay verbatim, and mixed prose/code uses fences. Native whole-reply and code buttons are unchanged. Unsupported selections retain browser default copying. No network, Host services, or conversation mutations. This is best-effort selection reconstruction, not exact original-source copying.

## License

MIT. The conversion approach references Asianfleet's `dsh-message-copy-enhance` 0.2.1; copyright and attribution are retained in THIRD_PARTY_NOTICES.md and LICENSE.
