import type { SuiteTask, TaskColumn } from '../types'

export interface PhoneLaneTab {
  id: string
  label: string
  count: number
  done: boolean
}

/** The phone's lane strip: one pill per visible column, each with how many of the shown cards are in it. */
export function phoneLaneTabs(columns: readonly TaskColumn[], tasks: readonly SuiteTask[]): PhoneLaneTab[] {
  const counts = new Map<string, number>()
  for (const task of tasks) counts.set(task.status, (counts.get(task.status) ?? 0) + 1)
  return columns.map(column => ({ id: column.id, label: column.label, count: counts.get(column.id) ?? 0, done: Boolean(column.done) }))
}

/**
 * Which lane the phone shows: the one chosen if it is still on the board, else the inbox, else the first lane that is not
 * done, else the first. Null only when the board has no visible column.
 */
export function resolvePhoneLane(columns: readonly TaskColumn[], chosen: string | null | undefined): string | null {
  if (chosen && columns.some(column => column.id === chosen)) return chosen
  return (columns.find(column => column.id === 'inbox') ?? columns.find(column => !column.done) ?? columns[0])?.id ?? null
}
