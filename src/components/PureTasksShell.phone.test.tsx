// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createTask, starterBoardStore } from '../lib/taskModel'
import type { TasksSessionState } from '../hooks/useTasksSession'
import type { TasksBoardApi } from '../App'

vi.mock('../hooks/useAppearance', () => ({ useAppearance: () => 'solid' }))
vi.mock('@purescience/platform-ui/bridge/react/usePlatformDeepLink', () => ({ usePlatformDeepLink: () => undefined }))
const updateTasksSettings = vi.hoisted(() => vi.fn(async (_patch: Record<string, unknown>) => ({})))
vi.mock('../bridge/platformBridge', () => ({ updateTasksSettings, catalogOpen: async () => undefined, suggestPeople: async () => [], missionsAvailable: () => false }))
const { useTasksSession } = await import('../hooks/useTasksSession')
const { PureTasksShell } = await import('./PureTasksShell')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let latest: TasksSessionState
const board: TasksBoardApi = { title: 'Phone board', description: '', status: 'filed', path: '/phone.tasks', savedLabel: 'Saved', rename: () => {}, setDescription: () => {}, newBoard: () => {}, openSwitcher: () => {} }

async function mount(phone: boolean) {
  const store = starterBoardStore('Phone board')
  const projectId = store.projects[0].id
  store.tasks = [
    { ...createTask(projectId, 'Inbox one'), status: 'inbox' },
    { ...createTask(projectId, 'Inbox two'), status: 'inbox' },
    { ...createTask(projectId, 'Doing one'), status: 'doing' },
  ]
  function Probe() {
    latest = useTasksSession({ initialStore: store, initialSettings: {}, boardPath: board.path, onMutated: () => {} })
    return <PureTasksShell session={latest} board={board} boards={[]} boardsLoading={false} settings={{ place: 'board', railOpen: false }} onOpenBoard={() => {}} onNewBoard={() => {}} phone={phone} />
  }
  const container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  await act(async () => root!.render(<Probe />))
}
const tabs = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="Lanes"] [role="tab"]'))
const columns = () => Array.from(document.querySelectorAll('section[aria-label]')).map(section => section.getAttribute('aria-label'))
function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = null; document.body.innerHTML = '' })

it('on a phone shows one compact bar, a lane strip with counts and a single column', async () => {
  await mount(true)
  expect(document.querySelectorAll('[data-mobile-bar]')).toHaveLength(1)
  expect(document.querySelector('[aria-label="Views"]')).toBeNull() // the desktop top bar is gone
  expect(tabs().map(tab => tab.textContent)).toEqual(['Inbox2', 'Doing1', 'Review0', 'Done0'])
  expect(tabs()[0].getAttribute('aria-selected')).toBe('true')
  expect(columns()).toEqual(['Inbox'])
  await act(async () => tabs()[1].click())
  expect(tabs()[1].getAttribute('aria-selected')).toBe('true')
  expect(columns()).toEqual(['Doing'])
  expect(document.querySelector('#phone-lane')?.textContent).toContain('Doing one')
})

it('the quick-add bar creates the task in the selected lane on Enter and on Add', async () => {
  await mount(true)
  await act(async () => tabs()[2].click()) // Review
  const input = document.querySelector<HTMLInputElement>('[data-phone-quick-add] input')!
  expect(input.getAttribute('aria-label')).toBe('New task in Review')
  await act(async () => type(input, 'Check the copy'))
  await act(async () => { input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) // Enter submits the form
  expect(latest.store.tasks.find(task => task.title === 'Check the copy')?.status).toBe('review')
  expect(input.value).toBe('')
  await act(async () => type(input, 'Second pass'))
  await act(async () => document.querySelector<HTMLButtonElement>('[data-phone-quick-add] button[type="submit"]')!.click())
  expect(latest.store.tasks.find(task => task.title === 'Second pass')?.status).toBe('review')
  expect(tabs()[2].textContent).toBe('Review2')
})

it('a status filter brings its lane up and points quick-add at it', async () => {
  await mount(true)
  expect(tabs()[0].getAttribute('aria-selected')).toBe('true') // Inbox by default
  await act(async () => latest.setFilters({ ...latest.filters, status: 'doing' }))
  expect(tabs().find(tab => tab.getAttribute('aria-selected') === 'true')?.dataset.laneId).toBe('doing')
  expect(columns()).toEqual(['Doing'])
  expect(document.querySelector('#phone-lane')?.textContent).toContain('Doing one')
  const input = document.querySelector<HTMLInputElement>('[data-phone-quick-add] input')!
  expect(input.getAttribute('aria-label')).toBe('New task in Doing')
  await act(async () => type(input, 'Filtered add'))
  await act(async () => { input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(latest.store.tasks.find(task => task.title === 'Filtered add')?.status).toBe('doing')
  // the lane can still be changed by hand while the filter stands
  await act(async () => tabs()[0].click())
  expect(tabs()[0].getAttribute('aria-selected')).toBe('true')
})

it('offers + Column on a non-empty phone board and shows the new lane', async () => {
  await mount(true)
  const add = document.querySelector<HTMLButtonElement>('button[data-phone-add-column]')!
  expect(add).not.toBeNull()
  expect(add.closest('[role="tablist"]')).toBeNull() // beside the tabs, not inside the tablist
  expect(add.textContent).toBe('Column')
  await act(async () => add.click())
  const field = document.querySelector<HTMLInputElement>('input[data-phone-add-column]')!
  expect(field.getAttribute('aria-label')).toBe('New column name')
  await act(async () => type(field, 'Blocked'))
  await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  expect(tabs().map(tab => tab.textContent)).toContain('Blocked0')
  expect(tabs().find(tab => tab.getAttribute('aria-selected') === 'true')?.textContent).toBe('Blocked0')
  expect(document.querySelector('button[data-phone-add-column]')).not.toBeNull()
})

it('keeps the desktop board untouched without the phone layout', async () => {
  await mount(false)
  expect(document.querySelector('[data-mobile-bar]')).toBeNull()
  expect(document.querySelector('[aria-label="Lanes"]')).toBeNull()
  expect(columns()).toEqual(['Inbox', 'Doing', 'Review', 'Done'])
})
