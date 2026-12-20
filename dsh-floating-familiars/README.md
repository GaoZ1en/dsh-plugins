# 悬浮小队 · Floating familiars

公开版 `0.1.5-public.1` 仅适配 DSH `0.3.0-rc.1`。先安装并启用配套的 [Desk](../dsh-desk/README.md)，再通过 DSH 官方插件管理器安装本目录。未加载 Desk 时不另建浮层。使用每个面板自己的会话投影与运行状态，不跟随全局焦点；切换或关闭面板会释放绘制与监听。

在 Desk 中，活跃的子代理会自动化作像素动物，在当前会话可见区的上半屏游走；没有活跃子代理时不占位置。Desk 浮层只绘图，包含信封在内都不拦截点击、选字或滚动。最多同时显示四只，窄栏显示得更少，超出的活跃数量收为 `+N`。历史子代理不会入场；已入场的小动物在结束时短暂淡出，真实回信才会触发信封，不读取或转发消息正文。

系统「减少动态效果」模式只显示静态姿势；后台窗口不持续绘制。插件不写工作区、不调用模型、不发送数据。

八种动物与变种均为原创像素绘制；动作节奏参考 [PixelFX](https://github.com/patch-gg/pixelfx/blob/main/skills/pixelfx/SKILL.md) 的清晰轮廓、动作前摇、接触停顿与余势，没有复制其素材或运行库。

仓库已含构建后的客户端。开发时在本目录执行 `npm run build` 和 `npm test`，无需安装运行依赖。基础回归 22 项；另有两项可选检查，设置对应环境变量后执行，未设置时跳过：

- `DSH_SDK_ROOT`：独立 SDK 项目根目录，能从该目录解析 `@deepseek-ai/cordis` 4.2.0 和 RC.1 的 `@deepseek-ai/dsh-session`、`dsh-session-data`、`dsh-session-store`、`dsh-session-projection`、`dsh-llm`，检查会话隔离、历史回放与卸载。
- `DSH_REACT_ROOT`：能解析 `react`、`react-dom` 19.3.1 的项目根目录，用静态渲染检查客户端绑定。两项启用时共 24 项通过，不含真实窗口或动画截图验证。

新旧贡献的适用条款见 [LICENSE](LICENSE)。不附带 DSH SDK、React 或 PixelFX 工件。
