# 安静重试 · Quiet Retries

隐藏 DSH 聊天里的模型重试提示，同时保留最终错误、正常回复及 DSH 内部的重试处理。关闭插件后恢复原来的显示。

公开版 `0.2.1-rc.1.public.1` 仅适配 DSH `0.3.0-rc.1`。通过 DSH 官方插件管理器安装本目录，无需构建或安装运行依赖。新旧贡献的适用条款见 [LICENSE](LICENSE)。

本版只包裹 Chat 中 `model-retry` 的 `buildViewNode`，在原生分组前隐藏重试行，不吞掉中断回复的重置信号。若定义不可写，或缺少独立的错误、输出上限定义，插件会拒绝接管。此接口并非稳定的扩展契约，请勿豁免版本检查。

## 回归

默认运行语法检查和 4 项生命周期回归。另有 8 项可选检查，使用外部 RC.1 SDK 的原生分组、历史分页、停用恢复和终态错误处理。设置 `DSH_SDK_ROOT` 指向可信的独立项目根目录；该项目需能解析 `@deepseek-ai/cordis` 4.2.0，以及带 TypeScript 源码的 `@deepseek-ai/dsh-client-ui-chat` 和 `@deepseek-ai/dsh-client-ui-conversation` 0.3.0-rc.1。Node 26 已移除所需的 TypeScript 转换模式；请用 Node 24.22.3，或通过 `DSH_TEST_NODE24` 指定 Node 24 可执行文件。

```sh
npm test --ignore-scripts
DSH_SDK_ROOT=/path/to/sdk-project npm test --ignore-scripts
```

完整回归 12 项通过。测试仅使用合成事件，不含真实页面的槽优先级和排版验证；本仓库不分发 SDK 或官方客户端工件。
