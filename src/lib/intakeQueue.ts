import type { SuiteTask, TaskLinkType, TaskPriority, TaskRepeat, TaskStatus } from '../types'
import { createId } from './taskModel'
import { formatIsoDate, parseNlpTask, type ParsedNlpTask } from './nlpTaskParser'
import { splitRambleTranscript } from './rambleCapture'

export type IntakeSource = 'quick-capture' | 'ramble' | 'puremail' | 'puremeet'
export type IntakeStatus = 'pending' | 'approved' | 'scheduled' | 'dismissed'

export interface IntakeSourceCitation {
  app: 'PureTasks' | 'PureMail' | 'PureMeet'
  label: string
  senderOrSpeaker?: string
  timestamp?: string
  resourceId?: string
  linkType?: TaskLinkType
}

export interface IntakeProposal {
  id: string
  source: IntakeSource
  rawText: string
  title: string
  notes?: string
  dueDate?: string
  dueTime?: string
  priority: TaskPriority
  urgent?: boolean
  labels: string[]
  assignee?: string
  estimateMinutes?: number
  repeat?: TaskRepeat
  targetColumnId?: TaskStatus
  confidence: number
  citation?: IntakeSourceCitation
  status: IntakeStatus
  createdAt: string
  resolvedAt?: string
  createdTaskId?: string
}

export interface IntakeUndoEntry {
  id: string
  proposalId: string
  action: 'approve' | 'schedule' | 'dismiss'
  previousProposal: IntakeProposal
  createdTaskId?: string
  targetBoardPath?: string | null
  at: string
}

export interface IntakeQueueState {
  proposals: IntakeProposal[]
  undoStack: IntakeUndoEntry[]
}

/** Cross-app proposal payload accepted from PureMail, PureMeet, or external local bus. */
export interface CrossAppProposalInput {
  id?: string
  source: IntakeSource
  rawText?: string
  title?: string
  notes?: string
  dueDate?: string
  dueTime?: string
  priority?: TaskPriority | 'urgent'
  labels?: string[]
  assignee?: string
  estimateMinutes?: number
  repeat?: TaskRepeat
  targetColumnId?: TaskStatus
  confidence?: number
  citation?: Partial<IntakeSourceCitation>
  createdAt?: string
}

export const INTAKE_STORAGE_KEY = 'purescience:puretasks:intake-queue:v1'
export const CROSS_APP_BUS_KEY = 'purescience:suite:task-proposals:v1'
export const INTAKE_PROPOSAL_EVENT = 'puretasks:intake-proposal'

export const INTAKE_SOURCE_LABELS: Record<IntakeSource, string> = {
  'quick-capture': 'Quick Capture',
  ramble: 'Ramble',
  puremail: 'PureMail',
  puremeet: 'PureMeet',
}

function addDaysIso(base: Date, days: number): string {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate())
  next.setDate(next.getDate() + days)
  return formatIsoDate(next)
}

/** Realistic starter cross-app proposals so the Intake Queue is immediately demonstrable out of the box. */
export function defaultStarterProposals(now: Date = new Date()): IntakeProposal[] {
  const isoNow = now.toISOString()
  return [
    {
      id: 'intake_mail_grant_budget',
      source: 'puremail',
      rawText: 'Can you confirm the revised Q4 grant budget numbers before Thursday 4pm? #finance !high @alex 45m',
      title: 'Confirm revised Q4 grant budget numbers',
      notes: 'Requested by Dr. Elena Vance in thread "Re: Q4 Grant Budget — NSF Renewal". Includes updated equipment line items.',
      dueDate: addDaysIso(now, 2),
      dueTime: '16:00',
      priority: 'high',
      labels: ['finance', 'grants'],
      assignee: 'Alex',
      estimateMinutes: 45,
      targetColumnId: 'inbox',
      confidence: 0.94,
      citation: {
        app: 'PureMail',
        label: 'Re: Q4 Grant Budget — NSF Renewal',
        senderOrSpeaker: 'Dr. Elena Vance',
        timestamp: '09:18',
        resourceId: 'mail-thread-q4-grant',
        linkType: 'mail',
      },
      status: 'pending',
      createdAt: isoNow,
    },
    {
      id: 'intake_meet_lab_protocol',
      source: 'puremeet',
      rawText: 'Action item: Send updated cryo-safety checklist to Maya before Friday noon #ops @maya 30m',
      title: 'Send updated cryo-safety checklist to Maya',
      notes: 'Captured from spoken commitment in Weekly Lab Sync at 14:22.',
      dueDate: addDaysIso(now, 3),
      dueTime: '12:00',
      priority: 'normal',
      labels: ['ops', 'safety'],
      assignee: 'Maya',
      estimateMinutes: 30,
      targetColumnId: 'inbox',
      confidence: 0.91,
      citation: {
        app: 'PureMeet',
        label: 'Weekly Lab Sync · 14:22',
        senderOrSpeaker: 'Sarah Lin',
        timestamp: '14:22',
        resourceId: 'meet-weekly-lab-sync',
        linkType: 'video',
      },
      status: 'pending',
      createdAt: isoNow,
    },
    {
      id: 'intake_ramble_press_deck',
      source: 'ramble',
      rawText: 'Draft the 6-slide preprint summary deck tomorrow 10am #press !high 1.5h',
      title: 'Draft the 6-slide preprint summary deck',
      notes: 'Transcribed locally via Whisper Ramble.',
      dueDate: addDaysIso(now, 1),
      dueTime: '10:00',
      priority: 'high',
      labels: ['press'],
      estimateMinutes: 90,
      targetColumnId: 'inbox',
      confidence: 0.89,
      citation: {
        app: 'PureTasks',
        label: 'Local Whisper Ramble',
        timestamp: 'Just now',
      },
      status: 'pending',
      createdAt: isoNow,
    },
  ]
}

