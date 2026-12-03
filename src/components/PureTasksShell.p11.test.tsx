// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createTask, starterBoardStore } from '../lib/taskModel'
import { INTAKE_STORAGE_KEY } from '../lib/intakeQueue'
import type { TasksSessionState } from '../hooks/useTasksSession'
import type { TasksBoardApi } from '../App'

vi.mock('../hooks/useAppearance', () => ({ useAppearance: () => 'solid' }))
vi.mock('@purescience/platform-ui/bridge/react/usePlatformDeepLink', () => ({ usePlatformDeepLink: () => undefined }))
const updateTasksSettings = vi.hoisted(() => vi.fn(async (_patch: Record<string, unknown>) => ({})))
vi.mock('../bridge/platformBridge', () => ({
  updateTasksSettings,
  catalogOpen: async () => undefined,
  suggestPeople: async () => [],
  missionsAvailable: () => false,
}))

const { useTasksSession } = await import('../hooks/useTasksSession')
const { PureTasksShell } = await import('./PureTasksShell')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let latest: TasksSessionState

const board: TasksBoardApi = {
  title: 'Research Ops',
  description: '',
  status: 'filed',
  path: '/research-ops.tasks',
  savedLabel: 'Saved',
  rename: () => {},
  setDescription: () => {},
  newBoard: () => {},
  openSwitcher: () => {},
}

async function mount() {
  const store = starterBoardStore('Research Ops')
  const pid = store.projects[0].id
  store.tasks = [
    createTask(pid, 'Review specimen log', 'review'),
    createTask(pid, 'Draft quarterly plan', 'inbox'),
  ]
  function Probe() {
    latest = useTasksSession({
      initialStore: store,
      initialSettings: {},
      boardPath: board.path,
      onMutated: () => {},
    })
    return (
      <PureTasksShell
        session={latest}
        board={board}
        boards={[{ path: board.path!, name: board.title, isDraft: false, store: latest.store }]}
        boardsLoading={false}
        settings={{ place: 'board', railOpen: true }}
        onOpenBoard={() => {}}
        onNewBoard={() => {}}
      />
    )
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => root!.render(<Probe />))
}

function findButton(text: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(btn =>
    btn.textContent?.includes(text),
  )
  if (!found) throw new Error(`Button containing "${text}" not found`)
  return found
}

function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  window.localStorage.removeItem(INTAKE_STORAGE_KEY)
})

afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = null
  document.body.innerHTML = ''
})

it('shows live NLP parsed chips in QuickCapture and applies structured metadata on board create', async () => {
  await mount()
  await act(async () => findButton('+ Task').click())
  const input = document.querySelector<HTMLInputElement>('#quick-task-title')!
  await act(async () => setInput(input, 'Call Sarah tomorrow 3pm #sales !high @alex 30m'))

  const preview = document.querySelector('[data-nlp-preview]')
  expect(preview).not.toBeNull()
  expect(preview?.textContent).toContain('Call Sarah')
  expect(preview?.textContent).toContain('#sales')
  expect(preview?.textContent).toContain('@alex')
  expect(preview?.textContent).toContain('30m')

  await act(async () => findButton('Add task').click())
  const created = latest.store.tasks.find(t => t.title === 'Call Sarah')
  expect(created).toBeTruthy()
  expect(created?.priority).toBe('high')
  expect(created?.labels).toContain('sales')
  expect(created?.ownerName).toBe('alex')
  expect(created?.estimateHours).toBe(0.5)
  expect(created?.dueAt).toMatch(/^\d{4}-\d{2}-\d{2}T15:00$/)
})

it('splits a Local Ramble transcript into proposals and triages via Intake Approve & Undo', async () => {
  await mount()
  await act(async () => findButton('+ Task').click())
  await act(async () => findButton('Local Ramble').click())
  await act(async () => findButton('Try sample ramble').click())

  expect(document.querySelector('[aria-label="Extracted ramble tasks"]')?.textContent).toContain('Call Sarah about the Q4 grant budget')
  await act(async () => findButton('Send 3 to Intake Queue').click())

  // Open Intake Queue from rail/topbar
  await act(async () => findButton('Intake').click())
  expect(document.querySelector('[aria-label="Universal Intake Triage Queue"]')).not.toBeNull()

  const beforeCount = latest.store.tasks.length
  const approveBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).filter(b =>
    b.textContent?.trim() === 'Approve',
  )
  expect(approveBtns.length).toBeGreaterThanOrEqual(4)
  await act(async () => approveBtns[0].click())
  expect(latest.store.tasks.length).toBe(beforeCount + 1)

  // Undo restores proposal and removes the created card from the board
  await act(async () => findButton('Undo').click())
  expect(latest.store.tasks.length).toBe(beforeCount)
})

it('creates a Plain-English Board Rule, previews dry-run diffs, applies it, and undoes the run', async () => {
  await mount()
  await act(async () => findButton('Rules').click())
  expect(document.querySelector('[aria-label="Plain-English Local Board Rules"]')).not.toBeNull()

  // Default sentence targets Review column -> our fixture has "Review specimen log" in Review
  await act(async () => findButton('Dry-Run Preview').click())
  const dryRunBox = document.querySelector('[aria-label="Rule dry-run preview"]')
  expect(dryRunBox).not.toBeNull()
  expect(dryRunBox?.textContent).toContain('Review specimen log')
  expect(dryRunBox?.textContent).toContain('Add tag: #qa')

  await act(async () => findButton('Save & Apply').click())
  const reviewCard = latest.store.tasks.find(t => t.title === 'Review specimen log')!
  expect(reviewCard.labels).toContain('qa')
  expect(reviewCard.priority).toBe('high')

  // Undo restores exact pre-run state
  await act(async () => findButton('Undo last run').click())
  const restored = latest.store.tasks.find(t => t.title === 'Review specimen log')!
  expect(restored.labels).not.toContain('qa')
  expect(restored.priority).toBe('normal')
})
