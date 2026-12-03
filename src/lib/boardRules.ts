import type {
  BoardRule,
  RuleAction,
  RuleActionType,
  RuleTrigger,
  RuleTriggerType,
  SuiteTask,
  TaskActivity,
  TaskColumn,
  TaskPriority,
  TaskStatus,
  TasksStore,
} from '../types'
import {
  checklistProgress,
  columnLoad,
  createActivity,
  createId,
  createTask,
  dueBucket,
  moveTaskStatus,
  nextRepeatDue,
  subtasksOf,
  taskColumnsForStore,
  taskStatusLabel,
  updateTaskDetails,
} from './taskModel'
import { formatIsoDate } from './nlpTaskParser'

export type {
  BoardRule,
  RuleAction,
  RuleActionType,
  RuleTrigger,
  RuleTriggerType,
}

export interface RuleTaskDiff {
  taskId: string
  taskTitle: string
  before: {
    status: TaskStatus
    priority: TaskPriority
    labels: string[]
    dueAt?: string
    ownerName?: string
    completedAt?: string
  }
  after: {
    status: TaskStatus
    priority: TaskPriority
    labels: string[]
    dueAt?: string
    ownerName?: string
    completedAt?: string
  }
  changes: string[]
}

export interface RuleDryRunResult {
  ruleId: string
  ruleName: string
  matchedCount: number
  affectedCount: number
  diffs: RuleTaskDiff[]
}

export interface RuleUndoSnapshot {
  id: string
  ruleId: string
  ruleName: string
  appliedAt: string
  affectedTaskIds: string[]
  previousTasks: SuiteTask[]
  diffs: RuleTaskDiff[]
  addedActivityIds: string[]
  createdTaskIds?: string[]
}

export interface RuleEventContext {
  type: RuleTriggerType
  taskId: string
  columnId?: TaskStatus
  addedTags?: string[]
  priority?: TaskPriority
}

export const RULE_TRIGGER_LABELS: Record<RuleTriggerType, string> = {
  card_moved_to_column: 'Card moves to column',
  card_created: 'Card is created',
  card_overdue: 'Card is overdue',
  tag_added: 'Tag is added',
  priority_set: 'Priority is set',
  subtasks_all_completed: 'All subtasks completed',
}

export const RULE_ACTION_LABELS: Record<RuleActionType, string> = {
  set_priority: 'Set priority',
  add_tag: 'Add tag',
  move_to_column: 'Move to column',
  set_due_offset_days: 'Set due date (+days)',
  assign_to: 'Assign to person',
  mark_done: 'Mark done',
  flag_attention: 'Flag for attention',
}

export const STARTER_RULE_EXAMPLES: string[] = [
  'When a card moves to Review, add tag #qa and set priority high',
  'When a card is overdue, flag attention and set priority high',
  'When a card is created, assign to @alex and set due in 3 days',
  'When tag #urgent is added, move to Doing and set priority high',
  'When priority is set to high, add tag #escalated and flag attention',
  'When all subtasks are completed, mark done',
]

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#/, '').replace(/[.,;:!?]+$/g, '')
}

function normalizePriority(raw: string): TaskPriority | undefined {
  const lower = raw.trim().toLowerCase()
  if (lower === 'high' || lower === 'urgent' || lower === 'p1' || lower === 'p2') return 'high'
  if (lower === 'normal' || lower === 'medium' || lower === 'med' || lower === 'p3') return 'normal'
  if (lower === 'low' || lower === 'p4') return 'low'
  return undefined
}

