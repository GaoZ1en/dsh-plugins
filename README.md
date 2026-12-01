# koishi 的 DSH 插件

八个供 DeepSeek Harness 使用的社区插件。此次公开快照主要面向 **DSH 0.2.2-rc.5**；不是官方插件，也不保证其他版本兼容。

| 插件 | 版本 | 功能 |
| --- | --- | --- |
| [Desk](dsh-desk/README.md) | `0.29.0-public.1` | 把会话、网页、终端和文档放进可切换的桌面 |
| [研究预设](koishi-research-preset/README.md) | `0.4.9-public.1` | 面向研究与英文 LaTeX 写作的 Agent 预设、数学工具配置和上下文恢复 |
| [智能会话分组](smart-session-groups/README.md) | `0.3.0-rc.7.public.1` | 在工作区按三级组织会话；支持 AI 建议和可持久保留的手动归类 |
| [Markdown 复制](markdown-copy/README.md) | `0.1.1` | 复制选中的助手正文为 Markdown，并保留 LaTeX 源码 |
| [Skills & MCP 管理器](skills-mcp-manager/README.md) | `0.2.2-koishi.4.public.1` | 管理 DSH 使用的本地 Skills 和 MCP 连接 |
| [消息样式](chatgpt-desktop-ui/README.md) | `0.2.13` | 蓝紫配色与思考区细边框，保留原生消息操作 |
| [安静重试](quiet-retries/README.md) | `0.2.0` | 隐藏模型重试提示，保留最终失败和正常回复 |
| [悬浮小队](dsh-floating-familiars/README.md) | `0.1.4` | 把活跃子代理画成 Desk 会话里的像素小动物 |

## 安装

```sh
git clone https://github.com/GaoZ1en/dsh-plugins.git
cd dsh-plugins
```

按所选插件的 README 准备依赖，再通过 DSH 官方插件管理器**分别安装插件子目录**。仓库根目录不是可安装的 bundle；本次发布源码，不发布 npm。

- 悬浮小队依赖 Desk 的会话浮层。Desk 在原版 DSH 上可用的功能和依赖额外桌面能力的功能，请见 [Desk 说明](dsh-desk/README.md)；本仓库不提供桌面应用补丁。
- 研究预设不附送数学 MCP 服务或计算内核。先按 [研究预设说明](koishi-research-preset/README.md) 配置；工具结果及恢复记录可能包含研究内容，请按私人资料管理。

构建与回归的范围见 [发布检查](VERIFICATION.md)。koishi 原创部分使用 [MIT](LICENSE)；各插件附有适用的上游许可证与署名。
