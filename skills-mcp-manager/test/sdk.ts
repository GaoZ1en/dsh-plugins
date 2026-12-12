/** Both development and Desktop SDKs require a separate native executor. */
import assert from 'node:assert/strict'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecutionInput, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import * as nativeExecutor from '@deepseek-ai/dsh-tool-executor-native'

/** Never launch the GUI binary for the disposable MCP server. */
export function fixtureNode(): string {
  if (!process.versions.electron) return process.execPath
  const node = process.env.MANAGER_TEST_NODE
  assert.ok(node && node.startsWith('/') && node !== process.execPath, 'Provide the absolute Node.js path for the stdio fixture')
  return node
}

export async function installExecutor(ctx: Context): Promise<void> {
  await ctx.plugin(nativeExecutor)
}

/** Submit a genuine one-call native batch and verify model-call correlation. */
export async function executeOne(ctx: Context, input: ToolExecutionInput): Promise<ToolExecutionResult> {
  const batch = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments) }],
    signal: input.signal, agent: input.agent, toolSet: input.toolSet,
  })
  assert.equal(batch.results.length, 1)
  assert.equal(batch.results[0].callId, input.callId)
  return batch.results[0].result
}
