import { describe, expect, it } from 'vitest'
import { mergeBoard } from './boardMerge'
import {
  DEFAULT_TASK_COLUMNS,
  createTask,
  starterBoardStore,
  updateTaskDetails,
} from './taskModel'
import { parseTaskPackageStore, taskPackageContent } from './taskPackage'
import {
  applyBoardRule,
  applyEnabledRulesForEvent,
  createBoardRule,
  dryRunBoardRule,
  formatRuleAsPlainEnglish,
  parsePlainEnglishRule,
  undoBoardRuleRun,
} from './boardRules'

const NOW = new Date(2026, 11, 2, 10, 0, 0)

describe('boardRules plain-English parser', () => {
  it('parses all 6 triggers and all 7 actions accurately', () => {
    const r1 = parsePlainEnglishRule(
      'When a card moves to Review, add tag #qa and set priority high',
      DEFAULT_TASK_COLUMNS,
    )
    expect(r1.ok).toBe(true)
    if (r1.ok) {
      expect(r1.trigger).toEqual({ type: 'card_moved_to_column', columnId: 'review' })
      expect(r1.actions).toEqual([
        { type: 'add_tag', tag: 'qa' },
        { type: 'set_priority', priority: 'high' },
      ])
    }

    const r2 = parsePlainEnglishRule(
      'When a card is created, assign to @alex and set due in 3 days',
      DEFAULT_TASK_COLUMNS,
    )
    expect(r2.ok).toBe(true)
    if (r2.ok) {
      expect(r2.trigger).toEqual({ type: 'card_created' })
      expect(r2.actions).toEqual([
        { type: 'assign_to', assignee: 'alex' },
        { type: 'set_due_offset_days', days: 3 },
      ])
    }

    const r3 = parsePlainEnglishRule(
      'When a card is overdue, flag attention and set priority high',
      DEFAULT_TASK_COLUMNS,
    )
    expect(r3.ok).toBe(true)
    if (r3.ok) {
      expect(r3.trigger).toEqual({ type: 'card_overdue' })
      expect(r3.actions[0].type).toBe('flag_attention')
      expect(r3.actions[1]).toEqual({ type: 'set_priority', priority: 'high' })
    }

    const r4 = parsePlainEnglishRule(
      'When tag #urgent is added, move to Doing',
      DEFAULT_TASK_COLUMNS,
    )
    expect(r4.ok).toBe(true)
    if (r4.ok) {
      expect(r4.trigger).toEqual({ type: 'tag_added', tag: 'urgent' })
      expect(r4.actions).toEqual([{ type: 'move_to_column', columnId: 'doing' }])
    }

    const r5 = parsePlainEnglishRule(
      'When priority is set to high, add tag #escalated',
      DEFAULT_TASK_COLUMNS,
    )
    expect(r5.ok).toBe(true)
    if (r5.ok) {
      expect(r5.trigger).toEqual({ type: 'priority_set', priority: 'high' })
      expect(r5.actions).toEqual([{ type: 'add_tag', tag: 'escalated' }])
    }

    const r6 = parsePlainEnglishRule(
      'When all subtasks are completed, mark done',
      DEFAULT_TASK_COLUMNS,
    )
    expect(r6.ok).toBe(true)
    if (r6.ok) {
      expect(r6.trigger).toEqual({ type: 'subtasks_all_completed' })
      expect(r6.actions).toEqual([{ type: 'mark_done' }])
    }
  })

  it('returns clear errors and hints for malformed sentences or unknown columns', () => {
    const badCol = parsePlainEnglishRule(
      'When a card moves to Mars, add tag #qa',
      DEFAULT_TASK_COLUMNS,
    )
    expect(badCol.ok).toBe(false)
    if (!badCol.ok) {
      expect(badCol.error).toContain('Mars')
      expect(badCol.error).toContain('Review')
    }

    const noSplit = parsePlainEnglishRule('Just do something', DEFAULT_TASK_COLUMNS)
    expect(noSplit.ok).toBe(false)

    // Rejects negated actions instead of reversing intent
    const negated = parsePlainEnglishRule(
      'When a card is overdue, do not mark done',
      DEFAULT_TASK_COLUMNS,
    )
    expect(negated.ok).toBe(false)

    // Rejects silently dropped qualifiers on card_created
    const scopedCreate = parsePlainEnglishRule(
      'When a card is created in Inbox, add tag #qa',
      DEFAULT_TASK_COLUMNS,
    )
    expect(scopedCreate.ok).toBe(false)
    const qualifiedCreate = parsePlainEnglishRule(
      'When a high-priority card is created, mark it done',
      DEFAULT_TASK_COLUMNS,
    )
    expect(qualifiedCreate.ok).toBe(false)
  })

  it('formats structured rules back into clean plain English', () => {
    const text = formatRuleAsPlainEnglish(
      { type: 'card_moved_to_column', columnId: 'review' },
      [
        { type: 'add_tag', tag: 'qa' },
        { type: 'set_due_offset_days', days: 2 },
      ],
      DEFAULT_TASK_COLUMNS,
    )
    expect(text).toBe('When a card moves to Review, add tag #qa and set due in 2 days')
  })
})

