# koishi 的 DSH 插件

八个供 DeepSeek Harness 使用的社区插件。此次公开快照主要面向 **DSH 0.2.2-rc.5**；不是官方插件，也不保证其他版本兼容。

| 插件 | 版本 | 功能 |
| --- | --- | --- |
| [Desk](dsh-desk/README.md) | `0.33.1-public.1` | 多栏会话、网页、终端与文档；可调布局与外观，按会话选择记忆权限 |
| [研究与手稿预设](koishi-research-preset/README.md) | `0.6.2-public.1` | 数学验证、英文 LaTeX 写作、上下文恢复与可选的研究目标复审 |
| [智能会话分组](smart-session-groups/README.md) | `0.3.0-rc.9.public.1` | 三级分组，支持手动归类和经 Desk 授权的 AI 整理 |
| [Markdown 复制](markdown-copy/README.md) | `0.1.1` | 复制选中的助手正文为 Markdown，并保留 LaTeX 源码 |
| [Skills & MCP 管理器](skills-mcp-manager/README.md) | `0.2.2-koishi.5.public.1` | 管理 Skills 和 MCP；编辑草稿可保留，保存前检查版本冲突 |
| [独立消息样式](chatgpt-desktop-ui/README.md) | `0.2.13` | 仅供不使用 Desk 的用户；新版 Desk 已内置配色与思考区样式 |
| [安静重试](quiet-retries/README.md) | `0.2.0` | 隐藏模型重试提示，保留最终失败和正常回复 |
| [悬浮小队](dsh-floating-familiars/README.md) | `0.1.4` | 把活跃子代理画成 Desk 会话里的像素小动物 |

## 安装

```sh
git clone https://github.com/GaoZ1en/dsh-plugins.git
cd dsh-plugins
```

按所选插件的 README 准备依赖，再通过 DSH 官方插件管理器**分别安装插件子目录**。仓库根目录不是可安装的 bundle；本次发布源码，不发布 npm。

- **使用 Desk**：请先禁用独立消息样式。悬浮小队依赖 Desk。原版 DSH 的文件预览与可选原生读写桥接有区别，详见 [Desk 说明](dsh-desk/README.md)；本仓库不提供桌面应用或补丁。
- **使用智能分组**：手动归类不需要 Desk。AI 整理需要配套新版 Desk 和会话授权。记忆默认关闭，开启并不自动启用 AI 整理。授权后，召回内容可能发给对话模型；另行启用 AI 整理会把符合条件的对话发给分类模型。详见[权限说明](smart-session-groups/README.md#desk-记忆权限与-ai-整理)。
- **使用研究预设**：不附带数学 MCP 服务或计算内核。独立复审默认关闭，未预设模型。请先阅读[复审和数据范围](koishi-research-preset/README.md)；工具结果及恢复记录可能包含研究内容，应按私人资料管理。
- **从源码安装管理器**：先按[构建说明](skills-mcp-manager/README.md#build-from-source)生成客户端与 Host 入口。

构建与回归的范围见 [发布检查](VERIFICATION.md)。koishi 原创部分使用 [MIT](LICENSE)；各插件附有适用的上游许可证与署名。
