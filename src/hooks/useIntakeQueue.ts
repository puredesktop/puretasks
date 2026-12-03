import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TasksSessionState } from './useTasksSession'
import type { TaskStatus } from '../types'
import {
  CROSS_APP_BUS_KEY,
  INTAKE_PROPOSAL_EVENT,
  enqueueFromNlpText,
  enqueueFromRambleTranscript,
  ingestCrossAppPayloads,
  loadIntakeQueueState,
  proposalToTaskPatch,
  readCrossAppBusPayloads,
  resolveProposalApprove,
  resolveProposalDismiss,
  resolveProposalSchedule,
  saveIntakeQueueState,
  undoIntakeAction,
  updateProposalTargetColumn,
  type CrossAppProposalInput,
  type IntakeProposal,
  type IntakeQueueState,
  type IntakeSource,
  type IntakeUndoEntry,
} from '../lib/intakeQueue'

export interface IntakeQueueApi {
  proposals: IntakeProposal[]
  pending: IntakeProposal[]
  resolved: IntakeProposal[]
  pendingCount: number
  lastUndo: IntakeUndoEntry | null
  enqueueNlp: (rawText: string, source?: IntakeSource, targetColumnId?: TaskStatus) => IntakeProposal | null
  enqueueRamble: (transcript: string, targetColumnId?: TaskStatus) => IntakeProposal[]
  ingestPayloads: (payloads: readonly CrossAppProposalInput[]) => IntakeProposal[]
  syncCrossAppBus: () => number
  setTargetColumn: (proposalId: string, columnId: TaskStatus) => void
  approve: (proposalId: string, columnId?: TaskStatus) => Promise<string | null>
  schedule: (
    proposalId: string,
    slot: { dueDate: string; dueTime?: string; targetColumnId?: TaskStatus },
  ) => Promise<string | null>
  dismiss: (proposalId: string) => void
  undo: (undoId?: string) => Promise<IntakeUndoEntry | null>
}