describe('boardRules evaluation, dry-run, unlimited local apply & reversible undo', () => {
  it('computes non-mutating dry-run diffs, applies rule, and reverses cleanly on undo', () => {
    const store = starterBoardStore('Ops Board', NOW.toISOString())
    const pid = store.projects[0].id
    const tReview = createTask(pid, 'Verify safety report', 'review', NOW.toISOString())
    const tInbox = createTask(pid, 'Draft agenda', 'inbox', NOW.toISOString())
    const rule = createBoardRule(
      {
        plainEnglish: 'When a card moves to Review, add tag #qa and set priority high',
        trigger: { type: 'card_moved_to_column', columnId: 'review' },
        actions: [
          { type: 'add_tag', tag: 'qa' },
          { type: 'set_priority', priority: 'high' },
        ],
      },
      DEFAULT_TASK_COLUMNS,
      NOW.toISOString(),
    )
    store.tasks = [tReview, tInbox]
    store.rules = [rule]

    // Dry-run does not mutate store
    const dryRun = dryRunBoardRule(store, rule, NOW)
    expect(dryRun.matchedCount).toBe(1)
    expect(dryRun.affectedCount).toBe(1)
    expect(dryRun.diffs[0]).toMatchObject({
      taskId: tReview.id,
      before: { priority: 'normal', labels: [] },
      after: { priority: 'high', labels: ['qa'] },
    })
    expect(store.tasks[0].priority).toBe('normal')
    expect(store.tasks[0].labels).toEqual([])

    // Apply rule
    const applied = applyBoardRule(store, rule, NOW)
    expect(applied.snapshot).not.toBeNull()
    const updatedReview = applied.nextStore.tasks.find(t => t.id === tReview.id)!
    expect(updatedReview.priority).toBe('high')
    expect(updatedReview.labels).toEqual(['qa'])
    expect(applied.nextStore.rules![0].runCount).toBe(1)
    expect(applied.nextStore.activity).toHaveLength(1)

    // Undo restores exact prior card state and removes rule activity
    const undone = undoBoardRuleRun(applied.nextStore, applied.snapshot!)
    const restoredReview = undone.tasks.find(t => t.id === tReview.id)!
    expect(restoredReview.priority).toBe('normal')
    expect(restoredReview.labels).toEqual([])
    expect(undone.activity).toHaveLength(0)
  })

  it('triggers on card_overdue and subtasks_all_completed (checklists and child subtasks)', () => {
    const store = starterBoardStore('Science Board', NOW.toISOString())
    const pid = store.projects[0].id
    const overdueCard = updateTaskDetails(
      createTask(pid, 'Overdue grant report', 'doing', NOW.toISOString()),
      { dueAt: '2026-11-28' },
      NOW.toISOString(),
    )
    const checklistCard = updateTaskDetails(
      createTask(pid, 'Prep release', 'doing', NOW.toISOString()),
      {
        checklists: [
          {
            id: 'cl-1',
            title: 'Steps',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
            items: [
              { id: 'i-1', text: 'Build', done: true, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() },
              { id: 'i-2', text: 'Test', done: true, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() },
            ],
          },
        ],
      },
      NOW.toISOString(),
    )
    const parentCard = createTask(pid, 'Parent feature', 'doing', NOW.toISOString())
    const childSubtask = updateTaskDetails(
      createTask(pid, 'Child subtask', 'done', NOW.toISOString()),
      { parentId: parentCard.id },
      NOW.toISOString(),
    )
    store.tasks = [overdueCard, checklistCard, parentCard, childSubtask]

    const overdueRule = createBoardRule(
      {
        trigger: { type: 'card_overdue' },
        actions: [{ type: 'flag_attention' }, { type: 'set_priority', priority: 'high' }],
      },
      DEFAULT_TASK_COLUMNS,
      NOW.toISOString(),
    )
    const overdueRes = applyBoardRule(store, overdueRule, NOW)
    expect(overdueRes.dryRun.affectedCount).toBe(1)
    expect(overdueRes.nextStore.tasks.find(t => t.id === overdueCard.id)?.labels).toContain('needs-attention')

    const subtasksRule = createBoardRule(
      {
        trigger: { type: 'subtasks_all_completed' },
        actions: [{ type: 'mark_done' }],
      },
      DEFAULT_TASK_COLUMNS,
      NOW.toISOString(),
    )
    const subtasksRes = applyBoardRule(overdueRes.nextStore, subtasksRule, NOW)
    expect(subtasksRes.dryRun.affectedCount).toBe(2)
    expect(subtasksRes.nextStore.tasks.find(t => t.id === checklistCard.id)?.status).toBe('done')
    expect(subtasksRes.nextStore.tasks.find(t => t.id === parentCard.id)?.status).toBe('done')
  })

  it('has zero run caps and fires live event rules cleanly', () => {
    let store = starterBoardStore('Unlimited Board', NOW.toISOString())
    const pid = store.projects[0].id
    const rule = createBoardRule(
      {
        trigger: { type: 'card_created' },
        actions: [{ type: 'assign_to', assignee: 'Alex' }, { type: 'set_due_offset_days', days: 2 }],
      },
      DEFAULT_TASK_COLUMNS,
      NOW.toISOString(),
    )
    store.rules = [rule]

    // Run 60 times locally — no arbitrary cap!
    for (let i = 0; i < 60; i += 1) {
      const card = createTask(pid, `Card ${i}`, 'inbox', NOW.toISOString())
      store = { ...store, tasks: [card, ...store.tasks] }
      const evaluated = applyEnabledRulesForEvent(
        store,
        { type: 'card_created', taskId: card.id },
        NOW,
      )
      store = evaluated.nextStore
    }
    expect(store.rules![0].runCount).toBe(60)
    expect(store.tasks[0].ownerName).toBe('Alex')
    expect(store.tasks[0].dueAt).toBe('2026-12-04')
  })

  it('persists board rules inside .tasks packages and merges them cleanly', () => {
    const base = starterBoardStore('Package Board', NOW.toISOString())
    const rule = createBoardRule(
      {
        trigger: { type: 'card_moved_to_column', columnId: 'review' },
        actions: [{ type: 'add_tag', tag: 'qa' }],
      },
      DEFAULT_TASK_COLUMNS,
      NOW.toISOString(),
    )
    const withRule = { ...base, rules: [rule] }
    const serialized = taskPackageContent(withRule, withRule.projects[0])
    const parsed = parseTaskPackageStore(serialized)
    expect(parsed.rules).toHaveLength(1)
    expect(parsed.rules![0].id).toBe(rule.id)

    const merged = mergeBoard(base, withRule, base)
    expect(merged.rules).toHaveLength(1)
  })

  it('preserves later unrelated user edits on undo, enforces WIP limits, and spawns repeating cards on mark_done', () => {
    const store = starterBoardStore('Safety Board', NOW.toISOString())
    const pid = store.projects[0].id
    store.columns = DEFAULT_TASK_COLUMNS.map(c => (c.id === 'doing' ? { ...c, wipLimit: 1 } : c))
    const fullDoing = createTask(pid, 'Existing Doing card', 'doing', NOW.toISOString())
    const inboxCard = updateTaskDetails(
      createTask(pid, 'Weekly standup', 'inbox', NOW.toISOString()),
      { repeat: 'weekly', dueAt: '2026-12-02' },
      NOW.toISOString(),
    )
    store.tasks = [fullDoing, inboxCard]

    // 1. Move rule respects WIP limit on Doing (already 1/1)
    const moveRule = createBoardRule(
      {
        trigger: { type: 'card_moved_to_column', columnId: 'inbox' },
        actions: [{ type: 'move_to_column', columnId: 'doing' }],
      },
      store.columns,
      NOW.toISOString(),
    )
    const blockedMove = applyBoardRule(store, moveRule, NOW)
    expect(blockedMove.dryRun.affectedCount).toBe(0)
    expect(blockedMove.nextStore.tasks.filter(t => t.status === 'doing')).toHaveLength(1)

    // 2. Selective undo preserves later title rename and notes edit
    const tagRule = createBoardRule(
      {
        trigger: { type: 'card_moved_to_column', columnId: 'inbox' },
        actions: [{ type: 'add_tag', tag: 'qa' }, { type: 'set_priority', priority: 'high' }],
      },
      store.columns,
      NOW.toISOString(),
    )
    const appliedTag = applyBoardRule(store, tagRule, NOW)
    const editedAfterRule = {
      ...appliedTag.nextStore,
      tasks: appliedTag.nextStore.tasks.map(t =>
        t.id === inboxCard.id
          ? updateTaskDetails(t, { title: 'Renamed Weekly Standup', notes: 'Important note', labels: [...t.labels, 'manual'] }, NOW.toISOString())
          : t,
      ),
    }
    const undoneTag = undoBoardRuleRun(editedAfterRule, appliedTag.snapshot!)
    const restored = undoneTag.tasks.find(t => t.id === inboxCard.id)!
    expect(restored.title).toBe('Renamed Weekly Standup')
    expect(restored.notes).toBe('Important note')
    expect(restored.priority).toBe('normal')
    expect(restored.labels).toEqual(['manual'])

    // 3. mark_done on repeating card spawns next occurrence, and undo removes spawned card
    const doneRule = createBoardRule(
      {
        trigger: { type: 'card_moved_to_column', columnId: 'inbox' },
        actions: [{ type: 'mark_done' }],
      },
      store.columns,
      NOW.toISOString(),
    )
    const appliedDone = applyBoardRule(store, doneRule, NOW)
    expect(appliedDone.nextStore.tasks).toHaveLength(3)
    const spawned = appliedDone.nextStore.tasks.find(t => t.id !== fullDoing.id && t.id !== inboxCard.id)!
    expect(spawned.dueAt).toBe('2026-12-09')

    const undoneDone = undoBoardRuleRun(appliedDone.nextStore, appliedDone.snapshot!)
    expect(undoneDone.tasks).toHaveLength(2)
    expect(undoneDone.tasks.find(t => t.id === inboxCard.id)?.status).toBe('inbox')
  })
})
