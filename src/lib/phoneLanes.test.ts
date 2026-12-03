import { describe, expect, it } from 'vitest'
import { phoneLaneTabs, resolvePhoneLane } from './phoneLanes'
import { cloneDefaultTaskColumns, createTask, starterBoardStore } from './taskModel'

describe('phoneLaneTabs', () => {
  it('gives one tab per column with the count of shown cards in it', () => {
    const store = starterBoardStore('Fixture')
    const projectId = store.projects[0].id
    const tasks = [
      { ...createTask(projectId, 'a'), status: 'inbox' },
      { ...createTask(projectId, 'b'), status: 'inbox' },
      { ...createTask(projectId, 'c'), status: 'done' },
    ]
    expect(phoneLaneTabs(store.columns ?? [], tasks)).toEqual([
      { id: 'inbox', label: 'Inbox', count: 2, done: false },
      { id: 'doing', label: 'Doing', count: 0, done: false },
      { id: 'review', label: 'Review', count: 0, done: false },
      { id: 'done', label: 'Done', count: 1, done: true },
    ])
  })
})

describe('resolvePhoneLane', () => {
  const columns = cloneDefaultTaskColumns()
  it('keeps the chosen lane while it is on the board', () => {
    expect(resolvePhoneLane(columns, 'review')).toBe('review')
  })
  it('falls back to the inbox, then the first lane not done, then the first', () => {
    expect(resolvePhoneLane(columns, 'gone')).toBe('inbox')
    expect(resolvePhoneLane(columns.filter(column => column.id !== 'inbox'), null)).toBe('doing')
    expect(resolvePhoneLane(columns.filter(column => column.done), null)).toBe('done')
    expect(resolvePhoneLane([], null)).toBeNull()
  })
})