export function useIntakeQueue(
  session: TasksSessionState,
  onToast?: (message: string) => void,
): IntakeQueueApi {
  const [state, setState] = useState<IntakeQueueState>(() => {
    const initial = loadIntakeQueueState()
    const busItems = readCrossAppBusPayloads()
    if (busItems.length > 0) {
      return ingestCrossAppPayloads(initial, busItems).next
    }
    return initial
  })

  const stateRef = useRef(state)
  stateRef.current = state

  const commit = useCallback((next: IntakeQueueState) => {
    stateRef.current = next
    setState(next)
    saveIntakeQueueState(next)
  }, [])

  // Listen to cross-app bus updates via localStorage events and CustomEvent
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CROSS_APP_BUS_KEY) return
      const busItems = readCrossAppBusPayloads()
      if (!busItems.length) return
      const { next, added } = ingestCrossAppPayloads(stateRef.current, busItems)
      if (added.length > 0) {
        commit(next)
        onToast?.(`${added.length} new cross-app proposal${added.length === 1 ? '' : 's'} received in Intake`)
      }
    }
    const onCustomProposal = (event: Event) => {
      const detail = (event as CustomEvent<CrossAppProposalInput | CrossAppProposalInput[]>).detail
      if (!detail) return
      const list = Array.isArray(detail) ? detail : [detail]
      const { next, added } = ingestCrossAppPayloads(stateRef.current, list)
      if (added.length > 0) {
        commit(next)
        onToast?.(`${added.length} proposal${added.length === 1 ? '' : 's'} added to Intake`)
      }
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(INTAKE_PROPOSAL_EVENT, onCustomProposal)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(INTAKE_PROPOSAL_EVENT, onCustomProposal)
    }
  }, [commit, onToast])

  const enqueueNlp = useCallback(
    (rawText: string, source: IntakeSource = 'quick-capture', targetColumnId?: TaskStatus) => {
      const { next, added } = enqueueFromNlpText(stateRef.current, rawText, source, { targetColumnId })
      if (added) commit(next)
      return added
    },
    [commit],
  )

  const enqueueRamble = useCallback(
    (transcript: string, targetColumnId?: TaskStatus) => {
      const { next, added } = enqueueFromRambleTranscript(stateRef.current, transcript, { targetColumnId })
      if (added.length) commit(next)
      return added
    },
    [commit],
  )

  const ingestPayloads = useCallback(
    (payloads: readonly CrossAppProposalInput[]) => {
      const { next, added } = ingestCrossAppPayloads(stateRef.current, payloads)
      if (added.length) commit(next)
      return added
    },
    [commit],
  )

  const syncCrossAppBus = useCallback(() => {
    const busItems = readCrossAppBusPayloads()
    if (!busItems.length) return 0
    const { next, added } = ingestCrossAppPayloads(stateRef.current, busItems)
    if (added.length) commit(next)
    return added.length
  }, [commit])

  const setTargetColumn = useCallback(
    (proposalId: string, columnId: TaskStatus) => {
      commit(updateProposalTargetColumn(stateRef.current, proposalId, columnId))
    },
    [commit],
  )

  const materializeTask = useCallback(
    async (
      proposal: IntakeProposal,
      columnId: TaskStatus,
      overrideSlot?: { dueDate?: string; dueTime?: string },
    ): Promise<string | null> => {
      const validCol =
        session.columns.find(c => c.id === columnId)?.id ??
        session.columns.find(c => c.id === 'inbox')?.id ??
        session.columns.find(c => !c.done)?.id ??
        'inbox'
      const taskId = await session.createTask(proposal.title, validCol)
      if (!taskId) return null
      const patch = proposalToTaskPatch(proposal, overrideSlot)
      await session.updateTask(taskId, patch)
      if (proposal.citation?.linkType && proposal.citation.resourceId) {
        await session.addLink(taskId, {
          type: proposal.citation.linkType,
          title: proposal.citation.label,
          resourceId: proposal.citation.resourceId,
          appSlug: proposal.source === 'puremail' ? 'mail' : proposal.source === 'puremeet' ? 'meet' : undefined,
        })
      }
      return taskId
    },
    [session],
  )

  const approve = useCallback(
    async (proposalId: string, columnId?: TaskStatus): Promise<string | null> => {
      const proposal = stateRef.current.proposals.find(p => p.id === proposalId && p.status === 'pending')
      if (!proposal) return null
      const targetCol = columnId ?? proposal.targetColumnId ?? 'inbox'
      const createdId = await materializeTask(proposal, targetCol)
      if (!createdId) return null
      commit(resolveProposalApprove(stateRef.current, proposalId, createdId))
      const colLabel = session.columns.find(c => c.id === targetCol)?.label ?? targetCol
      onToast?.(`Approved “${proposal.title}” → ${colLabel}`)
      return createdId
    },
    [commit, materializeTask, onToast, session.columns],
  )

  const schedule = useCallback(
    async (
      proposalId: string,
      slot: { dueDate: string; dueTime?: string; targetColumnId?: TaskStatus },
    ): Promise<string | null> => {
      const proposal = stateRef.current.proposals.find(p => p.id === proposalId && p.status === 'pending')
      if (!proposal) return null
      const targetCol = slot.targetColumnId ?? proposal.targetColumnId ?? 'inbox'
      const createdId = await materializeTask(proposal, targetCol, {
        dueDate: slot.dueDate,
        dueTime: slot.dueTime,
      })
      if (!createdId) return null
      commit(resolveProposalSchedule(stateRef.current, proposalId, slot, createdId))
      onToast?.(`Scheduled “${proposal.title}” for ${slot.dueDate}${slot.dueTime ? ` ${slot.dueTime}` : ''}`)
      return createdId
    },
    [commit, materializeTask, onToast],
  )

  const dismiss = useCallback(
    (proposalId: string) => {
      const proposal = stateRef.current.proposals.find(p => p.id === proposalId && p.status === 'pending')
      if (!proposal) return
      commit(resolveProposalDismiss(stateRef.current, proposalId))
      onToast?.(`Dismissed “${proposal.title}” — Undo available`)
    },
    [commit, onToast],
  )

  const undo = useCallback(
    async (undoId?: string): Promise<IntakeUndoEntry | null> => {
      const { next, undone } = undoIntakeAction(stateRef.current, undoId)
      if (!undone) return null
      if (undone.createdTaskId && session.readStore().tasks.some(t => t.id === undone.createdTaskId)) {
        await session.deleteTask(undone.createdTaskId)
      }
      commit(next)
      onToast?.(`Undid ${undone.action} for “${undone.previousProposal.title}”`)
      return undone
    },
    [commit, onToast, session],
  )

  const pending = useMemo(
    () => state.proposals.filter(p => p.status === 'pending'),
    [state.proposals],
  )
  const resolved = useMemo(
    () => state.proposals.filter(p => p.status !== 'pending'),
    [state.proposals],
  )

  return {
    proposals: state.proposals,
    pending,
    resolved,
    pendingCount: pending.length,
    lastUndo: state.undoStack[0] ?? null,
    enqueueNlp,
    enqueueRamble,
    ingestPayloads,
    syncCrossAppBus,
    setTargetColumn,
    approve,
    schedule,
    dismiss,
    undo,
  }
}