export function createProposalFromNlp(
  parsed: ParsedNlpTask,
  source: IntakeSource,
  options?: {
    id?: string
    notes?: string
    confidence?: number
    citation?: IntakeSourceCitation
    targetColumnId?: TaskStatus
    now?: Date
  },
): IntakeProposal {
  const nowIso = (options?.now ?? new Date()).toISOString()
  const labels = [...parsed.labels]
  if (parsed.rawPriority === 'urgent' && !labels.some(l => l.toLowerCase() === 'urgent')) {
    labels.push('urgent')
  }
  return {
    id: options?.id ?? createId('intake'),
    source,
    rawText: parsed.raw.trim(),
    title: parsed.title,
    ...(options?.notes ? { notes: options.notes } : {}),
    ...(parsed.dueDate ? { dueDate: parsed.dueDate } : {}),
    ...(parsed.dueTime ? { dueTime: parsed.dueTime } : {}),
    priority: parsed.priority ?? 'normal',
    ...(parsed.rawPriority === 'urgent' ? { urgent: true } : {}),
    labels,
    ...(parsed.assignee ? { assignee: parsed.assignee } : {}),
    ...(parsed.estimateMinutes !== undefined ? { estimateMinutes: parsed.estimateMinutes } : {}),
    ...(parsed.repeat ? { repeat: parsed.repeat } : {}),
    targetColumnId: options?.targetColumnId ?? 'inbox',
    confidence: options?.confidence ?? (parsed.tokens.length > 0 ? 0.92 : 0.85),
    citation: options?.citation ?? {
      app: source === 'puremail' ? 'PureMail' : source === 'puremeet' ? 'PureMeet' : 'PureTasks',
      label: source === 'ramble' ? 'Local Whisper Ramble' : 'Inline Quick Capture',
    },
    status: 'pending',
    createdAt: nowIso,
  }
}

