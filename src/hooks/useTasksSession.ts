import { useCallback, useMemo, useRef, useState } from 'react'
import { catalogOpen, createMission as createShellMission, missionsAvailable, openMission as openShellMission, readMissionStatus, updateTasksSettings } from '../bridge/platformBridge'
import { mayKeep } from '../lib/backgroundWork'
import { missionBrief, missionLive, missionRecord, type MissionKind } from '../lib/missions'
import {
  DEFAULT_FILTERS,
  archiveDoneTasks,
  columnAtLimit,
  createActivity,
  createId,
  createTask,
  createTaskColumn,
  labelsForProject,
  moveTaskStatus,
  nextRepeatDue,
  normalizeResourceLink,
  taskColumnsForStore,
  taskStatusLabel,
  updateTaskDetails,
  visibleTasksForProject,
} from '../lib/taskModel'
import type {
  BoardRule,
  RuleAction,
  RuleTrigger,
  SuiteTask,
  TaskFilterDefinition,
  TaskFilterView,
  TaskFilters,
  TaskPriority,
  TaskProject,
  TaskRepeat,
  TaskResourceLink,
  TaskStatus,
  TaskViewMode,
  TaskColumn,
  TasksAppSettings,
  TasksStore,
} from '../types'
import {
  applyBoardRule,
  applyEnabledRulesForEvent,
  createBoardRule,
  undoBoardRuleRun,
  type RuleDryRunResult,
  type RuleUndoSnapshot,
} from '../lib/boardRules'
import { useEffect } from 'react'
import { mapConcurrent } from '../lib/mapConcurrent'

interface UseTasksSessionOptions {
  initialStore: TasksStore
  initialSettings: TasksAppSettings
  /** Path of the bound `.tasks` package (null while a board is unsaved). */
  boardPath: string | null
  /** Called after every board mutation with the new store — the document
   * lifecycle (in App) autosaves it into the bound `.tasks` package. */
  onMutated: (store: TasksStore) => void
  /** Bridge methods the shell advertised; missions need `missions.create`. */
  methods?: readonly string[]
}

export interface TasksSessionState {
  store: TasksStore
  storePath: string | null
  /** The board's single project. */
  activeProject: TaskProject
  selectedTask: SuiteTask | null
  columns: TaskColumn[]
  visibleColumns: TaskColumn[]
  hiddenColumns: TaskColumn[]
  visibleTasks: SuiteTask[]
  labels: string[]
  filterViews: TaskFilterView[]
  filters: TaskFilters
  viewMode: TaskViewMode
  setSelectedTask: (taskId: string | null) => void
  setViewMode: (mode: TaskViewMode) => void
  setFilters: (filters: TaskFilters) => void
  saveFilterView: (name: string, filters: TaskFilterDefinition) => Promise<void>
  updateFilterView: (viewId: string, name: string, filters: TaskFilterDefinition) => Promise<void>
  deleteFilterView: (viewId: string) => Promise<void>
  /** Rename the board's project (the naming surface). */
  renameActiveProject: (name: string) => void
  setActiveProjectDescription: (description: string) => void
  /** Load a board store opened from a `.tasks` package (not a mutation). */
  replaceStore: (
    store: TasksStore,
    options?: { keepSelection?: boolean; keepBoard?: boolean },
  ) => void
  /** The live store, independent of render timing. */
  readStore: () => TasksStore
  /**
   * The one write path. The producer runs synchronously over the live store,
   * so back-to-back mutations (a burst of edits, two agent tool calls in one
   * tick) compose instead of the later one overwriting the earlier one.
   */
  applyStoreUpdate: (
    producer: (current: TasksStore) => TasksStore,
  ) => Promise<TasksStore>
  createTask: (title: string, status?: TaskStatus) => Promise<string | null>
  createColumn: (label: string) => Promise<void>
  renameColumn: (status: TaskStatus, label: string) => Promise<void>
  reorderColumn: (
    status: TaskStatus,
    beforeStatus?: TaskStatus,
  ) => Promise<void>
  patchColumn: (
    status: TaskStatus,
    patch: Partial<Pick<TaskColumn, 'collapsed' | 'hidden' | 'done' | 'review' | 'wipLimit'>>,
  ) => Promise<void>
  setArchiveDoneAfterDays: (days: number) => void
  deleteColumn: (status: TaskStatus, targetStatus?: TaskStatus) => Promise<void>
  isDoneStatus: (status: TaskStatus) => boolean
  updateTask: (
    taskId: string,
    patch: Partial<{
      title: string
      notes: string
      priority: TaskPriority
      ownerName: string
      labels: string[]
      dueAt: string
      checklists: SuiteTask['checklists']
      comments: SuiteTask['comments']
      blockedBy: string[]
      parentId: string | undefined
      estimateHours: number | undefined
      loggedHours: number | undefined
      repeat: TaskRepeat | undefined
      remindAt: string | undefined
      archivedAt: string | undefined
    }>,
  ) => Promise<void>
  /** Refused (returns false) when the target column is at its WIP limit, unless forced. */
  moveTask: (taskId: string, status: TaskStatus, options?: { force?: boolean; comment?: string }) => Promise<boolean>
  moveTasks: (taskIds: string[], status: TaskStatus) => Promise<void>
  /** A card under another: same column, parentId set. */
  createSubtask: (parentId: string, title: string) => Promise<string | null>
  /** Done cards past the board's archive window leave the board. */
  archiveDone: () => Promise<number>
  restoreArchived: (taskId: string) => Promise<void>
  archivedTasks: SuiteTask[]
  /** Missions: the card is the brief, the shell runs it. */
  missionsEnabled: boolean
  createMissionForTask: (taskId: string, kind: MissionKind) => Promise<{ id: string; title: string }>
  refreshMissions: () => Promise<void>
  openMission: (missionId: string) => Promise<void>
  reorderTask: (
    taskId: string,
    status: TaskStatus,
    beforeTaskId?: string,
  ) => Promise<void>
  deleteTask: (taskId: string) => Promise<void>
  addLink: (taskId: string, link: Omit<TaskResourceLink, 'id'>) => Promise<void>
  removeLink: (taskId: string, linkId: string) => Promise<void>
  openLink: (link: TaskResourceLink) => Promise<void>
  /** Zero-cap local board automation rules (Plain-English Local Butler). */
  rules: BoardRule[]
  ruleUndoStack: RuleUndoSnapshot[]
  addRule: (input: {
    name?: string
    plainEnglish?: string
    trigger: RuleTrigger
    actions: RuleAction[]
    enabled?: boolean
  }) => Promise<BoardRule>
  toggleRule: (ruleId: string, enabled?: boolean) => Promise<void>
  deleteRule: (ruleId: string) => Promise<void>
  applyRule: (ruleId: string) => Promise<{ dryRun: RuleDryRunResult; snapshot: RuleUndoSnapshot | null }>
  undoRuleRun: (snapshotId?: string) => Promise<RuleUndoSnapshot | null>
}