function resolveColumnId(rawName: string, columns: readonly TaskColumn[]): TaskStatus | undefined {
  const cleaned = rawName.trim().replace(/^["'“”]|["'“”]$/g, '').replace(/[.,;:!?]+$/g, '').trim()
  if (!cleaned) return undefined
  const lower = cleaned.toLowerCase()
  const exactId = columns.find(c => c.id.toLowerCase() === lower)
  if (exactId) return exactId.id
  const exactLabel = columns.find(c => c.label.toLowerCase() === lower)
  if (exactLabel) return exactLabel.id
  const partial = columns.find(
    c => c.label.toLowerCase().includes(lower) || lower.includes(c.label.toLowerCase()),
  )
  return partial?.id
}

function findDoneColumnId(columns: readonly TaskColumn[]): TaskStatus {
  return columns.find(c => c.done)?.id ?? columns.find(c => c.id === 'done')?.id ?? 'done'
}

export type ParseRuleResult =
  | {
      ok: true
      name: string
      plainEnglish: string
      trigger: RuleTrigger
      actions: RuleAction[]
    }
  | {
      ok: false
      error: string
      hints: string[]
    }

/**
 * Deterministically compiles a plain-English rule sentence into a structured Trigger + Actions definition.
 * Examples:
 *  - "When a card moves to Review, add tag #qa and set priority high"
 *  - "When a card is overdue, flag attention and set priority high"
 *  - "When all subtasks are completed, mark done"
 */
export function parsePlainEnglishRule(
  sentence: string,
  columns: readonly TaskColumn[],
): ParseRuleResult {
  const trimmed = sentence.trim()
  if (!trimmed) {
    return {
      ok: false,
      error: 'Enter a plain-English rule starting with "When …".',
      hints: STARTER_RULE_EXAMPLES.slice(0, 3),
    }
  }

  // Split into trigger clause and action clause on comma, "then", "->", or "→"
  const splitMatch =
    /^(?:when|if)\s+(.+?)(?:\s*(?:,|->|→|\bthen\b)\s*)(.+)$/i.exec(trimmed) ??
    /^(.+?)(?:\s*(?:->|→|,\s*then|\bthen\b)\s*)(.+)$/i.exec(trimmed)

  if (!splitMatch) {
    return {
      ok: false,
      error: 'Could not separate the trigger ("When …") from the action ("…, add tag #qa"). Use a comma or "then" between them.',
      hints: [
        'When a card moves to Review, add tag #qa and set priority high',
        'When a card is overdue, flag attention',
      ],
    }
  }

  const triggerText = splitMatch[1].trim()
  const actionsText = splitMatch[2].trim()

  const trigger = parseTriggerClause(triggerText, columns)
  if (!trigger.ok) {
    return {
      ok: false,
      error: trigger.error,
      hints: [
        'Triggers: "moves to <Column>", "is created", "is overdue", "tag #<name> is added", "priority is set to <high|normal|low>", "all subtasks are completed".',
      ],
    }
  }

  const actions = parseActionsClause(actionsText, columns)
  if (!actions.ok) {
    return {
      ok: false,
      error: actions.error,
      hints: [
        'Actions: "set priority high", "add tag #qa", "move to Done", "set due in 2 days", "assign to @alex", "mark done", "flag attention".',
      ],
    }
  }

  const plainEnglish = trimmed
  const name = formatRuleShortName(trigger.trigger, actions.actions, columns)
  return {
    ok: true,
    name,
    plainEnglish,
    trigger: trigger.trigger,
    actions: actions.actions,
  }
}

function parseTriggerClause(
  text: string,
  columns: readonly TaskColumn[],
): { ok: true; trigger: RuleTrigger } | { ok: false; error: string } {
  const lower = text.toLowerCase()

  // Reject negated trigger phrases instead of silently inverting intent
  if (/\b(?:not|never|isn't|aren't|doesn't|don't|without)\b/i.test(text)) {
    return {
      ok: false,
      error: `Negated trigger "${text}" is not supported. State the positive condition instead.`,
    }
  }

  // 1. subtasks_all_completed
  if (
    /\b(?:all\s+)?(?:subtasks?|checklists?|checklist\s+items?)\b.*\b(?:done|complete|completed|finished)\b/i.test(text) ||
    /\b(?:completes?|finishes?)\s+all\s+(?:subtasks?|checklist\s+items?)\b/i.test(text)
  ) {
    return { ok: true, trigger: { type: 'subtasks_all_completed' } }
  }

  // 2. card_overdue
  if (/\b(?:overdue|past\s+due|late|missed\s+deadline)\b/i.test(text)) {
    return { ok: true, trigger: { type: 'card_overdue' } }
  }

  // 3. card_created (only accept unqualified creation phrasing so extra conditions are never silently dropped)
  if (/\b(?:is\s+)?(?:created|added|new\s+(?:card|task))\b/i.test(text) && !/\btag|label\b/i.test(text)) {
    const simpleCreate =
      /^(?:(?:a|any|the)\s+)?(?:new\s+)?(?:card|task)(?:\s+is)?\s+(?:created|added)$/i.test(text.trim()) ||
      /^(?:new\s+)?(?:card|task)$/i.test(text.trim())
    if (!simpleCreate) {
      return {
        ok: false,
        error: `Qualified creation trigger ("${text}") is not supported as a single trigger. Use "When a card is created, …" for all new cards, or trigger on priority/tag/column separately.`,
      }
    }
    return { ok: true, trigger: { type: 'card_created' } }
  }

  // 4. tag_added
  const tagMatch =
    /\b(?:tag|label)\s+#?([a-zA-Z0-9_-]+)\s+(?:is\s+)?(?:added|applied|tagged)\b/i.exec(text) ??
    /\b(?:tagged|labeled)\s+(?:with\s+)?#?([a-zA-Z0-9_-]+)\b/i.exec(text) ??
    /#([a-zA-Z0-9_-]+)\s+(?:is\s+)?added\b/i.exec(text)
  if (tagMatch) {
    const tag = normalizeTag(tagMatch[1])
    if (tag) return { ok: true, trigger: { type: 'tag_added', tag } }
  }
  if (/\b(?:any\s+)?(?:tag|label)\s+(?:is\s+)?added\b/i.test(text)) {
    return { ok: true, trigger: { type: 'tag_added' } }
  }

  // 5. priority_set
  const priMatch =
    /\bpriority\s+(?:is\s+)?(?:set\s+(?:to\s+)?|becomes?\s+|equals?\s+)?(urgent|high|normal|medium|med|low|p[1-4])\b/i.exec(text)
  if (priMatch) {
    const priority = normalizePriority(priMatch[1])
    if (priority) return { ok: true, trigger: { type: 'priority_set', priority } }
  }

  // 6. card_moved_to_column
  const moveMatch =
    /\b(?:moves?|moved|enters?|lands?\s+in|is\s+in)\s+(?:to\s+|into\s+)?(?:the\s+)?(.+?)(?:\s+column|\s+list|\s+lane)?$/i.exec(text)
  if (moveMatch) {
    const colId = resolveColumnId(moveMatch[1], columns)
    if (colId) {
      return { ok: true, trigger: { type: 'card_moved_to_column', columnId: colId } }
    }
    return {
      ok: false,
      error: `Unknown column "${moveMatch[1].trim()}". Available columns: ${columns.map(c => c.label).join(', ')}.`,
    }
  }

  // Fallback check if lower mentions a column name directly
  for (const col of columns) {
    if (lower.includes(col.label.toLowerCase()) && /\b(move|column|list|lane|in)\b/i.test(lower)) {
      return { ok: true, trigger: { type: 'card_moved_to_column', columnId: col.id } }
    }
  }

  return {
    ok: false,
    error: `Could not understand trigger "${text}".`,
  }
}

function parseActionsClause(
  text: string,
  columns: readonly TaskColumn[],
): { ok: true; actions: RuleAction[] } | { ok: false; error: string } {
  // Split compound actions on " and ", "; ", ", "
  const segments = text
    .split(/\s*(?:;\s*|\s+and\s+|,\s+)\s*/i)
    .map(s => s.trim().replace(/\.$/, ''))
    .filter(Boolean)

  if (!segments.length) {
    return { ok: false, error: 'Add at least one action after the trigger.' }
  }

  const actions: RuleAction[] = []
  for (const seg of segments) {
    const parsed = parseSingleAction(seg, columns)
    if (!parsed.ok) return parsed
    actions.push(parsed.action)
  }

  return { ok: true, actions }
}

function parseSingleAction(
  segment: string,
  columns: readonly TaskColumn[],
): { ok: true; action: RuleAction } | { ok: false; error: string } {
  const s = segment.trim()

  // Reject negated actions ("do not mark done", "never assign", "don't move") instead of inverting intent
  if (/^(?:do\s+not|don't|never|not\s+to|without)\b/i.test(s) || /\b(?:do\s+not|don't|never)\s+/i.test(s)) {
    return {
      ok: false,
      error: `Negated action "${s}" is not supported. Use explicit positive actions (e.g. "flag attention", "add tag #hold", "set priority high").`,
    }
  }

  // 1. mark_done
  if (/\b(?:mark(?:\s+it|\s+card|\s+task)?\s+(?:as\s+)?(?:done|complete|completed)|complete\s+(?:it|card|task))\b/i.test(s)) {
    return { ok: true, action: { type: 'mark_done' } }
  }

  // 2. flag_attention
  if (/\b(?:flag(?:\s+it|\s+card|\s+task)?(?:\s+for)?\s+attention|flag\s+(?:it|card|task)|needs?\s+attention|escalate)\b/i.test(s)) {
    return {
      ok: true,
      action: { type: 'flag_attention', flagNote: 'Flagged for attention by board rule' },
    }
  }

  // 3. set_priority
  const priMatch =
    /\b(?:set\s+priority\s+(?:to\s+)?|make\s+(?:it\s+)?priority\s+|priority\s+(?:to\s+)?)(urgent|high|normal|medium|med|low|p[1-4])\b/i.exec(s) ??
    /\bmark\s+(?:as\s+)?(urgent|high|normal|low)\s+priority\b/i.exec(s)
  if (priMatch) {
    const priority = normalizePriority(priMatch[1])
    if (priority) return { ok: true, action: { type: 'set_priority', priority } }
  }

  // 4. add_tag
  const tagMatch =
    /\b(?:add|apply)\s+(?:tag|label)\s+#?([a-zA-Z0-9_-]+)\b/i.exec(s) ??
    /\btag\s+(?:with\s+|as\s+)?#?([a-zA-Z0-9_-]+)\b/i.exec(s) ??
    /\blabel\s+(?:with\s+|as\s+)?#?([a-zA-Z0-9_-]+)\b/i.exec(s)
  if (tagMatch) {
    const tag = normalizeTag(tagMatch[1])
    if (tag) return { ok: true, action: { type: 'add_tag', tag } }
  }

  // 5. set_due_offset_days
  const dueMatch =
    /\b(?:set\s+)?due(?:\s+date)?\s+(?:in\s+|\+\s*)?(\d{1,3})\s*(?:d|day|days)\b/i.exec(s) ??
    /\b(?:set\s+)?due(?:\s+date)?\s+(tomorrow|today)\b/i.exec(s)
  if (dueMatch) {
    const token = dueMatch[1].toLowerCase()
    const days = token === 'today' ? 0 : token === 'tomorrow' ? 1 : Number(token)
    if (Number.isFinite(days) && days >= 0 && days <= 365) {
      return { ok: true, action: { type: 'set_due_offset_days', days } }
    }
  }

  // 6. assign_to
  const assignMatch =
    /\bassign(?:\s+(?:it|card|task))?\s+(?:to\s+)?@?"?([a-zA-Z][a-zA-Z0-9 ._-]{0,40})"?$/i.exec(s) ??
    /\bowner\s+(?:to\s+)?@?"?([a-zA-Z][a-zA-Z0-9 ._-]{0,40})"?$/i.exec(s)
  if (assignMatch) {
    const assignee = assignMatch[1].trim().replace(/^@/, '').replace(/[.,;:!?]+$/g, '')
    if (assignee) return { ok: true, action: { type: 'assign_to', assignee } }
  }

  // 7. move_to_column
  const moveMatch =
    /\bmove(?:\s+(?:it|card|task))?\s+(?:to|into)\s+(?:the\s+)?(.+?)(?:\s+column|\s+list|\s+lane)?$/i.exec(s)
  if (moveMatch) {
    const colId = resolveColumnId(moveMatch[1], columns)
    if (colId) return { ok: true, action: { type: 'move_to_column', columnId: colId } }
    return {
      ok: false,
      error: `Unknown target column "${moveMatch[1].trim()}". Available columns: ${columns.map(c => c.label).join(', ')}.`,
    }
  }

  return {
    ok: false,
    error: `Could not understand action "${s}".`,
  }
}

export function formatRuleAsPlainEnglish(
  trigger: RuleTrigger,
  actions: readonly RuleAction[],
  columns: readonly TaskColumn[],
): string {
  const triggerPhrase = (() => {
    switch (trigger.type) {
      case 'card_moved_to_column':
        return `a card moves to ${taskStatusLabel([...columns], trigger.columnId ?? 'review')}`
      case 'card_created':
        return 'a card is created'
      case 'card_overdue':
        return 'a card is overdue'
      case 'tag_added':
        return trigger.tag ? `tag #${trigger.tag} is added` : 'a tag is added'
      case 'priority_set':
        return `priority is set to ${trigger.priority ?? 'high'}`
      case 'subtasks_all_completed':
        return 'all subtasks are completed'
    }
  })()

  const actionPhrases = actions.map(action => {
    switch (action.type) {
      case 'set_priority':
        return `set priority ${action.priority ?? 'high'}`
      case 'add_tag':
        return `add tag #${normalizeTag(action.tag ?? 'triage')}`
      case 'move_to_column':
        return `move to ${taskStatusLabel([...columns], action.columnId ?? 'doing')}`
      case 'set_due_offset_days':
        return `set due in ${action.days ?? 2} day${(action.days ?? 2) === 1 ? '' : 's'}`
      case 'assign_to':
        return `assign to @${action.assignee ?? 'Alex'}`
      case 'mark_done':
        return 'mark done'
      case 'flag_attention':
        return 'flag attention'
    }
  })

  return `When ${triggerPhrase}, ${actionPhrases.join(' and ')}`
}

function formatRuleShortName(
  trigger: RuleTrigger,
  actions: readonly RuleAction[],
  columns: readonly TaskColumn[],
): string {
  const full = formatRuleAsPlainEnglish(trigger, actions, columns)
  return full.length <= 72 ? full : `${full.slice(0, 69)}…`
}

export function createBoardRule(
  input: {
    name?: string
    plainEnglish?: string
    trigger: RuleTrigger
    actions: RuleAction[]
    enabled?: boolean
  },
  columns: readonly TaskColumn[],
  now: string = new Date().toISOString(),
): BoardRule {
  const plainEnglish =
    input.plainEnglish?.trim() || formatRuleAsPlainEnglish(input.trigger, input.actions, columns)
  const name = input.name?.trim() || formatRuleShortName(input.trigger, input.actions, columns)
  return {
    id: createId('rule'),
    name,
    plainEnglish,
    enabled: input.enabled ?? true,
    trigger: { ...input.trigger },
    actions: input.actions.map(a => ({ ...a })),
    createdAt: now,
    updatedAt: now,
    runCount: 0,
  }
}

/** True when a card has at least one child subtask or checklist item and every single one is done. */
export function areAllSubtasksCompleted(task: SuiteTask, store: TasksStore): boolean {
  const columns = taskColumnsForStore(store)
  const doneIds = new Set(columns.filter(c => c.done).map(c => c.id))
  const childSubtasks = subtasksOf(task, store).filter(child => !child.archivedAt)
  const progress = checklistProgress(task)

  const hasChildren = childSubtasks.length > 0
  const hasChecklist = progress.total > 0
  if (!hasChildren && !hasChecklist) return false

  const childrenDone = !hasChildren || childSubtasks.every(child => doneIds.has(child.status))
  const checklistDone = !hasChecklist || progress.done === progress.total
  return childrenDone && checklistDone
}

/**
 * Evaluates whether a card matches a rule trigger (either for a live event or a board sweep / dry-run).
 */
export function taskMatchesRuleTrigger(
  task: SuiteTask,
  trigger: RuleTrigger,
  store: TasksStore,
  event?: RuleEventContext,
  now: Date = new Date(),
): boolean {
  if (task.archivedAt) return false
  const columns = taskColumnsForStore(store)
  const doneIds = new Set(columns.filter(c => c.done).map(c => c.id))

  if (event) {
    if (event.taskId !== task.id || event.type !== trigger.type) return false
    switch (trigger.type) {
      case 'card_moved_to_column':
        return !trigger.columnId || event.columnId === trigger.columnId
      case 'card_created':
        return true
      case 'card_overdue':
        return !doneIds.has(task.status) && dueBucket(task, now) === 'overdue'
      case 'tag_added': {
        const added = event.addedTags ?? []
        if (!added.length) return false
        if (!trigger.tag) return true
        const needle = normalizeTag(trigger.tag).toLowerCase()
        return added.some(t => t.toLowerCase() === needle)
      }
      case 'priority_set':
        return !trigger.priority || (event.priority ?? task.priority) === trigger.priority
      case 'subtasks_all_completed':
        return !doneIds.has(task.status) && areAllSubtasksCompleted(task, store)
    }
  }

  // Board-wide sweep / Dry-Run mode (evaluates current card state)
  switch (trigger.type) {
    case 'card_moved_to_column':
      return !trigger.columnId || task.status === trigger.columnId
    case 'card_created':
      // Open non-done cards in the board (typically Inbox / newly captured cards)
      return !doneIds.has(task.status)
    case 'card_overdue':
      return !doneIds.has(task.status) && dueBucket(task, now) === 'overdue'
    case 'tag_added':
      if (!trigger.tag) return task.labels.length > 0
      return task.labels.some(l => l.toLowerCase() === normalizeTag(trigger.tag!).toLowerCase())
    case 'priority_set':
      return !trigger.priority || task.priority === trigger.priority
    case 'subtasks_all_completed':
      return !doneIds.has(task.status) && areAllSubtasksCompleted(task, store)
  }
}

function addDaysFromDate(now: Date, days: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  d.setDate(d.getDate() + days)
  return formatIsoDate(d)
}

function buildColumnLoads(store: TasksStore, columns: readonly TaskColumn[]): Map<TaskStatus, number> {
  const loads = new Map<TaskStatus, number>()
  for (const col of columns) loads.set(col.id, columnLoad(store, col.id))
  return loads
}

function canMoveIntoColumn(
  targetCol: TaskColumn,
  currentStatus: TaskStatus,
  loads: Map<TaskStatus, number>,
): boolean {
  if (currentStatus === targetCol.id) return false
  if (!targetCol.wipLimit) return true
  const currentCount = loads.get(targetCol.id) ?? 0
  return currentCount < targetCol.wipLimit
}

function applyActionsToTask(
  task: SuiteTask,
  actions: readonly RuleAction[],
  columns: readonly TaskColumn[],
  now: Date,
  loads: Map<TaskStatus, number>,
): { nextTask: SuiteTask; changes: string[]; spawnedRepeat?: SuiteTask } {
  const nowIso = now.toISOString()
  let current: SuiteTask = {
    ...task,
    labels: [...task.labels],
    comments: [...task.comments],
  }
  const changes: string[] = []
  let completedThisRun = false
  const wasDone = Boolean(columns.find(c => c.id === task.status)?.done)

  for (const action of actions) {
    switch (action.type) {
      case 'set_priority': {
        const target = action.priority ?? 'high'
        if (current.priority !== target) {
          changes.push(`Priority: ${current.priority} → ${target}`)
          current = updateTaskDetails(current, { priority: target }, nowIso)
        }
        break
      }
      case 'add_tag': {
        const tag = normalizeTag(action.tag ?? '')
        if (tag && !current.labels.some(l => l.toLowerCase() === tag.toLowerCase())) {
          changes.push(`Add tag: #${tag}`)
          current = updateTaskDetails(current, { labels: [...current.labels, tag] }, nowIso)
        }
        break
      }
      case 'move_to_column': {
        const targetCol = action.columnId && columns.find(c => c.id === action.columnId)
        if (targetCol && canMoveIntoColumn(targetCol, current.status, loads)) {
          const prevStatus = current.status
          changes.push(
            `Column: ${taskStatusLabel([...columns], prevStatus)} → ${targetCol.label}`,
          )
          loads.set(prevStatus, Math.max(0, (loads.get(prevStatus) ?? 1) - 1))
          loads.set(targetCol.id, (loads.get(targetCol.id) ?? 0) + 1)
          current = moveTaskStatus(current, targetCol.id, nowIso, undefined, Boolean(targetCol.done))
          if (targetCol.done && !wasDone) completedThisRun = true
        }
        break
      }
      case 'set_due_offset_days': {
        const days = Math.max(0, Math.floor(action.days ?? 2))
        const targetDue = addDaysFromDate(now, days)
        if (current.dueAt !== targetDue) {
          changes.push(`Due: ${current.dueAt ?? 'none'} → ${targetDue}`)
          current = updateTaskDetails(current, { dueAt: targetDue }, nowIso)
        }
        break
      }
      case 'assign_to': {
        const assignee = action.assignee?.trim()
        if (assignee && current.ownerName !== assignee) {
          changes.push(`Assignee: ${current.ownerName ?? 'unassigned'} → ${assignee}`)
          current = updateTaskDetails(current, { ownerName: assignee }, nowIso)
        }
        break
      }
      case 'mark_done': {
        const doneColId = findDoneColumnId(columns)
        const doneCol = columns.find(c => c.id === doneColId)
        if (doneCol && canMoveIntoColumn(doneCol, current.status, loads)) {
          const prevStatus = current.status
          changes.push(
            `Column: ${taskStatusLabel([...columns], prevStatus)} → ${doneCol.label}`,
          )
          loads.set(prevStatus, Math.max(0, (loads.get(prevStatus) ?? 1) - 1))
          loads.set(doneCol.id, (loads.get(doneCol.id) ?? 0) + 1)
          current = moveTaskStatus(current, doneCol.id, nowIso, undefined, true)
          if (!wasDone) completedThisRun = true
        }
        break
      }
      case 'flag_attention': {
        const flagTag = 'needs-attention'
        if (!current.labels.some(l => l.toLowerCase() === flagTag)) {
          changes.push(`Flag: + #${flagTag}`)
          current = updateTaskDetails(
            current,
            { labels: [...current.labels, flagTag] },
            nowIso,
          )
        }
        break
      }
    }
  }

  let spawnedRepeat: SuiteTask | undefined
  const endsDone = Boolean(columns.find(c => c.id === current.status)?.done)
  if (completedThisRun && endsDone && current.repeat && current.repeat !== 'none') {
    const repeatDue = nextRepeatDue(current.dueAt, current.repeat, now)
    const firstOpenCol = columns.find(c => !c.done && !c.hidden)
    if (repeatDue && firstOpenCol && canMoveIntoColumn(firstOpenCol, '__new__', loads)) {
      loads.set(firstOpenCol.id, (loads.get(firstOpenCol.id) ?? 0) + 1)
      spawnedRepeat = updateTaskDetails(
        {
          ...createTask(current.projectId, current.title, firstOpenCol.id, nowIso),
          notes: current.notes,
          priority: current.priority,
          ownerName: current.ownerName,
          labels: [...current.labels],
          links: current.links.map(l => ({ ...l })),
          repeat: current.repeat,
          estimateHours: current.estimateHours,
          parentId: current.parentId,
        },
        {
          dueAt: repeatDue,
          checklists: current.checklists.map(list => ({
            ...list,
            items: list.items.map(item => ({ ...item, done: false })),
          })),
        },
        nowIso,
      )
    }
  }

  return { nextTask: current, changes, ...(spawnedRepeat ? { spawnedRepeat } : {}) }
}

/**
 * Pure Dry-Run Preview: computes exact matching cards and before/after diffs without mutating the store.
 */
export function dryRunBoardRule(
  store: TasksStore,
  rule: Pick<BoardRule, 'id' | 'name' | 'trigger' | 'actions'>,
  now: Date = new Date(),
  event?: RuleEventContext,
): RuleDryRunResult {
  const columns = taskColumnsForStore(store)
  const loads = buildColumnLoads(store, columns)
  const projectId = store.projects[0]?.id
  const candidates = store.tasks.filter(
    task => (!projectId || task.projectId === projectId) && !task.archivedAt,
  )

  let matchedCount = 0
  const diffs: RuleTaskDiff[] = []

  for (const task of candidates) {
    if (!taskMatchesRuleTrigger(task, rule.trigger, store, event, now)) continue
    matchedCount += 1
    const { nextTask, changes } = applyActionsToTask(task, rule.actions, columns, now, loads)
    if (changes.length === 0) continue
    diffs.push({
      taskId: task.id,
      taskTitle: task.title,
      before: {
        status: task.status,
        priority: task.priority,
        labels: [...task.labels],
        dueAt: task.dueAt,
        ownerName: task.ownerName,
        completedAt: task.completedAt,
      },
      after: {
        status: nextTask.status,
        priority: nextTask.priority,
        labels: [...nextTask.labels],
        dueAt: nextTask.dueAt,
        ownerName: nextTask.ownerName,
        completedAt: nextTask.completedAt,
      },
      changes,
    })
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    matchedCount,
    affectedCount: diffs.length,
    diffs,
  }
}

function cloneTask(task: SuiteTask): SuiteTask {
  return {
    ...task,
    labels: [...task.labels],
    blockedBy: [...task.blockedBy],
    links: task.links.map(l => ({ ...l })),
    comments: task.comments.map(c => ({ ...c })),
    missions: task.missions.map(m => ({ ...m })),
    checklists: task.checklists.map(cl => ({
      ...cl,
      items: cl.items.map(item => ({ ...item })),
    })),
  }
}

/**
 * Applies a board rule locally (zero run caps!) and returns the updated store + reversible undo snapshot.
 */
export function applyBoardRule(
  store: TasksStore,
  rule: BoardRule,
  now: Date = new Date(),
  event?: RuleEventContext,
): {
  nextStore: TasksStore
  snapshot: RuleUndoSnapshot | null
  dryRun: RuleDryRunResult
} {
  const columns = taskColumnsForStore(store)
  const nowIso = now.toISOString()
  const dryRun = dryRunBoardRule(store, rule, now, event)

  if (dryRun.affectedCount === 0) {
    return { nextStore: store, snapshot: null, dryRun }
  }

  const loads = buildColumnLoads(store, columns)
  const diffIds = new Set(dryRun.diffs.map(d => d.taskId))
  const previousTasks: SuiteTask[] = []
  const addedActivities: TaskActivity[] = []
  const spawnedRepeats: SuiteTask[] = []

  const tasks = store.tasks.map(task => {
    if (!diffIds.has(task.id)) return task
    previousTasks.push(cloneTask(task))
    const { nextTask, changes, spawnedRepeat } = applyActionsToTask(
      task,
      rule.actions,
      columns,
      now,
      loads,
    )
    if (changes.length > 0) {
      addedActivities.push(
        createActivity(task.id, 'rule', `Rule “${rule.name}”: ${changes.join(', ')}`, nowIso),
      )
    }
    if (spawnedRepeat) {
      spawnedRepeats.push(spawnedRepeat)
      addedActivities.push(
        createActivity(
          spawnedRepeat.id,
          'create',
          `Repeats ${task.repeat}: next due ${spawnedRepeat.dueAt}`,
          nowIso,
        ),
      )
    }
    return nextTask
  })

  const rules = (store.rules ?? []).map(existing =>
    existing.id === rule.id
      ? { ...existing, runCount: existing.runCount + 1, lastRunAt: nowIso, updatedAt: nowIso }
      : existing,
  )

  const snapshot: RuleUndoSnapshot = {
    id: createId('rule_undo'),
    ruleId: rule.id,
    ruleName: rule.name,
    appliedAt: nowIso,
    affectedTaskIds: previousTasks.map(t => t.id),
    previousTasks,
    diffs: dryRun.diffs.map(d => ({
      ...d,
      before: { ...d.before, labels: [...d.before.labels] },
      after: { ...d.after, labels: [...d.after.labels] },
      changes: [...d.changes],
    })),
    addedActivityIds: addedActivities.map(a => a.id),
    ...(spawnedRepeats.length ? { createdTaskIds: spawnedRepeats.map(t => t.id) } : {}),
  }

  return {
    nextStore: {
      ...store,
      tasks: [...spawnedRepeats, ...tasks],
      activity: [...addedActivities, ...store.activity],
      ...(store.rules ? { rules } : {}),
    },
    snapshot,
    dryRun,
  }
}

/**
 * Reverses a previous rule run selectively on the fields the rule changed,
 * preserving any subsequent unrelated user edits (renames, notes, comments, checklists, links, later labels).
 */
export function undoBoardRuleRun(
  store: TasksStore,
  snapshot: RuleUndoSnapshot,
): TasksStore {
  const diffById = new Map((snapshot.diffs ?? []).map(d => [d.taskId, d]))
  const prevById = new Map(snapshot.previousTasks.map(t => [t.id, t]))
  const removeActivityIds = new Set(snapshot.addedActivityIds)
  const removeCreatedTaskIds = new Set(snapshot.createdTaskIds ?? [])
  let changed = false

  const filteredTasks = removeCreatedTaskIds.size
    ? store.tasks.filter(task => {
        // Only remove a rule-spawned recurring card if it has not been edited after the rule ran.
        if (removeCreatedTaskIds.has(task.id) && task.updatedAt === snapshot.appliedAt) {
          changed = true
          return false
        }
        return true
      })
    : store.tasks

  const tasks = filteredTasks.map(task => {
    const diff = diffById.get(task.id)
    const prev = prevById.get(task.id)
    if (!prev) return task
    if (!diff) {
      changed = true
      return cloneTask(prev)
    }

    let next: SuiteTask = task
    const nowIso = new Date().toISOString()

    // Revert each field only if the rule changed it AND no subsequent manual edit overwrote it.
    if (diff.before.status !== diff.after.status && next.status === diff.after.status) {
      next = {
        ...next,
        status: diff.before.status,
        completedAt: diff.before.completedAt,
        updatedAt: nowIso,
      }
      changed = true
    }

    if (diff.before.priority !== diff.after.priority && next.priority === diff.after.priority) {
      next = { ...next, priority: diff.before.priority, updatedAt: nowIso }
      changed = true
    }

    if (diff.before.dueAt !== diff.after.dueAt && next.dueAt === diff.after.dueAt) {
      next = { ...next, dueAt: diff.before.dueAt, updatedAt: nowIso }
      changed = true
    }

    if (diff.before.ownerName !== diff.after.ownerName && next.ownerName === diff.after.ownerName) {
      next = { ...next, ownerName: diff.before.ownerName, updatedAt: nowIso }
      changed = true
    }

    // Remove only the labels that the rule added (preserving any labels added afterward!)
    const beforeSet = new Set(diff.before.labels.map(l => l.toLowerCase()))
    const addedByRule = new Set(
      diff.after.labels
        .filter(l => !beforeSet.has(l.toLowerCase()))
        .map(l => l.toLowerCase()),
    )
    if (addedByRule.size > 0) {
      const nextLabels = next.labels.filter(l => !addedByRule.has(l.toLowerCase()))
      if (nextLabels.length !== next.labels.length) {
        next = { ...next, labels: nextLabels, updatedAt: nowIso }
        changed = true
      }
    }

    return next
  })

  const activity = store.activity.filter(item => {
    if (removeActivityIds.has(item.id)) {
      changed = true
      return false
    }
    return true
  })

  if (!changed) return store
  return {
    ...store,
    tasks,
    activity,
  }
}

/**
 * Evaluates all enabled rules on the board for a single live card event (non-recursive).
 */
export function applyEnabledRulesForEvent(
  store: TasksStore,
  event: RuleEventContext,
  now: Date = new Date(),
): {
  nextStore: TasksStore
  snapshots: RuleUndoSnapshot[]
} {
  const enabledRules = (store.rules ?? []).filter(r => r.enabled)
  if (!enabledRules.length) return { nextStore: store, snapshots: [] }

  let current = store
  const snapshots: RuleUndoSnapshot[] = []
  for (const rule of enabledRules) {
    const { nextStore, snapshot } = applyBoardRule(current, rule, now, event)
    if (snapshot) {
      current = nextStore
      snapshots.push(snapshot)
    }
  }
  return { nextStore: current, snapshots }
}

/** Normalizes persisted board rules from a `.tasks` package. */
export function normalizeBoardRules(value: unknown): BoardRule[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const validTriggers = new Set<string>(Object.keys(RULE_TRIGGER_LABELS))
  const validActions = new Set<string>(Object.keys(RULE_ACTION_LABELS))
  const out: BoardRule[] = []

  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Partial<BoardRule>
    if (typeof r.id !== 'string' || !r.id.trim() || seen.has(r.id)) continue
    if (!r.trigger || typeof r.trigger !== 'object' || !validTriggers.has(r.trigger.type)) continue
    if (!Array.isArray(r.actions) || r.actions.length === 0) continue
    const actions = r.actions.filter(
      (a): a is RuleAction => Boolean(a && typeof a === 'object' && validActions.has(a.type)),
    )
    if (!actions.length) continue
    seen.add(r.id)
    const createdAt = typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString()
    const updatedAt = typeof r.updatedAt === 'string' ? r.updatedAt : createdAt
    out.push({
      id: r.id,
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'Board rule',
      plainEnglish: typeof r.plainEnglish === 'string' ? r.plainEnglish : '',
      enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
      trigger: { ...r.trigger },
      actions: actions.map(a => ({ ...a })),
      createdAt,
      updatedAt,
      runCount: typeof r.runCount === 'number' && Number.isFinite(r.runCount) ? Math.max(0, Math.floor(r.runCount)) : 0,
      ...(typeof r.lastRunAt === 'string' ? { lastRunAt: r.lastRunAt } : {}),
    })
  }
  return out
}
