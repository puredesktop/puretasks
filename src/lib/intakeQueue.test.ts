import { describe, expect, it } from 'vitest'
import { createTask, starterBoardStore } from './taskModel'
import {
  INTAKE_ORIGIN_BADGE_LABELS,
  defaultStarterProposals,
  enqueueFromNlpText,
  enqueueFromRambleTranscript,
  envelopeToCrossAppProposalInput,
  findPotentialDuplicate,
  ingestCrossAppPayloads,
  loadIntakeQueueState,
  proposalToTaskPatch,
  resolveProposalApprove,
  resolveProposalDismiss,
  resolveProposalSchedule,
  revokePendingBusProposal,
  saveIntakeQueueState,
  undoIntakeAction,
  type IntakeQueueState,
} from './intakeQueue'
import { createProposalEnvelope } from './proposalBus'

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

  it('converts PureProposalEnvelopes from PureMail, PureMeet, and PureWhiteboard and revokes on Undo', () => {
    expect(INTAKE_ORIGIN_BADGE_LABELS.puremail).toBe('From PureMail')
    expect(INTAKE_ORIGIN_BADGE_LABELS.puremeet).toBe('From PureMeet')
    expect(INTAKE_ORIGIN_BADGE_LABELS.purewhiteboard).toBe('From PureWhiteboard')

    const envelopes = [
      createProposalEnvelope({
        sourceApp: 'puremail',
        targetApp: 'puretasks',
        kind: 'task',
        title: 'Approve revised budget sheet',
        body: 'Requested in grant thread.',
        metadata: { priority: 'high', labels: ['finance'] },
        origin: { app: 'puremail', itemId: 'thread-1', label: 'Re: Grant Budget', senderOrSpeaker: 'Elena' },
      }),
      createProposalEnvelope({
        sourceApp: 'puremeet',
        targetApp: 'puretasks',
        kind: 'task',
        title: 'Share cryo checklist',
        body: 'Spoken action item at 14:22.',
        metadata: { owner: 'Maya', priority: 'medium' },
        origin: { app: 'puremeet', itemId: 'meet-1:t4', label: 'Lab Sync (14:22)', senderOrSpeaker: 'Sarah' },
      }),
      createProposalEnvelope({
        sourceApp: 'purewhiteboard',
        targetApp: 'puretasks',
        kind: 'task',
        title: 'Harden relay idempotency',
        body: 'Cluster: API Hardening · 4 votes',
        metadata: { priority: 'high', cluster: 'API Hardening', votes: 4 },
        origin: { app: 'purewhiteboard', itemId: 'sticky-99', label: 'Architecture Retro · API Hardening' },
      }),
    ]

    const payloads = envelopes
      .map(env => envelopeToCrossAppProposalInput(env, NOW))
      .filter((x): x is NonNullable<typeof x> => x !== null)

    expect(payloads).toHaveLength(3)
    let state: IntakeQueueState = { proposals: [], undoStack: [] }
    const ingested = ingestCrossAppPayloads(state, payloads, NOW)
    state = ingested.next
    expect(state.proposals).toHaveLength(3)
    expect(state.proposals.map(p => p.source).sort()).toEqual(['puremail', 'puremeet', 'purewhiteboard'])
    expect(state.proposals.every(p => p.liveBus === true)).toBe(true)

    const wb = state.proposals.find(p => p.source === 'purewhiteboard')!
    expect(wb.citation?.app).toBe('PureWhiteboard')
    expect(wb.labels).toContain('api-hardening')

    // Revoke PureWhiteboard envelope when sender clicks Undo
    const revoked = revokePendingBusProposal(state, wb.busEnvelopeId!)
    expect(revoked.removed?.id).toBe(wb.id)
    expect(revoked.next.proposals).toHaveLength(2)
  })
})
