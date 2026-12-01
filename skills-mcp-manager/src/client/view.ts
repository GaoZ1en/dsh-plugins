import type { McpMutationResult, SkillSummary } from '../protocol.ts'

export function matchesQuery(query: string, ...values: (string | undefined)[]): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return !needle || values.some(value => value?.toLocaleLowerCase().includes(needle))
}

export function filterSkills(skills: SkillSummary[], query: string, filter: string): SkillSummary[] {
  return skills.filter(skill => matchesQuery(query, skill.name, skill.description)
    && (filter === 'all' || (filter === 'enabled') === skill.enabled))
}

/** The list resource handles its own errors. Its read must never hold the mutation lock or replay the write. */
export async function finishMcpMutation(write: Promise<McpMutationResult>, saved: (result: McpMutationResult) => void, reload: () => Promise<void>): Promise<void> {
  saved(await write)
  void reload()
}
