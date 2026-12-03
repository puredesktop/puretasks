import { describe, expect, it } from 'vitest'
import { createTask, starterBoardStore } from './taskModel'
import {
  defaultStarterProposals,
  enqueueFromNlpText,
  enqueueFromRambleTranscript,
  findPotentialDuplicate,
  ingestCrossAppPayloads,
  loadIntakeQueueState,
  proposalToTaskPatch,
  resolveProposalApprove,
  resolveProposalDismiss,
  resolveProposalSchedule,
  saveIntakeQueueState,
  undoIntakeAction,
  type IntakeQueueState,
} from './intakeQueue'

const NOW = new Date(2026, 11, 2, 10, 0, 0)

describe('intakeQueue', () => {
  it('enqueues NLP quick-capture and multi-task ramble proposals', () => {
    let state: IntakeQueueState = { proposals: [], undoStack: [] }
    const nlpRes = enqueueFromNlpText(
      state,
      'Email reviewers tomorrow 2pm #peer-review !high @maya 45m',
      'quick-capture',
      { now: NOW },
    )
    expect(nlpRes.added).not.toBeNull()
    expect(nlpRes.added).toMatchObject({
      source: 'quick-capture',
      title: 'Email reviewers',
      dueDate: '2026-12-03',
      dueTime: '14:00',
      priority: 'high',
      assignee: 'maya',
      labels: ['peer-review'],
      estimateMinutes: 45,
      status: 'pending',
    })
    state = nlpRes.next

    const rambleRes = enqueueFromRambleTranscript(
      state,
      'Order reagent kit by Friday #lab. Also confirm seminar room tomorrow 10am #events',
      { now: NOW },
    )
    expect(rambleRes.added).toHaveLength(2)
    expect(rambleRes.next.proposals).toHaveLength(3)
  })

  it('ingests cross-app PureMail and PureMeet payloads and deduplicates by id', () => {
    const base: IntakeQueueState = { proposals: [], undoStack: [] }
    const first = ingestCrossAppPayloads(
      base,
      [
        {
          id: 'mail-101',
          source: 'puremail',
          rawText: 'Approve travel reimbursement by Dec 10 #finance !urgent',
          citation: { label: 'Re: Travel Receipt', senderOrSpeaker: 'Finance Desk' },
        },
        {
          id: 'meet-202',
          source: 'puremeet',
          rawText: 'Share API schema with team tomorrow @alex 30m',
          citation: { label: 'Architecture Sync' },
        },
      ],
      NOW,
    )
    expect(first.added).toHaveLength(2)
    expect(first.added[0]).toMatchObject({
      id: 'mail-101',
      source: 'puremail',
      priority: 'high',
      urgent: true,
      labels: ['finance', 'urgent'],
      citation: { app: 'PureMail', linkType: 'mail' },
    })

    const dup = ingestCrossAppPayloads(
      first.next,
      [{ id: 'mail-101', source: 'puremail', title: 'Duplicate' }],
      NOW,
    )
    expect(dup.added).toHaveLength(0)
    expect(dup.next.proposals).toHaveLength(2)

    // Unkeyed duplicate proposals with same source/title/citation also deduplicate
    const unkeyed1 = ingestCrossAppPayloads(
      dup.next,
      [{ source: 'puremail', title: 'Check vendor quote' }],
      NOW,
    )
    const unkeyed2 = ingestCrossAppPayloads(
      unkeyed1.next,
      [{ source: 'puremail', title: 'Check vendor quote' }],
      NOW,
    )
    expect(unkeyed1.added).toHaveLength(1)
    expect(unkeyed2.added).toHaveLength(0)
  })

  it('supports approve, schedule, dismiss, and full undo restoring prior state', () => {
    const starters = defaultStarterProposals(NOW)
    let state: IntakeQueueState = { proposals: starters, undoStack: [] }
    const [first, second, third] = starters

    // Approve
    state = resolveProposalApprove(state, first.id, 'task_created_1', NOW.toISOString())
    expect(state.proposals.find(p => p.id === first.id)?.status).toBe('approved')
    expect(state.proposals.find(p => p.id === first.id)?.createdTaskId).toBe('task_created_1')

    // Schedule
    state = resolveProposalSchedule(
      state,
      second.id,
      { dueDate: '2026-12-08', dueTime: '11:30', targetColumnId: 'doing' },
      'task_created_2',
      NOW.toISOString(),
    )
    expect(state.proposals.find(p => p.id === second.id)).toMatchObject({
      status: 'scheduled',
      dueDate: '2026-12-08',
      dueTime: '11:30',
      targetColumnId: 'doing',
      createdTaskId: 'task_created_2',
    })

    // Dismiss
    state = resolveProposalDismiss(state, third.id, NOW.toISOString())
    expect(state.proposals.find(p => p.id === third.id)?.status).toBe('dismissed')
    expect(state.undoStack).toHaveLength(3)

    // Undo dismiss -> restores third to pending
    const undo1 = undoIntakeAction(state)
    expect(undo1.undone?.action).toBe('dismiss')
    expect(undo1.next.proposals.find(p => p.id === third.id)?.status).toBe('pending')

    // Undo schedule -> restores second to pending and reports createdTaskId for board cleanup
    const undo2 = undoIntakeAction(undo1.next)
    expect(undo2.undone?.action).toBe('schedule')
    expect(undo2.undone?.createdTaskId).toBe('task_created_2')
    expect(undo2.next.proposals.find(p => p.id === second.id)?.status).toBe('pending')

    // Undo approve -> restores first to pending
    const undo3 = undoIntakeAction(undo2.next)
    expect(undo3.undone?.action).toBe('approve')
    expect(undo3.undone?.createdTaskId).toBe('task_created_1')
    expect(undo3.next.proposals.find(p => p.id === first.id)?.status).toBe('pending')
  })

  it('detects potential duplicate cards and converts proposals to task patches', () => {
    const store = starterBoardStore('Lab Board')
    const pid = store.projects[0].id
    const existing = createTask(pid, 'Confirm revised Q4 grant budget numbers')
    store.tasks = [existing]

    const match = findPotentialDuplicate({ title: 'Confirm Q4 grant budget numbers' }, store.tasks)
    expect(match?.id).toBe(existing.id)

    const noMatch = findPotentialDuplicate({ title: 'Book hotel for Berlin conference' }, store.tasks)
    expect(noMatch).toBeNull()

    const proposal = defaultStarterProposals(NOW)[0]
    const patch = proposalToTaskPatch(proposal, { dueDate: '2026-12-09', dueTime: '14:00' })
    expect(patch.dueAt).toBe('2026-12-09T14:00')
    expect(patch.remindAt).toBe('2026-12-09T14:00:00')
    expect(patch.priority).toBe('high')
    expect(patch.ownerName).toBe('Alex')
    expect(patch.notes).toContain('PureMail')

    // Explicitly clearing dueTime yields a date-only dueAt
    const clearedTimePatch = proposalToTaskPatch(proposal, { dueDate: '2026-12-09', dueTime: undefined })
    expect(clearedTimePatch.dueAt).toBe('2026-12-09')
    expect(clearedTimePatch.remindAt).toBeUndefined()
  })

  it('persists and reloads queue state from local storage cleanly', () => {
    const map = new Map<string, string>()
    const fakeStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v) },
    }
    const initial = loadIntakeQueueState(fakeStorage, NOW)
    expect(initial.proposals.length).toBeGreaterThanOrEqual(3)

    const updated = resolveProposalDismiss(initial, initial.proposals[0].id, NOW.toISOString())
    saveIntakeQueueState(updated, fakeStorage)

    const reloaded = loadIntakeQueueState(fakeStorage, NOW)
    expect(reloaded.proposals[0].status).toBe('dismissed')
    expect(reloaded.undoStack).toHaveLength(1)
  })
})
