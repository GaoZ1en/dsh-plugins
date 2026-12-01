import test from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import ToolsService from '@deepseek-ai/dsh-tools'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as nativeExecutor from '@deepseek-ai/dsh-tool-executor-native'

// This integration explicitly fails without the real rc.1 executor provider;
// no mock executor can accidentally make the legacy registry API seem valid.
test('native batch execution requires a live executor and fails closed after its unload', async () => {
  const ctx = new Context()
  new SystemPrompt(ctx, {})
  new ToolsService(ctx)
  const input = { calls: [], signal: new AbortController().signal }
  try {
    await assert.rejects(ctx.tools.execute(input), { code: 'TOOL_EXECUTOR_UNAVAILABLE' })
    const executor = ctx.plugin(nativeExecutor); await executor
    assert.deepEqual(await ctx.tools.execute(input), { results: [], additionalContexts: [], concluded: false })
    await executor.dispose()
    await assert.rejects(ctx.tools.execute(input), { code: 'TOOL_EXECUTOR_UNAVAILABLE' })
  } finally { await ctx.fiber.dispose() }
})
