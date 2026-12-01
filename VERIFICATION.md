# 发布检查

当前公开快照以 DSH **0.2.2-rc.5** 为主要验证目标。包清单和各插件 README 给出更具体的兼容范围。可选的 Desktop 检查只读取测试所需的本机发行工件，不改运行中的应用或配置。不保证其他系统、其他发行版或所有界面组合的行为。

| 插件 | 从对应子目录验证 |
| --- | --- |
| [Desk](dsh-desk/README.md) | 重建客户端；548 项 Node 测试通过，另有 4 项在 Desktop 工件环境通过 |
| [研究预设](koishi-research-preset/README.md) | 语法检查与 151 项测试通过，含离线 Desktop SDK 测试 |
| [智能会话分组](smart-session-groups/README.md) | 重建客户端；DSH rc.5 SDK 下 289 项通过、4 项仅适用 rc.1 而跳过；另有 51 项离线 Chromium 检查通过 |
| [Markdown 复制](markdown-copy/VERIFICATION.md) | 重建客户端；提供 Desktop 工件时 81 项测试通过 |
| [Skills & MCP 管理器](skills-mcp-manager/README.md) | 按冻结锁文件安装、类型检查和构建；100 项测试通过 |
| [消息样式](chatgpt-desktop-ui/VERIFICATION.md) | 重建客户端；提供 Desktop 工件时 40 项测试通过 |
| [安静重试](quiet-retries/README.md) | 生命周期与 Desktop 聊天数据结构共 5 项测试通过 |
| [悬浮小队](dsh-floating-familiars/README.md) | 重建客户端；21 项测试通过 |

各包另做 `npm pack --dry-run --ignore-scripts`，检查文件范围、入口和许可证。发布前更新了会话分组的 Zod 和管理器的 YAML 运行依赖；这两个包的生产依赖审计均未报告已知漏洞。会话分组固定的历史开发 SDK 仍有审计告警，仅在隔离的构建和测试环境中使用，不随插件打包。公开内容是插件源码、必要的客户端构建产物和有明确许可的依赖，不含整个 DSH 桌面应用、桌面补丁、个人笔记、会话历史或本机配置。功能依赖和未覆盖的交互见各包说明；通过自动化测试不等于完成生产环境手动验收。