function resolveFilters(settings: TasksAppSettings): TaskFilters {
  return { ...DEFAULT_FILTERS, ...settings.filters }
}

function nowIso(): string {
  return new Date().toISOString()
}

export function useTasksSession({
  initialStore,
  initialSettings,
  boardPath,
  onMutated,
  methods,
}: UseTasksSessionOptions): TasksSessionState {
  const [store, setStore] = useState(initialStore)
  // The store React renders from, mirrored in a ref that every mutation
  // updates synchronously. Producers run against the ref, never against a
  // possibly-stale render or a deferred React updater.
  const storeRef = useRef(initialStore)
  const boardGeneration = useRef(0)
  const [boardRevision, setBoardRevision] = useState(0)
  const mounted = useRef(true)
  const mutationCallback = useRef(onMutated)
  mutationCallback.current = onMutated
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; boardGeneration.current += 1 }
  }, [])
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    initialSettings.selectedTaskId ?? null,
  )
  const [filters, setFiltersState] = useState<TaskFilters>(
    resolveFilters(initialSettings),
  )
  const [viewMode, setViewModeState] = useState<TaskViewMode>(
    initialSettings.viewMode ?? 'board',
  )
  const [ruleUndoStack, setRuleUndoStack] = useState<RuleUndoSnapshot[]>([])
  const ruleUndoRef = useRef<RuleUndoSnapshot[]>([])
  const pushRuleSnapshots = useCallback((snapshots: readonly RuleUndoSnapshot[]) => {
    if (!snapshots.length) return
    const next = [...snapshots.slice().reverse(), ...ruleUndoRef.current].slice(0, 30)
    ruleUndoRef.current = next
    setRuleUndoStack(next)
  }, [])
  const activeProject = store.projects[0]
  const columns = useMemo(() => taskColumnsForStore(store), [store])
  const visibleColumns = useMemo(
    () => columns.filter(column => !column.hidden),
    [columns],
  )
  const hiddenColumns = useMemo(
    () => columns.filter(column => column.hidden),
    [columns],
  )
  const visibleTasks = useMemo(
    () => visibleTasksForProject(store, activeProject.id, filters),
    [activeProject.id, filters, store],
  )
  const selectedTask =
    store.tasks.find(task => task.id === selectedTaskId && !task.archivedAt) ??
    visibleTasks[0] ??
    null
  const labels = useMemo(
    () => labelsForProject(store, activeProject.id),
    [activeProject.id, store],
  )
  const archivedTasks = useMemo(
    () => store.tasks.filter(task => task.archivedAt).sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? '')),
    [store],
  )
  const missionsEnabled = missionsAvailable(methods ?? [])

  const readStore = useCallback(() => storeRef.current, [])

  // Every board mutation updates in-memory state and notifies App, which
  // autosaves it into the bound `.tasks` package through the document
  // lifecycle. There is no global store write any more.
  const applyStoreUpdate = useCallback(
    async (producer: (current: TasksStore) => TasksStore) => {
      const next = producer(storeRef.current)
      if (next === storeRef.current) return next
      storeRef.current = next
      setStore(next)
      mutationCallback.current(next)
      return next
    },
    [],
  )

  const replaceStore = useCallback(
    (next: TasksStore, options?: { keepSelection?: boolean; keepBoard?: boolean }) => {
      // keepBoard: the same board, changed by someone else (live) — work in flight on it stands.
      if (!options?.keepBoard) {
        boardGeneration.current += 1
        setBoardRevision(boardGeneration.current)
        ruleUndoRef.current = []
        setRuleUndoStack([])
      }
      storeRef.current = next
      setStore(next)
      if (!options?.keepSelection) setSelectedTaskId(null)
    },
    [],
  )

  const updateActiveProject = useCallback(
    (patch: Partial<Pick<TaskProject, 'name' | 'description'>>) => {
      void applyStoreUpdate(current => ({
        ...current,
        projects: current.projects.map((project, index) =>
          index === 0 ? { ...project, ...patch, updatedAt: nowIso() } : project,
        ),
      }))
    },
    [applyStoreUpdate],
  )

  const renameActiveProject = useCallback(
    (name: string) => {
      const trimmed = name.trim()
      if (!trimmed || trimmed === storeRef.current.projects[0]?.name) return
      updateActiveProject({ name: trimmed })
    },
    [updateActiveProject],
  )

  const setActiveProjectDescription = useCallback(
    (description: string) => {
      const trimmed = description.trim()
      if (trimmed === storeRef.current.projects[0]?.description) return
      updateActiveProject({ description: trimmed })
    },
    [updateActiveProject],
  )

  const persistSettings = useCallback(
    async (patch: Partial<TasksAppSettings>) => {
      await updateTasksSettings(patch).catch(() => undefined)
    },
    [],
  )

  const setSelectedTask = useCallback(
    (taskId: string | null) => {
      setSelectedTaskId(taskId)
      void persistSettings({ selectedTaskId: taskId ?? undefined })
    },
    [persistSettings],
  )

  const setViewMode = useCallback(
    (mode: TaskViewMode) => {
      setViewModeState(mode)
      void persistSettings({ viewMode: mode })
    },
    [persistSettings],
  )

  const setFilters = useCallback(
    (next: TaskFilters) => {
      setFiltersState(next)
      void persistSettings({ filters: next })
    },
    [persistSettings],
  )

  const saveFilterView = useCallback(
    async (name: string, definition: TaskFilterDefinition) => {
      const cleanName = name.trim().slice(0, 80)
      if (!cleanName) return
      const cleanFilters: TaskFilterDefinition = {
        owner: definition.owner.trim(),
        status: definition.status,
        label: definition.label.trim(),
      }
      const now = nowIso()
      await applyStoreUpdate(current => {
        const views = current.filterViews ?? []
        const existing = views.find(view => view.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase())
        if (existing) {
          return {
            ...current,
            filterViews: views.map(view => view.id === existing.id ? { ...view, name: cleanName, filters: cleanFilters, updatedAt: now } : view),
          }
        }
        return {
          ...current,
          filterViews: [{ id: createId('filter-view'), name: cleanName, filters: cleanFilters, createdAt: now, updatedAt: now }, ...views],
        }
      })
    },
    [applyStoreUpdate],
  )

  const updateFilterView = useCallback(
    async (viewId: string, name: string, definition: TaskFilterDefinition) => {
      const cleanName = name.trim().slice(0, 80)
      if (!cleanName) return
      const cleanFilters: TaskFilterDefinition = {
        owner: definition.owner.trim(),
        status: definition.status,
        label: definition.label.trim(),
      }
      await applyStoreUpdate(current => {
        const views = current.filterViews ?? []
        if (!views.some(view => view.id === viewId)) return current
        return {
          ...current,
          filterViews: views.map(view => view.id === viewId ? { ...view, name: cleanName, filters: cleanFilters, updatedAt: nowIso() } : view),
        }
      })
    },
    [applyStoreUpdate],
  )

  const deleteFilterView = useCallback(
    async (viewId: string) => {
      await applyStoreUpdate(current => {
        const views = current.filterViews ?? []
        if (!views.some(view => view.id === viewId)) return current
        return { ...current, filterViews: views.filter(view => view.id !== viewId) }
      })
    },
    [applyStoreUpdate],
  )

  const createTaskAction = useCallback(
    async (title: string, status: TaskStatus = 'inbox') => {
      const trimmed = title.trim()
      if (!trimmed) return null
      const generation = boardGeneration.current
      let createdId: string | null = null
      await applyStoreUpdate(current => {
        if (columnAtLimit(current, status)) throw new Error(`${taskStatusLabel(taskColumnsForStore(current), status)} is at its limit — finish a card there first.`)
        const created = createTask(current.projects[0].id, trimmed, status)
        const task = moveTaskStatus(
          created,
          status,
          created.updatedAt,
          undefined,
          Boolean(
            taskColumnsForStore(current).find(column => column.id === status)
              ?.done,
          ),
        )
        createdId = task.id
        const activity = createActivity(task.id, 'create', 'Created task')
        const baseStore: TasksStore = {
          ...current,
          tasks: [task, ...current.tasks],
          activity: [activity, ...current.activity],
        }
        const evaluated = applyEnabledRulesForEvent(baseStore, {
          type: 'card_created',
          taskId: task.id,
        })
        if (evaluated.snapshots.length) pushRuleSnapshots(evaluated.snapshots)
        return evaluated.nextStore
      })
      if (createdId && generation === boardGeneration.current) setSelectedTask(createdId)
      return createdId
    },
    [applyStoreUpdate, pushRuleSnapshots, setSelectedTask],
  )

  const createColumn = useCallback(
    async (label: string) => {
      await applyStoreUpdate(current => {
        const existing = taskColumnsForStore(current)
        const column = createTaskColumn(label, existing)
        if (!column) return current
        return { ...current, columns: [...existing, column] }
      })
    },
    [applyStoreUpdate],
  )

  const isDoneStatus = useCallback(
    (status: TaskStatus) =>
      Boolean(columns.find(column => column.id === status)?.done),
    [columns],
  )

  const renameColumn = useCallback(
    async (status: TaskStatus, label: string) => {
      const trimmed = label.trim()
      if (!trimmed) return
      await applyStoreUpdate(current => ({
        ...current,
        columns: taskColumnsForStore(current).map(column =>
          column.id === status ? { ...column, label: trimmed } : column,
        ),
      }))
    },
    [applyStoreUpdate],
  )

  const reorderColumn = useCallback(
    async (status: TaskStatus, beforeStatus?: TaskStatus) => {
      if (status === beforeStatus) return
      await applyStoreUpdate(current => {
        const ordered = taskColumnsForStore(current)
        const moving = ordered.find(column => column.id === status)
        if (!moving) return current
        const rest = ordered.filter(column => column.id !== status)
        const beforeIndex = beforeStatus
          ? rest.findIndex(column => column.id === beforeStatus)
          : -1
        rest.splice(beforeIndex >= 0 ? beforeIndex : rest.length, 0, moving)
        return { ...current, columns: rest }
      })
    },
    [applyStoreUpdate],
  )

  const setArchiveDoneAfterDays = useCallback(
    (days: number) => {
      const clean = Math.max(0, Math.min(365, Math.floor(days)))
      updateActiveProject({ archiveDoneAfterDays: clean } as Partial<Pick<TaskProject, 'name' | 'description'>>)
    },
    [updateActiveProject],
  )

  const patchColumn = useCallback(
    async (
      status: TaskStatus,
      patch: Partial<Pick<TaskColumn, 'collapsed' | 'hidden' | 'done' | 'review' | 'wipLimit'>>,
    ) => {
      await applyStoreUpdate(current => {
        const columns = taskColumnsForStore(current)
        const column = columns.find(column => column.id === status)
        if (!column) return current
        const completionChanged =
          patch.done !== undefined && Boolean(column.done) !== patch.done
        const now = nowIso()
        return {
          ...current,
          columns: columns.map(column =>
            column.id === status
              ? { ...column, ...patch, ...(patch.wipLimit !== undefined && !(patch.wipLimit > 0) ? { wipLimit: undefined } : {}) }
              : column,
          ),
          tasks: completionChanged
            ? current.tasks.map(task =>
                task.status === status
                  ? moveTaskStatus(task, status, now, undefined, patch.done)
                  : task,
              )
            : current.tasks,
        }
      })
    },
    [applyStoreUpdate],
  )

  const deleteColumn = useCallback(
    async (status: TaskStatus, targetStatus?: TaskStatus) => {
      await applyStoreUpdate(current => {
        const currentColumns = taskColumnsForStore(current)
        const remaining = currentColumns.filter(column => column.id !== status)
        if (
          remaining.length === currentColumns.length ||
          remaining.length === 0
        )
          return current
        const target =
          targetStatus && remaining.some(column => column.id === targetStatus)
            ? targetStatus
            : remaining.find(column => !column.hidden)?.id ?? remaining[0].id
        const targetDone = Boolean(
          remaining.find(column => column.id === target)?.done,
        )
        const now = nowIso()
        return {
          ...current,
          columns: remaining,
          tasks: current.tasks.map(task =>
            task.status === status
              ? moveTaskStatus(task, target, now, task.order, targetDone)
              : task,
          ),
        }
      })
    },
    [applyStoreUpdate],
  )

  const updateTask = useCallback(
    async (
      taskId: string,
      patch: Parameters<TasksSessionState['updateTask']>[1],
    ) => {
      await applyStoreUpdate(current => {
        const prior = current.tasks.find(t => t.id === taskId)
        if (!prior) return current
        let next: TasksStore = {
          ...current,
          tasks: current.tasks.map(task =>
            task.id === taskId ? updateTaskDetails(task, patch) : task,
          ),
        }
        const snapshots: RuleUndoSnapshot[] = []
        if (patch.labels) {
          const prevSet = new Set(prior.labels.map(l => l.toLowerCase()))
          const addedTags = patch.labels.filter(l => !prevSet.has(l.toLowerCase()))
          if (addedTags.length) {
            const res = applyEnabledRulesForEvent(next, { type: 'tag_added', taskId, addedTags })
            next = res.nextStore
            snapshots.push(...res.snapshots)
          }
        }
        if (patch.priority && patch.priority !== prior.priority) {
          const res = applyEnabledRulesForEvent(next, { type: 'priority_set', taskId, priority: patch.priority })
          next = res.nextStore
          snapshots.push(...res.snapshots)
        }
        if (patch.checklists) {
          const res = applyEnabledRulesForEvent(next, { type: 'subtasks_all_completed', taskId })
          next = res.nextStore
          snapshots.push(...res.snapshots)
        }
        if (patch.dueAt !== undefined && patch.dueAt !== prior.dueAt) {
          const res = applyEnabledRulesForEvent(next, { type: 'card_overdue', taskId })
          next = res.nextStore
          snapshots.push(...res.snapshots)
        }
        if (snapshots.length) pushRuleSnapshots(snapshots)
        return next
      })
    },
    [applyStoreUpdate, pushRuleSnapshots],
  )

  const moveTask = useCallback(
    async (taskId: string, status: TaskStatus, options?: { force?: boolean; comment?: string }) => {
      const before = storeRef.current.tasks.find(candidate => candidate.id === taskId)
      if (!before || before.status === status) return true
      if (!options?.force && columnAtLimit(storeRef.current, status)) return false
      await applyStoreUpdate(current => {
        const task = current.tasks.find(candidate => candidate.id === taskId)
        if (!task || task.status === status) return current
        const currentColumns = taskColumnsForStore(current)
        const done = Boolean(
          currentColumns.find(column => column.id === status)?.done,
        )
        const now = nowIso()
        const activity = createActivity(
          taskId,
          'move',
          `Moved to ${taskStatusLabel(currentColumns, status)}`,
          now,
        )
        const moved = moveTaskStatus(task, status, now, undefined, done)
        const comment = options?.comment?.trim()
        if (comment) moved.comments = [{ id: createId('comment'), authorName: 'PureScience User', text: comment, createdAt: now, updatedAt: now }, ...moved.comments]
        // A repeating card that is done comes back as a fresh open card.
        const repeatDue = done && task.repeat ? nextRepeatDue(task.dueAt, task.repeat) : undefined
        const firstOpen = currentColumns.find(column => !column.done && !column.hidden)?.id ?? 'inbox'
        const reborn = repeatDue
          ? updateTaskDetails(
              { ...createTask(task.projectId, task.title, firstOpen), notes: task.notes, priority: task.priority, ownerName: task.ownerName, labels: task.labels, links: task.links, repeat: task.repeat, estimateHours: task.estimateHours, parentId: task.parentId },
              { dueAt: repeatDue, checklists: task.checklists.map(list => ({ ...list, items: list.items.map(item => ({ ...item, done: false })) })) },
              now,
            )
          : null
        const baseStore: TasksStore = {
          ...current,
          tasks: [
            ...(reborn ? [reborn] : []),
            ...current.tasks.map(candidate => (candidate.id === taskId ? moved : candidate)),
          ],
          activity: [
            ...(reborn ? [createActivity(reborn.id, 'create', `Repeats ${task.repeat}: next due ${repeatDue}`, now)] : []),
            activity,
            ...current.activity,
          ],
        }
        const snapshots: RuleUndoSnapshot[] = []
        let next = baseStore
        const moveEval = applyEnabledRulesForEvent(next, {
          type: 'card_moved_to_column',
          taskId,
          columnId: status,
        })
        next = moveEval.nextStore
        snapshots.push(...moveEval.snapshots)
        if (done && task.parentId) {
          const parentEval = applyEnabledRulesForEvent(next, {
            type: 'subtasks_all_completed',
            taskId: task.parentId,
          })
          next = parentEval.nextStore
          snapshots.push(...parentEval.snapshots)
        }
        if (snapshots.length) pushRuleSnapshots(snapshots)
        return next
      })
      return true
    },
    [applyStoreUpdate, pushRuleSnapshots],
  )

  const moveTasks = useCallback(
    async (taskIds: string[], status: TaskStatus) => {
      for (const taskId of taskIds) await moveTask(taskId, status, { force: true })
    },
    [moveTask],
  )

  const createSubtask = useCallback(
    async (parentId: string, title: string) => {
      const trimmed = title.trim()
      const parent = storeRef.current.tasks.find(task => task.id === parentId)
      if (!trimmed || !parent) return null
      let createdId: string | null = null
      await applyStoreUpdate(current => {
        const created = updateTaskDetails(createTask(current.projects[0].id, trimmed, parent.status), { parentId }, nowIso())
        createdId = created.id
        return {
          ...current,
          tasks: [...current.tasks, created],
          activity: [createActivity(created.id, 'create', `Created as a subtask of “${parent.title}”`), ...current.activity],
        }
      })
      return createdId
    },
    [applyStoreUpdate],
  )

  const archiveDone = useCallback(async () => {
    let count = 0
    await applyStoreUpdate(current => {
      const next = archiveDoneTasks(current)
      if (next === current) return current
      count = next.tasks.filter(task => task.archivedAt).length - current.tasks.filter(task => task.archivedAt).length
      return next
    })
    return count
  }, [applyStoreUpdate])

  const restoreArchived = useCallback(
    async (taskId: string) => {
      await applyStoreUpdate(current => ({
        ...current,
        tasks: current.tasks.map(task => (task.id === taskId ? updateTaskDetails(task, { archivedAt: undefined }) : task)),
        activity: [createActivity(taskId, 'restore', 'Restored from the archive'), ...current.activity],
      }))
    },
    [applyStoreUpdate],
  )

  // Once a board is open, done cards past the archive window leave it,
  // and enabled overdue rules sweep on open and periodically while the board stays open.
  useEffect(() => {
    const sweepOverdue = () => {
      const current = storeRef.current
      const overdueRules = (current.rules ?? []).filter(r => r.enabled && r.trigger.type === 'card_overdue')
      if (!overdueRules.length) return
      void applyStoreUpdate(live => {
        let next = live
        const snapshots: RuleUndoSnapshot[] = []
        for (const rule of (live.rules ?? []).filter(r => r.enabled && r.trigger.type === 'card_overdue')) {
          const applied = applyBoardRule(next, rule)
          if (applied.snapshot) {
            next = applied.nextStore
            snapshots.push(applied.snapshot)
          }
        }
        if (snapshots.length) pushRuleSnapshots(snapshots)
        return next
      })
    }
    const timer = setTimeout(() => {
      void archiveDone()
      sweepOverdue()
    }, 1500)
    const interval = setInterval(sweepOverdue, 60_000)
    return () => {
      clearTimeout(timer)
      clearInterval(interval)
    }
  }, [archiveDone, activeProject.id, applyStoreUpdate, pushRuleSnapshots])

  const createMissionForTask = useCallback(
    async (taskId: string, kind: MissionKind) => {
      const task = storeRef.current.tasks.find(candidate => candidate.id === taskId)
      if (!task) throw new Error('Unknown task.')
      if (!missionsEnabled) throw new Error('This shell does not offer assignments to apps yet.')
      const generation = boardGeneration.current
      const brief = missionBrief(kind, task, boardPath, taskColumnsForStore(storeRef.current))
      const mission = await createShellMission({ ...brief, autoStart: true })
      if (!mounted.current || generation !== boardGeneration.current || !storeRef.current.tasks.some(candidate => candidate.id === taskId)) {
        throw new Error('Assignment created, but the original card is no longer open. Find the assignment in Assignments.')
      }
      const record = missionRecord(mission.id, brief.title)
      await applyStoreUpdate(current => ({
        ...current,
        tasks: current.tasks.map(candidate =>
          candidate.id === taskId
            ? updateTaskDetails(candidate, {
                missions: [...candidate.missions, { ...record, phase: 'planning' }],
                links: [...candidate.links, normalizeResourceLink({ type: 'mission', title: `Assignment · ${brief.title}`, resourceId: mission.id })],
              })
            : candidate,
        ),
        activity: [createActivity(taskId, 'mission', `Assignment created: ${kind === 'do' ? 'do the task' : kind === 'steps' ? 'break it into steps' : kind === 'draft' ? 'draft the linked document' : 'find what it depends on'}`), ...current.activity],
      }))
      return { id: mission.id, title: brief.title }
    },
    [applyStoreUpdate, boardPath, missionsEnabled],
  )

  const missionPoll = useRef<{ generation: number; promise: Promise<void> } | null>(null)
  const refreshMissions = useCallback((): Promise<void> => {
    if (!missionsEnabled || !mounted.current) return Promise.resolve()
    const generation = boardGeneration.current
    if (missionPoll.current?.generation === generation) return missionPoll.current.promise
    const isCurrent = () => mounted.current && generation === boardGeneration.current
    const live = storeRef.current.tasks.flatMap(task => task.missions.filter(missionLive).map(mission => ({ taskId: task.id, mission })))
    if (!live.length) return Promise.resolve()
    const ids = [...new Set(live.map(entry => entry.mission.id))]
    const promise = (async () => {
      try {
        // one copy polls: each that did would add its own line when an assignment finished
        if (!(await mayKeep())) return
        if (!isCurrent()) return
        const statuses = await mapConcurrent(ids, async id => ({ id, status: await readMissionStatus(id).catch(() => null) }), isCurrent)
        if (!isCurrent()) return
        const byId = new Map(statuses.map(entry => [entry.id, entry.status]))
        const captured = new Map(live.map(entry => [`${entry.taskId}:${entry.mission.id}`, entry.mission.phase]))
        const now = nowIso()
        await applyStoreUpdate(current => {
          const activity = [] as TasksStore['activity']
          let changed = false
          const tasks = current.tasks.map(task => {
            let taskChanged = false
            const missions = task.missions.map(mission => {
              const key = `${task.id}:${mission.id}`
              const status = byId.get(mission.id)
              // A tool may have removed/updated the link while the read was in flight.
              if (!captured.has(key) || captured.get(key) !== mission.phase || !missionLive(mission) || !status || status.phase === mission.phase) return mission
              changed = taskChanged = true
              if (['done', 'failed', 'needsYou'].includes(status.phase)) {
                activity.push(createActivity(task.id, 'mission', `Assignment ${status.phase === 'done' ? 'finished' : status.phase === 'failed' ? 'failed' : 'needs you'}: ${mission.title}`, now))
              }
              return { ...mission, phase: status.phase, checkedAt: now }
            })
            return taskChanged ? updateTaskDetails(task, { missions }, now) : task
          })
          return changed ? { ...current, tasks, activity: [...activity, ...current.activity] } : current
        })
      } finally {
        if (missionPoll.current?.generation === generation) missionPoll.current = null
      }
    })()
    missionPoll.current = { generation, promise }
    return promise
  }, [applyStoreUpdate, missionsEnabled])

  // Task edits do not restart polling. Only a new board or a changed set of live missions does.
  const liveMissionKey = [...new Set(store.tasks.flatMap(task => task.missions.filter(missionLive).map(mission => mission.id)))].sort().join('\n')
  useEffect(() => {
    if (!missionsEnabled || !liveMissionKey) return
    const timer = setInterval(() => { void refreshMissions() }, 8000)
    void refreshMissions()
    return () => clearInterval(timer)
  }, [missionsEnabled, refreshMissions, liveMissionKey, boardRevision])

  const openMission = useCallback(async (missionId: string) => { await openShellMission(missionId) }, [])

  const reorderTask = useCallback(
    async (taskId: string, status: TaskStatus, beforeTaskId?: string) => {
      await applyStoreUpdate(current => {
        const movingTask = current.tasks.find(task => task.id === taskId)
        if (!movingTask) return current
        const currentColumns = taskColumnsForStore(current)
        const columnTasks = current.tasks
          .filter(task => task.id !== taskId && task.status === status)
          .sort((a, b) => a.order - b.order)
        const beforeIndex = beforeTaskId
          ? columnTasks.findIndex(task => task.id === beforeTaskId)
          : -1
        const insertIndex = beforeIndex >= 0 ? beforeIndex : columnTasks.length
        const statusChanged = movingTask.status !== status
        const done = Boolean(
          currentColumns.find(column => column.id === status)?.done,
        )
        // Renumber the whole column so orders never tie (ties made drops land
        // somewhere else than the line showed); the moving card takes its slot.
        const sequence = [...columnTasks]
        sequence.splice(insertIndex, 0, movingTask)
        const orders = new Map(sequence.map((task, index) => [task.id, (index + 1) * 1000]))
        const now = nowIso()
        const baseStore: TasksStore = {
          ...current,
          tasks: current.tasks.map(task =>
            task.id === taskId
              ? moveTaskStatus(task, status, now, orders.get(task.id), done)
              : orders.has(task.id) && task.order !== orders.get(task.id)
              ? { ...task, order: orders.get(task.id)! }
              : task,
          ),
          activity: statusChanged
            ? [
                createActivity(
                  taskId,
                  'move',
                  `Moved to ${taskStatusLabel(currentColumns, status)}`,
                ),
                ...current.activity,
              ]
            : current.activity,
        }
        if (!statusChanged) return baseStore
        const snapshots: RuleUndoSnapshot[] = []
        let next = baseStore
        const moveEval = applyEnabledRulesForEvent(next, {
          type: 'card_moved_to_column',
          taskId,
          columnId: status,
        })
        next = moveEval.nextStore
        snapshots.push(...moveEval.snapshots)
        if (done && movingTask.parentId) {
          const parentEval = applyEnabledRulesForEvent(next, {
            type: 'subtasks_all_completed',
            taskId: movingTask.parentId,
          })
          next = parentEval.nextStore
          snapshots.push(...parentEval.snapshots)
        }
        if (snapshots.length) pushRuleSnapshots(snapshots)
        return next
      })
    },
    [applyStoreUpdate, pushRuleSnapshots],
  )

  const deleteTask = useCallback(
    async (taskId: string) => {
      await applyStoreUpdate(current => ({
        ...current,
        tasks: current.tasks.filter(task => task.id !== taskId),
        activity: current.activity.filter(item => item.taskId !== taskId),
      }))
      setSelectedTask(null)
    },
    [applyStoreUpdate, setSelectedTask],
  )

  const addLink = useCallback(
    async (taskId: string, link: Omit<TaskResourceLink, 'id'>) => {
      const normalized = normalizeResourceLink(link)
      const activity = createActivity(
        taskId,
        'link',
        `Linked ${normalized.title}`,
      )
      await applyStoreUpdate(current => ({
        ...current,
        tasks: current.tasks.map(task =>
          task.id === taskId
            ? updateTaskDetails(task, { links: [...task.links, normalized] })
            : task,
        ),
        activity: [activity, ...current.activity],
      }))
    },
    [applyStoreUpdate],
  )

  const removeLink = useCallback(
    async (taskId: string, linkId: string) => {
      await applyStoreUpdate(current => ({
        ...current,
        tasks: current.tasks.map(task =>
          task.id === taskId
            ? updateTaskDetails(task, {
                links: task.links.filter(link => link.id !== linkId),
              })
            : task,
        ),
      }))
    },
    [applyStoreUpdate],
  )

  const openLink = useCallback(async (link: TaskResourceLink) => {
    if (!link.path?.trim()) return
    await catalogOpen({
      path: link.path,
      name: link.title,
      ...(link.appSlug ? { appSlug: link.appSlug } : {}),
    })
  }, [])

  const addRule = useCallback(
    async (input: {
      name?: string
      plainEnglish?: string
      trigger: RuleTrigger
      actions: RuleAction[]
      enabled?: boolean
    }) => {
      const rule = createBoardRule(input, taskColumnsForStore(storeRef.current), nowIso())
      await applyStoreUpdate(current => ({
        ...current,
        rules: [rule, ...(current.rules ?? [])],
      }))
      return rule
    },
    [applyStoreUpdate],
  )

  const toggleRule = useCallback(
    async (ruleId: string, enabled?: boolean) => {
      await applyStoreUpdate(current => {
        const rules = current.rules ?? []
        if (!rules.some(r => r.id === ruleId)) return current
        return {
          ...current,
          rules: rules.map(r =>
            r.id === ruleId
              ? { ...r, enabled: enabled ?? !r.enabled, updatedAt: nowIso() }
              : r,
          ),
        }
      })
    },
    [applyStoreUpdate],
  )

  const deleteRule = useCallback(
    async (ruleId: string) => {
      await applyStoreUpdate(current => {
        const rules = current.rules ?? []
        if (!rules.some(r => r.id === ruleId)) return current
        return {
          ...current,
          rules: rules.filter(r => r.id !== ruleId),
        }
      })
    },
    [applyStoreUpdate],
  )

  const applyRule = useCallback(
    async (ruleId: string) => {
      let result: { dryRun: RuleDryRunResult; snapshot: RuleUndoSnapshot | null } = {
        dryRun: { ruleId, ruleName: '', matchedCount: 0, affectedCount: 0, diffs: [] },
        snapshot: null,
      }
      await applyStoreUpdate(current => {
        const rule = (current.rules ?? []).find(r => r.id === ruleId)
        if (!rule) return current
        const applied = applyBoardRule(current, rule)
        result = { dryRun: applied.dryRun, snapshot: applied.snapshot }
        if (applied.snapshot) pushRuleSnapshots([applied.snapshot])
        return applied.nextStore
      })
      return result
    },
    [applyStoreUpdate, pushRuleSnapshots],
  )

  const undoRuleRun = useCallback(
    async (snapshotId?: string) => {
      const target = snapshotId
        ? ruleUndoRef.current.find(s => s.id === snapshotId)
        : ruleUndoRef.current[0]
      if (!target) return null
      await applyStoreUpdate(current => undoBoardRuleRun(current, target))
      const remaining = ruleUndoRef.current.filter(s => s.id !== target.id)
      ruleUndoRef.current = remaining
      setRuleUndoStack(remaining)
      return target
    },
    [applyStoreUpdate],
  )

  return {
    store,
    storePath: boardPath,
    activeProject,
    selectedTask,
    columns,
    visibleColumns,
    hiddenColumns,
    visibleTasks,
    labels,
    filterViews: store.filterViews ?? [],
    filters,
    viewMode,
    setSelectedTask,
    setViewMode,
    setFilters,
    saveFilterView,
    updateFilterView,
    deleteFilterView,
    renameActiveProject,
    setActiveProjectDescription,
    replaceStore,
    readStore,
    applyStoreUpdate,
    createTask: createTaskAction,
    createColumn,
    renameColumn,
    reorderColumn,
    patchColumn,
    setArchiveDoneAfterDays,
    deleteColumn,
    isDoneStatus,
    updateTask,
    moveTask,
    moveTasks,
    createSubtask,
    archiveDone,
    restoreArchived,
    archivedTasks,
    missionsEnabled,
    createMissionForTask,
    refreshMissions,
    openMission,
    reorderTask,
    deleteTask,
    addLink,
    removeLink,
    openLink,
    rules: store.rules ?? [],
    ruleUndoStack,
    addRule,
    toggleRule,
    deleteRule,
    applyRule,
    undoRuleRun,
  }
}
