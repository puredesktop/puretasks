import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TasksSessionState } from './useTasksSession'
import type { TaskStatus } from '../types'
import {
  CROSS_APP_BUS_KEY,
  INTAKE_PROPOSAL_EVENT,
  INTAKE_STORAGE_KEY,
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

  const readLatestState = useCallback((): IntakeQueueState => {
    const stored =
      typeof window !== 'undefined' && window.localStorage.getItem(INTAKE_STORAGE_KEY)
        ? loadIntakeQueueState()
        : stateRef.current
    return stored
  }, [])

  const commit = useCallback((next: IntakeQueueState) => {
    stateRef.current = next
    setState(next)
    saveIntakeQueueState(next)
  }, [])

  // Listen to both shared Intake queue updates and cross-app bus updates across tabs/windows
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === INTAKE_STORAGE_KEY) {
        const reloaded = loadIntakeQueueState()
        stateRef.current = reloaded
        setState(reloaded)
        return
      }
      if (event.key !== CROSS_APP_BUS_KEY) return
      const busItems = readCrossAppBusPayloads()
      if (!busItems.length) return
      const { next, added } = ingestCrossAppPayloads(readLatestState(), busItems)
      if (added.length > 0) {
        commit(next)
        onToast?.(`${added.length} new cross-app proposal${added.length === 1 ? '' : 's'} received in Intake`)
      }
    }
    const onCustomProposal = (event: Event) => {
      const detail = (event as CustomEvent<CrossAppProposalInput | CrossAppProposalInput[]>).detail
      if (!detail) return
      const list = Array.isArray(detail) ? detail : [detail]
      const { next, added } = ingestCrossAppPayloads(readLatestState(), list)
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
  }, [commit, onToast, readLatestState])

  const enqueueNlp = useCallback(
    (rawText: string, source: IntakeSource = 'quick-capture', targetColumnId?: TaskStatus) => {
      const { next, added } = enqueueFromNlpText(readLatestState(), rawText, source, { targetColumnId })
      if (added) commit(next)
      return added
    },
    [commit, readLatestState],
  )

  const enqueueRamble = useCallback(
    (transcript: string, targetColumnId?: TaskStatus) => {
      const { next, added } = enqueueFromRambleTranscript(readLatestState(), transcript, { targetColumnId })
      if (added.length) commit(next)
      return added
    },
    [commit, readLatestState],
  )

  const ingestPayloads = useCallback(
    (payloads: readonly CrossAppProposalInput[]) => {
      const { next, added } = ingestCrossAppPayloads(readLatestState(), payloads)
      if (added.length) commit(next)
      return added
    },
    [commit, readLatestState],
  )

  const syncCrossAppBus = useCallback(() => {
    const busItems = readCrossAppBusPayloads()
    if (!busItems.length) return 0
    const { next, added } = ingestCrossAppPayloads(readLatestState(), busItems)
    if (added.length) commit(next)
    return added.length
  }, [commit, readLatestState])

  const setTargetColumn = useCallback(
    (proposalId: string, columnId: TaskStatus) => {
      commit(updateProposalTargetColumn(readLatestState(), proposalId, columnId))
    },
    [commit, readLatestState],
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
      // Preserve any labels/assignee/due added by enabled card_created rules instead of overwriting them.
      const created = session.readStore().tasks.find(t => t.id === taskId)
      if (created) {
        const seen = new Set(created.labels.map(l => l.toLowerCase()))
        const mergedLabels = [...created.labels]
        for (const label of patch.labels) {
          if (!seen.has(label.toLowerCase())) {
            seen.add(label.toLowerCase())
            mergedLabels.push(label)
          }
        }
        patch.labels = mergedLabels
        if (!patch.ownerName && created.ownerName) patch.ownerName = created.ownerName
        if (!patch.dueAt && created.dueAt) patch.dueAt = created.dueAt
        if (patch.priority === 'normal' && created.priority !== 'normal') {
          patch.priority = created.priority
        }
      }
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
      const latest = readLatestState()
      const proposal = latest.proposals.find(p => p.id === proposalId && p.status === 'pending')
      if (!proposal) return null
      const targetCol = columnId ?? proposal.targetColumnId ?? 'inbox'
      const createdId = await materializeTask(proposal, targetCol)
      if (!createdId) return null
      const fresh = readLatestState()
      if (!fresh.proposals.some(p => p.id === proposalId && p.status === 'pending')) {
        // Another tab resolved this proposal concurrently — roll back our duplicate card cleanly.
        await session.deleteTask(createdId)
        stateRef.current = fresh
        setState(fresh)
        return null
      }
      commit(resolveProposalApprove(fresh, proposalId, createdId, undefined, session.storePath))
      const colLabel = session.columns.find(c => c.id === targetCol)?.label ?? targetCol
      onToast?.(`Approved “${proposal.title}” → ${colLabel}`)
      return createdId
    },
    [commit, materializeTask, onToast, readLatestState, session],
  )

  const schedule = useCallback(
    async (
      proposalId: string,
      slot: { dueDate: string; dueTime?: string; targetColumnId?: TaskStatus },
    ): Promise<string | null> => {
      const latest = readLatestState()
      const proposal = latest.proposals.find(p => p.id === proposalId && p.status === 'pending')
      if (!proposal) return null
      const targetCol = slot.targetColumnId ?? proposal.targetColumnId ?? 'inbox'
      const createdId = await materializeTask(proposal, targetCol, {
        dueDate: slot.dueDate,
        dueTime: slot.dueTime,
      })
      if (!createdId) return null
      const fresh = readLatestState()
      if (!fresh.proposals.some(p => p.id === proposalId && p.status === 'pending')) {
        await session.deleteTask(createdId)
        stateRef.current = fresh
        setState(fresh)
        return null
      }
      commit(resolveProposalSchedule(fresh, proposalId, slot, createdId, undefined, session.storePath))
      onToast?.(`Scheduled “${proposal.title}” for ${slot.dueDate}${slot.dueTime ? ` ${slot.dueTime}` : ''}`)
      return createdId
    },
    [commit, materializeTask, onToast, readLatestState, session],
  )

  const dismiss = useCallback(
    (proposalId: string) => {
      const latest = readLatestState()
      const proposal = latest.proposals.find(p => p.id === proposalId && p.status === 'pending')
      if (!proposal) return
      commit(resolveProposalDismiss(latest, proposalId))
      onToast?.(`Dismissed “${proposal.title}” — Undo available`)
    },
    [commit, onToast, readLatestState],
  )

  const undo = useCallback(
    async (undoId?: string): Promise<IntakeUndoEntry | null> => {
      const latest = readLatestState()
      const candidate = undoId
        ? latest.undoStack.find(u => u.id === undoId)
        : latest.undoStack[0]
      if (!candidate) return null
      if (candidate.createdTaskId) {
        const existsHere = session.readStore().tasks.some(t => t.id === candidate.createdTaskId)
        if (!existsHere && candidate.targetBoardPath && candidate.targetBoardPath !== session.storePath) {
          onToast?.('Switch back to the original board to undo this approval without leaving a duplicate card.')
          return null
        }
        if (existsHere) {
          await session.deleteTask(candidate.createdTaskId)
        }
      }
      const { next, undone } = undoIntakeAction(latest, candidate.id)
      if (!undone) return null
      commit(next)
      onToast?.(`Undid ${undone.action} for “${undone.previousProposal.title}”`)
      return undone
    },
    [commit, onToast, readLatestState, session],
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