export function normalizeCrossAppProposal(
  input: CrossAppProposalInput,
  now: Date = new Date(),
): IntakeProposal | null {
  if (!input || typeof input !== 'object') return null
  const validSource: IntakeSource =
    input.source === 'puremail' ||
    input.source === 'puremeet' ||
    input.source === 'ramble' ||
    input.source === 'quick-capture'
      ? input.source
      : 'puremail'

  const rawText = (input.rawText ?? input.title ?? '').trim()
  if (!rawText) return null
  const parsed = parseNlpTask(rawText, now)
  const title = input.title?.trim() || parsed.title
  if (!title) return null

  const priorityInput = input.priority
  const urgent = priorityInput === 'urgent' || parsed.rawPriority === 'urgent'
  const priority: TaskPriority =
    priorityInput === 'urgent' || priorityInput === 'high'
      ? 'high'
      : priorityInput === 'low'
        ? 'low'
        : priorityInput === 'normal'
          ? 'normal'
          : parsed.priority ?? 'normal'

  const labelSet = new Map<string, string>()
  for (const label of [...(input.labels ?? []), ...parsed.labels]) {
    const clean = label.trim().replace(/^#/, '')
    if (clean && !labelSet.has(clean.toLowerCase())) labelSet.set(clean.toLowerCase(), clean)
  }
  if (urgent && !labelSet.has('urgent')) labelSet.set('urgent', 'urgent')

  const defaultApp: IntakeSourceCitation['app'] =
    validSource === 'puremail' ? 'PureMail' : validSource === 'puremeet' ? 'PureMeet' : 'PureTasks'

  const citation: IntakeSourceCitation = {
    app: input.citation?.app ?? defaultApp,
    label:
      input.citation?.label?.trim() ||
      (validSource === 'puremail'
        ? 'PureMail action thread'
        : validSource === 'puremeet'
          ? 'PureMeet action item'
          : 'Captured proposal'),
    ...(input.citation?.senderOrSpeaker ? { senderOrSpeaker: input.citation.senderOrSpeaker } : {}),
    ...(input.citation?.timestamp ? { timestamp: input.citation.timestamp } : {}),
    ...(input.citation?.resourceId ? { resourceId: input.citation.resourceId } : {}),
    ...(input.citation?.linkType
      ? { linkType: input.citation.linkType }
      : validSource === 'puremail'
        ? { linkType: 'mail' as const }
        : validSource === 'puremeet'
          ? { linkType: 'video' as const }
          : {}),
  }

  return {
    id: input.id?.trim() || createId('intake'),
    source: validSource,
    rawText,
    title,
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    ...(input.dueDate ?? parsed.dueDate ? { dueDate: input.dueDate ?? parsed.dueDate } : {}),
    ...(input.dueTime ?? parsed.dueTime ? { dueTime: input.dueTime ?? parsed.dueTime } : {}),
    priority,
    ...(urgent ? { urgent: true } : {}),
    labels: Array.from(labelSet.values()),
    ...(input.assignee ?? parsed.assignee ? { assignee: input.assignee ?? parsed.assignee } : {}),
    ...(input.estimateMinutes ?? parsed.estimateMinutes !== undefined
      ? { estimateMinutes: input.estimateMinutes ?? parsed.estimateMinutes }
      : {}),
    ...(input.repeat ?? parsed.repeat ? { repeat: input.repeat ?? parsed.repeat } : {}),
    targetColumnId: input.targetColumnId ?? 'inbox',
    confidence:
      typeof input.confidence === 'number' && Number.isFinite(input.confidence)
        ? Math.max(0, Math.min(1, input.confidence))
        : 0.9,
    citation,
    status: 'pending',
    createdAt: input.createdAt ?? now.toISOString(),
  }
}

export function enqueueProposal(
  state: IntakeQueueState,
  proposal: IntakeProposal,
): IntakeQueueState {
  if (state.proposals.some(existing => existing.id === proposal.id)) return state
  return {
    ...state,
    proposals: [proposal, ...state.proposals],
  }
}

export function enqueueFromNlpText(
  state: IntakeQueueState,
  rawText: string,
  source: IntakeSource = 'quick-capture',
  options?: { targetColumnId?: TaskStatus; citation?: IntakeSourceCitation; now?: Date },
): { next: IntakeQueueState; added: IntakeProposal | null } {
  const trimmed = rawText.trim()
  if (!trimmed) return { next: state, added: null }
  const parsed = parseNlpTask(trimmed, options?.now)
  const proposal = createProposalFromNlp(parsed, source, options)
  return { next: enqueueProposal(state, proposal), added: proposal }
}

export function enqueueFromRambleTranscript(
  state: IntakeQueueState,
  transcript: string,
  options?: { targetColumnId?: TaskStatus; now?: Date },
): { next: IntakeQueueState; added: IntakeProposal[] } {
  const candidates = splitRambleTranscript(transcript, options?.now)
  if (!candidates.length) return { next: state, added: [] }
  const added = candidates.map(candidate =>
    createProposalFromNlp(candidate.parsed, 'ramble', {
      confidence: candidate.confidence,
      targetColumnId: options?.targetColumnId,
      notes: 'Captured via Local Whisper Ramble.',
      now: options?.now,
    }),
  )
  return {
    next: {
      ...state,
      proposals: [...added, ...state.proposals],
    },
    added,
  }
}

function proposalFingerprint(p: Pick<IntakeProposal, 'source' | 'title' | 'citation'>): string {
  return `${p.source}|${p.title.trim().toLowerCase()}|${(p.citation?.label ?? '').trim().toLowerCase()}`
}

export function ingestCrossAppPayloads(
  state: IntakeQueueState,
  payloads: readonly CrossAppProposalInput[],
  now: Date = new Date(),
): { next: IntakeQueueState; added: IntakeProposal[] } {
  const existingIds = new Set(state.proposals.map(p => p.id))
  const existingFingerprints = new Set(state.proposals.map(proposalFingerprint))
  const added: IntakeProposal[] = []
  for (const raw of payloads) {
    const normalized = normalizeCrossAppProposal(raw, now)
    if (!normalized) continue
    const fp = proposalFingerprint(normalized)
    if (existingIds.has(normalized.id) || (!raw.id && existingFingerprints.has(fp))) continue
    existingIds.add(normalized.id)
    existingFingerprints.add(fp)
    added.push(normalized)
  }
  if (!added.length) return { next: state, added: [] }
  return {
    next: {
      ...state,
      proposals: [...added, ...state.proposals],
    },
    added,
  }
}

export function resolveProposalApprove(
  state: IntakeQueueState,
  proposalId: string,
  createdTaskId: string,
  now: string = new Date().toISOString(),
  targetBoardPath?: string | null,
): IntakeQueueState {
  const target = state.proposals.find(p => p.id === proposalId)
  if (!target || target.status !== 'pending') return state
  const undoEntry: IntakeUndoEntry = {
    id: createId('intake_undo'),
    proposalId,
    action: 'approve',
    previousProposal: { ...target, labels: [...target.labels] },
    createdTaskId,
    ...(targetBoardPath !== undefined ? { targetBoardPath } : {}),
    at: now,
  }
  return {
    proposals: state.proposals.map(p =>
      p.id === proposalId
        ? { ...p, status: 'approved', resolvedAt: now, createdTaskId }
        : p,
    ),
    undoStack: [undoEntry, ...state.undoStack].slice(0, 30),
  }
}

export function resolveProposalSchedule(
  state: IntakeQueueState,
  proposalId: string,
  slot: { dueDate: string; dueTime?: string; targetColumnId?: TaskStatus },
  createdTaskId: string,
  now: string = new Date().toISOString(),
  targetBoardPath?: string | null,
): IntakeQueueState {
  const target = state.proposals.find(p => p.id === proposalId)
  if (!target || target.status !== 'pending') return state
  const undoEntry: IntakeUndoEntry = {
    id: createId('intake_undo'),
    proposalId,
    action: 'schedule',
    previousProposal: { ...target, labels: [...target.labels] },
    createdTaskId,
    ...(targetBoardPath !== undefined ? { targetBoardPath } : {}),
    at: now,
  }
  return {
    proposals: state.proposals.map(p =>
      p.id === proposalId
        ? {
            ...p,
            dueDate: slot.dueDate,
            dueTime: slot.dueTime ?? p.dueTime,
            targetColumnId: slot.targetColumnId ?? p.targetColumnId,
            status: 'scheduled',
            resolvedAt: now,
            createdTaskId,
          }
        : p,
    ),
    undoStack: [undoEntry, ...state.undoStack].slice(0, 30),
  }
}

export function resolveProposalDismiss(
  state: IntakeQueueState,
  proposalId: string,
  now: string = new Date().toISOString(),
): IntakeQueueState {
  const target = state.proposals.find(p => p.id === proposalId)
  if (!target || target.status !== 'pending') return state
  const undoEntry: IntakeUndoEntry = {
    id: createId('intake_undo'),
    proposalId,
    action: 'dismiss',
    previousProposal: { ...target, labels: [...target.labels] },
    at: now,
  }
  return {
    proposals: state.proposals.map(p =>
      p.id === proposalId
        ? { ...p, status: 'dismissed', resolvedAt: now }
        : p,
    ),
    undoStack: [undoEntry, ...state.undoStack].slice(0, 30),
  }
}

export function undoIntakeAction(
  state: IntakeQueueState,
  undoId?: string,
): { next: IntakeQueueState; undone: IntakeUndoEntry | null } {
  const entry = undoId
    ? state.undoStack.find(u => u.id === undoId)
    : state.undoStack[0]
  if (!entry) return { next: state, undone: null }
  const exists = state.proposals.some(p => p.id === entry.proposalId)
  const proposals = exists
    ? state.proposals.map(p => (p.id === entry.proposalId ? entry.previousProposal : p))
    : [entry.previousProposal, ...state.proposals]
  return {
    next: {
      proposals,
      undoStack: state.undoStack.filter(u => u.id !== entry.id),
    },
    undone: entry,
  }
}

export function updateProposalTargetColumn(
  state: IntakeQueueState,
  proposalId: string,
  targetColumnId: TaskStatus,
): IntakeQueueState {
  return {
    ...state,
    proposals: state.proposals.map(p =>
      p.id === proposalId ? { ...p, targetColumnId } : p,
    ),
  }
}

/** Token-overlap duplicate check against active board cards (Jaccard >= 0.5 or substring match). */
export function findPotentialDuplicate(
  proposal: Pick<IntakeProposal, 'title'>,
  tasks: readonly SuiteTask[],
): SuiteTask | null {
  const norm = (text: string): string[] =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3)

  const propWords = new Set(norm(proposal.title))
  if (propWords.size === 0) return null
  const propLower = proposal.title.trim().toLowerCase()

  let best: { task: SuiteTask; score: number } | null = null
  for (const task of tasks) {
    if (task.archivedAt) continue
    const taskLower = task.title.trim().toLowerCase()
    if (!taskLower) continue
    if (taskLower === propLower) return task
    const taskWords = new Set(norm(task.title))
    if (taskWords.size === 0) continue
    let overlap = 0
    for (const w of propWords) {
      if (taskWords.has(w)) overlap += 1
    }
    const union = propWords.size + taskWords.size - overlap
    const jaccard = union > 0 ? overlap / union : 0
    if (jaccard >= 0.5 && (!best || jaccard > best.score)) {
      best = { task, score: jaccard }
    }
  }
  return best?.task ?? null
}

