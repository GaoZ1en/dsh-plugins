# koishi 的 DSH 插件

七个面向 **DeepSeek Harness 0.3.0-rc.1** 的社区插件与预设。可按需安装，不必整套启用。这里提供的是独立整理的公开源码，不含桌面应用、原生补丁、个人配置或会话数据。

![Desk 小天文台：春夏秋冬与晨昼暮夜](dsh-desk/src/appearance/observatory.webp)

| 插件 | 公开版本 | 用途 |
| --- | --- | --- |
| [Desk 空间工作台](dsh-desk/README.md) | `0.39.2-public.1` | 多栏会话、网页、终端、Markdown 和 PDF；含四季天文台、滚动星图和数学片段。 |
| [研究与手稿预设](koishi-research-preset/README.md) | `0.7.3-public.1` | 研究、英文 LaTeX 写作、数学结果回读和可选的研究目标复审。 |
| [智能会话分组](smart-session-groups/README.md) | `0.3.0-rc.11.public.1` | 三级分组，支持手动归类与可选的模型分类。 |
| [Chat 科学计算](chat-science/README.md) | `0.1.0-rc.3.public.1` | 为官方 Chat 配置工具范围，按需开放 Python 绘图、Mathematica、图像工具和独立笔记。 |
| [Markdown 复制](markdown-copy/README.md) | `0.1.2-rc.1.public.1` | 将选中的助手正文复制成 Markdown，保留 LaTeX 公式。 |
| [安静重试](quiet-retries/README.md) | `0.2.1-rc.1.public.1` | 隐藏中间重试提示，不隐藏最终错误。 |
| [悬浮小队](dsh-floating-familiars/README.md) | `0.1.5-public.1` | 在 Desk 的会话面板里用像素动物显示活跃子代理。 |

## 安装

```sh
git clone https://github.com/GaoZ1en/dsh-plugins.git
cd dsh-plugins
```

核对 DSH 版本，先读所选插件的说明，再从 DSH 插件管理器添加对应的**子目录**，例如 `dsh-desk`。根目录不是插件。仓库已包含所需的预构建客户端；各插件的开发依赖和外部运行时见分包说明。本次不发布 npm 包。

- **Desk**：悬浮小队需先启用 Desk；其他包可独立使用。原版 DSH 不一定提供分栏工具、原生文档写回、网页持久化和定向拖放等桌面能力，安装插件不会给应用打补丁。新装不预置网页或笔记补全模型。
- **智能分组**：手动分组不需要模型。新版不再使用旧版 Desk 记忆授权；自动分类需重新开启。手动或自动分类可能将对话内容发给分类模型，请先阅读[数据范围](smart-session-groups/README.md)。
- **Chat 科学计算**：启用后会影响当前配置下已有的 Chat 会话，默认仅保留原本可用的网页搜索和抓取。新增工具逐项开启；本地 Python 依赖特定 macOS 运行时。笔记不接入已有的个人记忆库。
- **研究与手稿**：不附带计算内核或 MCP 服务。独立复审默认关闭；开启前请确认复审模型与数据范围。

## 从旧版迁移

旧版用户先备份配置、布局、草稿和本地数据。新版 Desk 不再提供原有记忆功能，不自动迁移或清理旧记录。请勿为 0.2 系列插件豁免版本检查。

[之前的完整快照](https://github.com/GaoZ1en/dsh-plugins/tree/771ff60821d26d64464e8da5ba2e75a2d51c0f0d) 面向 DSH 0.2.2-rc.5。以下两个目录仅供旧版用户参考，不属于本次更新：[Skills & MCP 管理器](skills-mcp-manager/README.md)、[独立消息样式](chatgpt-desktop-ui/README.md)。0.3 版请用官方管理功能；Desk 已包含消息样式。

## 验证与许可

[发布检查](VERIFICATION.md) 列出了测试范围及未验证项。

本次新增、且 koishi 有权授权的原创部分使用 [MIT + NO CLAUDE（MITNC-1.0）](LICENSE)，即 `LicenseRef-MITNC-1.0`。这是一份[源码可见许可](https://github.com/the-shop/mitnc)，不是 OSI 开源许可，也不是禁止商用。它排除 Anthropic 等特定主体；独立用户选用工具的边界见第 2(c) 条。

已按 MIT 发布的内容及第三方材料保留原许可，不附加上述限制。特别是 [HYG 星表与转换数据](dsh-desk/src/appearance/HYG-NOTICE.txt) 仍为 CC BY-SA 4.0。另见 [Desk 第三方声明](dsh-desk/THIRD-PARTY.md)、[智能分组上游说明](smart-session-groups/UPSTREAM.md)、[复制增强来源](markdown-copy/THIRD_PARTY_NOTICES.md) 和各包的许可文件。
