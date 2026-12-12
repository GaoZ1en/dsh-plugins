import type { McpMutationResult, SkillSummary } from '../protocol.ts'
import { SkillsMcpApiError } from './api.ts'

export function matchesQuery(query: string, ...values: (string | undefined)[]): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return !needle || values.some(value => value?.toLocaleLowerCase().includes(needle))
}

export function filterSkills(skills: SkillSummary[], query: string, filter: string): SkillSummary[] {
  return skills.filter(skill => matchesQuery(query, skill.name, skill.description)
    && (filter === 'all' || (filter === 'enabled') === skill.enabled))
}

/** Name conflicts use the same error as stale revisions. Re-read, never re-submit. */
export async function refreshOnConflict(write: Promise<McpMutationResult>, reload: () => Promise<void>): Promise<McpMutationResult> {
  try { return await write }
  catch (error) {
    if (error instanceof SkillsMcpApiError && ['CONFLICT', 'NOT_FOUND', 'READ_ONLY'].includes(error.code)) void reload()
    throw error
  }
}

/** The list resource handles its own errors. Its read must never hold the mutation lock or replay the write. */
export async function finishMcpMutation(write: Promise<McpMutationResult>, saved: (result: McpMutationResult) => void, reload: () => Promise<void>): Promise<void> {
  saved(await write)
  void reload()
}
