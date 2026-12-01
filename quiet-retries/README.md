# 安静重试 · Quiet Retries

隐藏 DSH 聊天里的模型重试提示，同时保留最终错误、正常回复及 DSH 内部的重试处理。关闭插件后恢复原来的显示。

通过 DSH 官方插件管理器安装本目录。此版本针对 DSH `0.2.2-rc.3` 和 `0.2.2-rc.5`，不保证其他版本兼容。

```sh
node --test projection-lifetime.test.mjs
# 可选：在 Desktop DSH 的工具环境与安装版本中验证实际聊天数据结构
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test tests/native-grouping.test.mjs
```

本插件不需要额外构建，也不改变模型重试策略。
