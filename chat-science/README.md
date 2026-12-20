# 聊天 · 科学计算（Chat science）

面向 **DeepSeek Harness 0.3.0-rc.1** 的社区 Host 插件，使用原生工具注册表。它不创建预设、不改官方 Chat 的提示词，也不改变其他预设。安装后会限制当前配置中所有 `chat` 会话的工具，包括已有会话。**默认只保留原本可用的 `web_search` 和 `web_fetch`**，并不默认开放本机计算、文件或外部服务。若你依赖 Chat 继承的其他工具，请先在单独配置中试用。

## 安装与启用

1. 检查本目录的源码和 `cordis.patch.yml`。可在安装前把本地副本中所需功能的 `false` 改成 `true`，无需修改 DSH 或其配置文件。不要添加令牌或个人路径。下面的开关作用于整个配置，不是逐次授权。
2. 在 DSH「插件 → 添加插件」选择本目录 `chat-science`，而不是仓库根目录。无需构建或安装开发依赖。不要同时安装同名的其他版本。
3. 确认插件已激活，选择 Chat 预设新建会话。例如仅启用 `python` 后，请它用 Python 绘制正弦曲线。若不需要工具过滤，请在插件管理器禁用或卸载；这会恢复原有工具继承关系，不会删除笔记、临时图或历史记录。

| 开关（默认均为 `false`） | 开启后的权限和注意事项 |
| --- | --- |
| `python` | 开放 `chat_python` 和仅限其输出的 `present`。本地执行模型生成的代码，需要下述固定运行时。 |
| `mathematica` | 仅允许宿主已注册的 `mcp__mathematica__evaluate_mathematica`。不安装或连接服务器。代码会发送给该服务，**不在 Python 沙箱内**；文件、网络和进程权限由服务器决定，只可使用可信、受限的服务。 |
| `images` | 允许宿主已有的 `codex_image_generate`，沿用其账户、设置和额度。提示词及参考图会发送给外部服务，可能付费。拒绝本地参考图片路径；上传图片后使用附件 ID，附件归属检查由该工具负责。 |
| `readNotes` | 用户直接发起的主 Chat 轮次可用 `chat_memory_read` 读取独立笔记。内容会进入会话历史并发给当前模型。 |
| `writeNotes` | 还需同时启用 `readNotes`。允许 `chat_memory_edit` 新建笔记或修改先前读取的唯一局部原文。受现有文件权限限制，不请求提权。 |

插件信任本机 Host、注册工具及运行时，不防御恶意插件。默认联网仍通过原有服务。只有主 Chat 能获得新增工具；子代理和侧会话不获得它们。笔记另有轮次来源限制，但其他已开启的功能在复用主会话时也可能由自动任务使用。工具描述要求按用户请求使用笔记，不是每次调用都弹窗确认。不要放入密钥或敏感信息。插件未加载或被禁用时，过滤不生效；这不是独立的系统安全边界。

### 本地计算与交付

仅支持 macOS 标准安装的 SageMath 10.9 应用所带 Python 3.14（不是 Sage MCP）。固定使用系统 Applications 目录下的该运行时，不搜索 PATH 或项目环境。依赖 macOS `libsandbox`，接口可能随系统版本变化；解释器缺失或隔离失败会报错，不降级为普通执行。请只在可信环境中启用。

每个单元使用独立临时目录和进程，在运行输入代码前启用拒绝优先的系统策略；只允许读运行时和必要系统库、在临时工作目录内读写，不允许联网、启动进程或访问项目。支持 NumPy、SciPy、SymPy、mpmath 和 Matplotlib。最多两个并发单元；每次 32 KiB 源码、15 秒 CPU、20 秒墙钟、24 KiB 文本、一个不超过 2 MiB / 800 万像素的 PNG。没有虚拟机、总内存或总磁盘用量配额，不适合不可信的任意代码。

`present` 检查当前 Agent 在本次加载中生成的单个 PNG 的路径、大小和摘要。图保留在系统临时目录，路径会进入模型上下文和会话；交付不是永久快照，文件可能在打开前变化或被清理。

### 独立笔记

按需自行准备 `~/.dsh-chat-science/`，它由同一系统用户的会话共享。可准备 `summary.md`（默认读取）、`index.md`、`notes/*.md`、`archives/*.md`，不自动迁移、注入或扫描其他笔记库。默认检索索引和主题笔记，归档须明确指定。仅允许直接子级 Markdown，拒绝链接；最多 64 个文件、24 条匹配，每文件 512 KiB。仅 `notes/` 可新建，`notes/` 与已有 `summary.md` 可局部修改，索引与归档只读。工作区写入策略通常不允许改用户目录，不要为此放宽全局权限。

## 开发验证

在本目录用 Node 26、Bash 和隔离的测试 SDK；以下安装仅供开发，不要放入要分发的目录。无对应 macOS 运行时会跳过实际 Python 与交付测试。

```bash
mkdir -p .verify/tmp
npm install --no-fund --no-audit --ignore-scripts --no-save --prefix "$PWD/.verify" @deepseek-ai/{dsh-tools,dsh-scope,dsh-agent-preset-registry,dsh-agent-preset,dsh-tool-registry-native,dsh-tool-web,dsh-web-app,dsh-attachment-local,dsh-mcp-client,dsh-tool-present,dsh-base,dsh-persona,dsh-system-prompt,dsh-latest-reminder}@0.3.0-rc.1
TMPDIR="$PWD/.verify/tmp" node --test tests/*.test.js
```

测试直接解析独立安装的官方 Chat 补丁，通过原生 Loader、工具与会话链验证默认拒绝、逐项开启、切换预设、隔离及图表交付。使用离线模型、合成文件和模拟外部工具，不请求真实账户或网络服务。已有测试依赖可通过 `CHAT_TEST_SDK` 指向包含 `node_modules` 的可信目录。

## 来源与许可

本插件原创部分见 [LICENSE](LICENSE)。[DSH](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.1) 的相关 SDK 与 Schemastery 由宿主提供（目标版本包标注 MIT），测试时单独安装；不附带官方实现、Chat 预设、提示词或第三方插件代码。SageMath、Python 及科学计算库、Mathematica 和图像服务均需另备，遵循各自的许可与使用条款。
