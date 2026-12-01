import type { SkillSummary } from '../protocol.ts'

export function matchesQuery(query: string, ...values: (string | undefined)[]): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return !needle || values.some(value => value?.toLocaleLowerCase().includes(needle))
}

export function filterSkills(skills: SkillSummary[], query: string, filter: string): SkillSummary[] {
  return skills.filter(skill => matchesQuery(query, skill.name, skill.description)
    && (filter === 'all' || (filter === 'enabled') === skill.enabled))
}