/** Builds a SuiteTask update patch from an IntakeProposal for approval or scheduling. */
export function proposalToTaskPatch(
  proposal: IntakeProposal,
  overrideSlot?: { dueDate?: string; dueTime?: string },
): {
  notes?: string
  priority: TaskPriority
  labels: string[]
  ownerName?: string
  dueAt?: string
  remindAt?: string
  estimateHours?: number
  repeat?: TaskRepeat
} {
  const dueDate =
    overrideSlot && Object.prototype.hasOwnProperty.call(overrideSlot, 'dueDate')
      ? overrideSlot.dueDate
      : proposal.dueDate
  const dueTime =
    overrideSlot && Object.prototype.hasOwnProperty.call(overrideSlot, 'dueTime')
      ? overrideSlot.dueTime
      : proposal.dueTime
  const dueAt = dueDate ? (dueTime ? `${dueDate}T${dueTime}` : dueDate) : undefined
  const remindAt = dueDate && dueTime ? `${dueDate}T${dueTime}:00` : undefined
  const estimateHours =
    proposal.estimateMinutes !== undefined
      ? Math.max(0.25, Math.round((proposal.estimateMinutes / 60) * 4) / 4)
      : undefined

  const noteParts: string[] = []
  if (proposal.notes) noteParts.push(proposal.notes)
  if (proposal.citation) {
    const who = proposal.citation.senderOrSpeaker ? ` · ${proposal.citation.senderOrSpeaker}` : ''
    noteParts.push(`Source: ${proposal.citation.app} — ${proposal.citation.label}${who}`)
  }

  return {
    ...(noteParts.length ? { notes: noteParts.join('\n\n') } : {}),
    priority: proposal.priority,
    labels: [...proposal.labels],
    ...(proposal.assignee ? { ownerName: proposal.assignee } : {}),
    ...(dueAt ? { dueAt } : {}),
    ...(remindAt ? { remindAt } : {}),
    ...(estimateHours !== undefined ? { estimateHours } : {}),
    ...(proposal.repeat ? { repeat: proposal.repeat } : {}),
  }
}

export function loadIntakeQueueState(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
  now: Date = new Date(),
): IntakeQueueState {
  if (!storage) {
    return { proposals: defaultStarterProposals(now), undoStack: [] }
  }
  try {
    const raw = storage.getItem(INTAKE_STORAGE_KEY)
    if (!raw) return { proposals: defaultStarterProposals(now), undoStack: [] }
    const parsed = JSON.parse(raw) as Partial<IntakeQueueState>
    if (!parsed || !Array.isArray(parsed.proposals)) {
      return { proposals: defaultStarterProposals(now), undoStack: [] }
    }
    return {
      proposals: parsed.proposals,
      undoStack: Array.isArray(parsed.undoStack) ? parsed.undoStack : [],
    }
  } catch {
    return { proposals: defaultStarterProposals(now), undoStack: [] }
  }
}

export function saveIntakeQueueState(
  state: IntakeQueueState,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  if (!storage) return
  try {
    storage.setItem(INTAKE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota errors in restricted contexts
  }
}

/** Reads any pending cross-app proposals published to the local suite proposal bus. */
export function readCrossAppBusPayloads(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): CrossAppProposalInput[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(CROSS_APP_BUS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CrossAppProposalInput[]) : []
  } catch {
    return []
  }
}
