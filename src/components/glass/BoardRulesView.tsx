import { useMemo, useState } from 'react'
import {
  Eye,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react'
import { styled } from 'styled-components'
import type { TasksSessionState } from '../../hooks/useTasksSession'
import type {
  BoardRule,
  RuleAction,
  RuleActionType,
  RuleTrigger,
  RuleTriggerType,
  TaskPriority,
} from '../../types'
import {
  RULE_ACTION_LABELS,
  RULE_TRIGGER_LABELS,
  STARTER_RULE_EXAMPLES,
  dryRunBoardRule,
  formatRuleAsPlainEnglish,
  parsePlainEnglishRule,
  type RuleDryRunResult,
} from '../../lib/boardRules'
import {
  ActionRow,
  BoxedInput,
  BoxedSelect,
  Kicker,
  Lede,
  Meta,
  PanelHead,
  PanelSection,
  Pill,
  PlaceHeader,
  PlacePage,
  PlaceTitle,
  SectionRow,
  SegmentGroup,
  SegmentTab,
  Tag,
  narrowMedia,
  phoneMedia,
} from './glassStyles'

/** A builder line ("When …", "Then …"): its word in a fixed gutter, then the pickers, wrapping as whole controls. */
const StructuredRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  .word {
    flex: 0 0 40px;
    font: 600 12.5px var(--platform-typography-font-family);
    color: var(--n-ink);
  }
  select, input { ${BoxedSelect} font-weight: 400; min-width: 0; }
  input[type='number'] { width: 72px; }
  ${narrowMedia} {
    select, input:not([type='number']) { flex: 1 1 140px; }
    > button { flex: 1 0 100%; }
  }
`

const ExamplesStrip = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
`

/** An example sentence to try: a quiet sheet with a hairline, wrapping its words rather than running off the edge. */
const ExampleChip = styled.button`
  box-sizing: border-box;
  max-width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  color: var(--n-soft);
  font: 500 12px/1.4 var(--platform-typography-font-family);
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
  &:hover { border-color: var(--n-strong); color: var(--n-ink); background: var(--n-hover); }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: 1px; }
`

const ParseLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
`

const ParseError = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 10px;
  border: 1px solid var(--p-failed-text);
  border-left-width: 3px;
  border-radius: 3px;
  background: var(--n-sheet);
  .error { font: 600 12.5px var(--platform-typography-font-family); color: var(--tasks-bad-ink); }
`

const DiffItem = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--n-fence);
  border-radius: 3px;
  background: var(--n-sheet);
  .card-title {
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: 13px;
    font-weight: 600;
    color: var(--n-ink);
  }
  .changes {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
`

const RuleList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`

/** A saved rule: a sheet with a slim green edge at the left while it is active, grey when paused. */
const RuleCard = styled.article<{ $disabled?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  box-sizing: border-box;
  padding: 12px 14px;
  border: 1px solid var(--n-line);
  border-left: 3px solid ${({ $disabled }) => ($disabled ? 'var(--n-line)' : 'var(--p-done-text)')};
  border-radius: 3px;
  background: var(--n-sheet);
  ${phoneMedia} { padding: 10px; }
  .rule-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .rule-english {
    margin: 0;
    flex: 1 1 240px;
    min-width: 0;
    font: 600 14px/1.4 var(--platform-typography-font-family);
    color: ${({ $disabled }) => ($disabled ? 'var(--n-soft)' : 'var(--n-ink)')};
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }
  .runs { font-variant-numeric: tabular-nums; }
  .rule-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    min-width: 0;
  }
  .rule-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    padding-top: 8px;
    border-top: 1px solid var(--n-fence);
  }
  .rule-actions [data-spacer] { flex: 1 1 0; }
  ${narrowMedia} {
    .rule-actions [data-spacer] { display: none; }
    .rule-actions > button { flex: 1 1 auto; }
  }
`

const UndoList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`

const UndoRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
  font-size: 12.5px;
  > span { min-width: 0; overflow-wrap: anywhere; }
`

const EmptyRules = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 14px;
  border: 1px dashed var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
`

const BuilderActions = styled(ActionRow)`
  padding-top: 4px;
  ${narrowMedia} { > button { flex: 1 1 auto; } }
`

const PanelHeadWrap = styled(PanelHead)`
  ${narrowMedia} {
    > [role='tablist'] { flex: 1 0 100%; }
    > [role='tablist'] > button { flex: 1 1 0; justify-content: center; }
  }
`

function describeTrigger(trigger: RuleTrigger, session: TasksSessionState): string {
  switch (trigger.type) {
    case 'card_moved_to_column': {
      const label = session.columns.find(c => c.id === trigger.columnId)?.label ?? trigger.columnId ?? 'column'
      return `When moved → ${label}`
    }
    case 'card_created':
      return 'When card created'
    case 'card_overdue':
      return 'When card overdue'
    case 'tag_added':
      return trigger.tag ? `When #${trigger.tag} added` : 'When tag added'
    case 'priority_set':
      return `When priority = ${trigger.priority ?? 'high'}`
    case 'subtasks_all_completed':
      return 'When all subtasks done'
  }
}

function describeAction(action: RuleAction, session: TasksSessionState): string {
  switch (action.type) {
    case 'set_priority':
      return `Priority → ${action.priority ?? 'high'}`
    case 'add_tag':
      return `+ #${action.tag ?? 'tag'}`
    case 'move_to_column': {
      const label = session.columns.find(c => c.id === action.columnId)?.label ?? action.columnId ?? 'column'
      return `Move → ${label}`
    }
    case 'set_due_offset_days':
      return `Due +${action.days ?? 2}d`
    case 'assign_to':
      return `Assign @${action.assignee ?? 'owner'}`
    case 'mark_done':
      return 'Mark done'
    case 'flag_attention':
      return 'Flag attention'
  }
}

export function BoardRulesView({
  session,
  onToast,
}: {
  session: TasksSessionState
  onToast: (message: string) => void
}): React.ReactElement {
  const [builderMode, setBuilderMode] = useState<'english' | 'structured'>('english')
  const [sentence, setSentence] = useState(
    'When a card moves to Review, add tag #qa and set priority high',
  )

  // Structured builder state
  const [triggerType, setTriggerType] = useState<RuleTriggerType>('card_moved_to_column')
  const [triggerColumnId, setTriggerColumnId] = useState<string>(
    session.columns.find(c => c.id === 'review')?.id ?? session.columns[0]?.id ?? 'review',
  )
  const [triggerTag, setTriggerTag] = useState('urgent')
  const [triggerPriority, setTriggerPriority] = useState<TaskPriority>('high')
  const [actionType, setActionType] = useState<RuleActionType>('add_tag')
  const [actionTag, setActionTag] = useState('qa')
  const [actionPriority, setActionPriority] = useState<TaskPriority>('high')
  const [actionColumnId, setActionColumnId] = useState<string>(
    session.columns.find(c => c.id === 'doing')?.id ?? session.columns[0]?.id ?? 'doing',
  )
  const [actionDays, setActionDays] = useState('2')
  const [actionAssignee, setActionAssignee] = useState('Alex')
  const [structuredActions, setStructuredActions] = useState<RuleAction[]>([
    { type: 'add_tag', tag: 'qa' },
    { type: 'set_priority', priority: 'high' },
  ])

  const [preview, setPreview] = useState<{
    source: 'draft' | 'saved'
    ruleId?: string
    result: RuleDryRunResult
  } | null>(null)

  const parsedSentence = useMemo(
    () => parsePlainEnglishRule(sentence, session.columns),
    [sentence, session.columns],
  )

  const structuredTrigger: RuleTrigger = useMemo(() => {
    if (triggerType === 'card_moved_to_column') return { type: triggerType, columnId: triggerColumnId }
    if (triggerType === 'tag_added') return { type: triggerType, tag: triggerTag.trim().replace(/^#/, '') || undefined }
    if (triggerType === 'priority_set') return { type: triggerType, priority: triggerPriority }
    return { type: triggerType }
  }, [triggerType, triggerColumnId, triggerTag, triggerPriority])

  const activeDraft = useMemo(() => {
    if (builderMode === 'english') {
      return parsedSentence.ok
        ? {
            name: parsedSentence.name,
            plainEnglish: parsedSentence.plainEnglish,
            trigger: parsedSentence.trigger,
            actions: parsedSentence.actions,
          }
        : null
    }
    if (!structuredActions.length) return null
    const plainEnglish = formatRuleAsPlainEnglish(
      structuredTrigger,
      structuredActions,
      session.columns,
    )
    return {
      name: plainEnglish,
      plainEnglish,
      trigger: structuredTrigger,
      actions: structuredActions,
    }
  }, [builderMode, parsedSentence, structuredTrigger, structuredActions, session.columns])

  const addStructuredAction = () => {
    const nextAction: RuleAction = (() => {
      switch (actionType) {
        case 'set_priority':
          return { type: 'set_priority', priority: actionPriority }
        case 'add_tag':
          return { type: 'add_tag', tag: actionTag.trim().replace(/^#/, '') || 'triage' }
        case 'move_to_column':
          return { type: 'move_to_column', columnId: actionColumnId }
        case 'set_due_offset_days':
          return { type: 'set_due_offset_days', days: Math.max(0, Number(actionDays) || 2) }
        case 'assign_to':
          return { type: 'assign_to', assignee: actionAssignee.trim() || 'Alex' }
        case 'mark_done':
          return { type: 'mark_done' }
        case 'flag_attention':
          return { type: 'flag_attention', flagNote: 'Flagged for attention' }
      }
    })()
    setStructuredActions(prev => [...prev, nextAction])
  }

  const runDraftDryRun = () => {
    if (!activeDraft) return
    const result = dryRunBoardRule(session.store, {
      id: 'draft_preview',
      name: activeDraft.name,
      trigger: activeDraft.trigger,
      actions: activeDraft.actions,
    })
    setPreview({ source: 'draft', result })
  }

  const saveDraftRule = async (applyImmediately = false) => {
    if (!activeDraft) return
    const created = await session.addRule({
      name: activeDraft.name,
      plainEnglish: activeDraft.plainEnglish,
      trigger: activeDraft.trigger,
      actions: activeDraft.actions,
      enabled: true,
    })
    if (applyImmediately) {
      const { dryRun } = await session.applyRule(created.id)
      onToast(
        dryRun.affectedCount
          ? `Saved & applied rule · ${dryRun.affectedCount} card${dryRun.affectedCount === 1 ? '' : 's'} updated`
          : 'Rule saved (no cards needed changes right now)',
      )
    } else {
      onToast(`Rule saved: ${created.name}`)
    }
    setPreview(null)
  }

  const previewSavedRule = (rule: BoardRule) => {
    const result = dryRunBoardRule(session.store, rule)
    setPreview({ source: 'saved', ruleId: rule.id, result })
  }

  const runSavedRule = async (rule: BoardRule) => {
    const { dryRun } = await session.applyRule(rule.id)
    setPreview(null)
    onToast(
      dryRun.affectedCount
        ? `Ran “${rule.name}” · ${dryRun.affectedCount} card${dryRun.affectedCount === 1 ? '' : 's'} updated (Undo available)`
        : `Ran “${rule.name}” · no matching cards needed changes`,
    )
  }

  const handleUndo = async (snapshotId?: string) => {
    const undone = await session.undoRuleRun(snapshotId)
    if (undone) {
      onToast(
        `Restored ${undone.affectedTaskIds.length} card${undone.affectedTaskIds.length === 1 ? '' : 's'} from “${undone.ruleName}”`,
      )
    }
  }

  const installStarterRules = async () => {
    for (const sample of STARTER_RULE_EXAMPLES.slice(0, 2)) {
      const parsed = parsePlainEnglishRule(sample, session.columns)
      if (parsed.ok) {
        await session.addRule({
          name: parsed.name,
          plainEnglish: parsed.plainEnglish,
          trigger: parsed.trigger,
          actions: parsed.actions,
          enabled: true,
        })
      }
    }
    onToast('Added 2 starter local rules')
  }

  const enabledCount = session.rules.filter(r => r.enabled).length

  return (
    <PlacePage aria-label="Plain-English Local Board Rules">
      <PlaceHeader>
        <div className="titles">
          <Kicker>Zero-Cap Local Butler · {session.activeProject.name}</Kicker>
          <PlaceTitle>Board Rules</PlaceTitle>
        </div>
        <div className="actions">
          <Tag $tone="ok">Unlimited local runs</Tag>
          <Meta style={{ fontVariantNumeric: 'tabular-nums' }}>
            {enabledCount} active · {session.rules.length} total
          </Meta>
          {session.ruleUndoStack.length > 0 ? (
            <Pill type="button" onClick={() => void handleUndo(session.ruleUndoStack[0].id)}>
              <Undo2 size={13} aria-hidden="true" />
              Undo last run
            </Pill>
          ) : null}
        </div>
      </PlaceHeader>

      <Lede>
        Describe automations in plain English or structured pickers. Every rule executes deterministically on your computer with live Dry-Run diff previews and full reversible Undo.
      </Lede>

      <PanelSection aria-label="Create board rule">
        <PanelHeadWrap>
          <SegmentGroup role="tablist" aria-label="Rule builder mode">
            <SegmentTab
              type="button"
              role="tab"
              aria-selected={builderMode === 'english'}
              $active={builderMode === 'english'}
              onClick={() => setBuilderMode('english')}
            >
              Plain English
            </SegmentTab>
            <SegmentTab
              type="button"
              role="tab"
              aria-selected={builderMode === 'structured'}
              $active={builderMode === 'structured'}
              onClick={() => setBuilderMode('structured')}
            >
              Structured Pickers
            </SegmentTab>
          </SegmentGroup>
          <Meta style={{ minWidth: 0, flex: '1 1 220px' }}>
            {builderMode === 'english'
              ? 'Type one sentence — PureTasks compiles it into a deterministic local rule.'
              : 'Pick a trigger and chain one or more actions.'}
          </Meta>
        </PanelHeadWrap>

        {builderMode === 'english' ? (
          <>
            <BoxedInput
              aria-label="Plain-English board rule"
              value={sentence}
              placeholder="When a card moves to Review, add tag #qa and set priority high"
              onChange={event => setSentence(event.target.value)}
            />
            {parsedSentence.ok ? (
              <ParseLine data-rule-parse-preview="">
                <Tag $tone="ok">Parsed</Tag>
                <Tag $tone="link">{describeTrigger(parsedSentence.trigger, session)}</Tag>
                {parsedSentence.actions.map((action, idx) => (
                  <Tag key={`${action.type}-${idx}`} $tone="ai">
                    {describeAction(action, session)}
                  </Tag>
                ))}
              </ParseLine>
            ) : (
              <ParseError role="alert">
                <span className="error">{parsedSentence.error}</span>
                {parsedSentence.hints[0] ? <Meta>{parsedSentence.hints[0]}</Meta> : null}
              </ParseError>
            )}
            <ExamplesStrip aria-label="Rule examples">
              {STARTER_RULE_EXAMPLES.map(example => (
                <ExampleChip
                  key={example}
                  type="button"
                  onClick={() => setSentence(example)}
                >
                  {example}
                </ExampleChip>
              ))}
            </ExamplesStrip>
          </>
        ) : (
          <>
            <StructuredRow>
              <span className="word">When</span>
              <select
                aria-label="Rule trigger"
                value={triggerType}
                onChange={event => setTriggerType(event.target.value as RuleTriggerType)}
              >
                {(Object.keys(RULE_TRIGGER_LABELS) as RuleTriggerType[]).map(key => (
                  <option key={key} value={key}>
                    {RULE_TRIGGER_LABELS[key]}
                  </option>
                ))}
              </select>
              {triggerType === 'card_moved_to_column' ? (
                <select
                  aria-label="Trigger column"
                  value={triggerColumnId}
                  onChange={event => setTriggerColumnId(event.target.value)}
                >
                  {session.columns.map(col => (
                    <option key={col.id} value={col.id}>
                      {col.label}
                    </option>
                  ))}
                </select>
              ) : null}
              {triggerType === 'tag_added' ? (
                <input
                  aria-label="Trigger tag"
                  value={triggerTag}
                  placeholder="tag name"
                  onChange={event => setTriggerTag(event.target.value)}
                />
              ) : null}
              {triggerType === 'priority_set' ? (
                <select
                  aria-label="Trigger priority"
                  value={triggerPriority}
                  onChange={event => setTriggerPriority(event.target.value as TaskPriority)}
                >
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                  <option value="low">Low</option>
                </select>
              ) : null}
            </StructuredRow>

            <StructuredRow>
              <span className="word">Then</span>
              <select
                aria-label="Rule action"
                value={actionType}
                onChange={event => setActionType(event.target.value as RuleActionType)}
              >
                {(Object.keys(RULE_ACTION_LABELS) as RuleActionType[]).map(key => (
                  <option key={key} value={key}>
                    {RULE_ACTION_LABELS[key]}
                  </option>
                ))}
              </select>
              {actionType === 'add_tag' ? (
                <input
                  aria-label="Action tag"
                  value={actionTag}
                  placeholder="qa"
                  onChange={event => setActionTag(event.target.value)}
                />
              ) : null}
              {actionType === 'set_priority' ? (
                <select
                  aria-label="Action priority"
                  value={actionPriority}
                  onChange={event => setActionPriority(event.target.value as TaskPriority)}
                >
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                  <option value="low">Low</option>
                </select>
              ) : null}
              {actionType === 'move_to_column' ? (
                <select
                  aria-label="Action target column"
                  value={actionColumnId}
                  onChange={event => setActionColumnId(event.target.value)}
                >
                  {session.columns.map(col => (
                    <option key={col.id} value={col.id}>
                      {col.label}
                    </option>
                  ))}
                </select>
              ) : null}
              {actionType === 'set_due_offset_days' ? (
                <input
                  aria-label="Due offset days"
                  type="number"
                  min={0}
                  max={365}
                  value={actionDays}
                  onChange={event => setActionDays(event.target.value)}
                />
              ) : null}
              {actionType === 'assign_to' ? (
                <input
                  aria-label="Action assignee"
                  value={actionAssignee}
                  placeholder="Alex"
                  onChange={event => setActionAssignee(event.target.value)}
                />
              ) : null}
              <Pill type="button" onClick={addStructuredAction}>
                <Plus size={12} aria-hidden="true" />
                Add action
              </Pill>
            </StructuredRow>

            <ParseLine aria-label="Chained actions">
              {structuredActions.map((act, index) => (
                <Pill
                  key={`${act.type}-${index}`}
                  type="button"
                  $quiet
                  title="Remove action"
                  aria-label={`Remove action: ${describeAction(act, session)}`}
                  onClick={() =>
                    setStructuredActions(prev => prev.filter((_, idx) => idx !== index))
                  }
                >
                  {describeAction(act, session)}
                  <X size={12} aria-hidden="true" />
                </Pill>
              ))}
              {!structuredActions.length ? (
                <Meta role="alert" style={{ color: 'var(--tasks-bad-ink)' }}>Add at least one action above.</Meta>
              ) : null}
            </ParseLine>
            {activeDraft ? (
              <Meta>
                Plain English: <strong>{activeDraft.plainEnglish}</strong>
              </Meta>
            ) : null}
          </>
        )}

        <BuilderActions>
          <Pill type="button" disabled={!activeDraft} onClick={runDraftDryRun}>
            <Eye size={13} aria-hidden="true" />
            Dry-Run Preview
          </Pill>
          <Pill type="button" $accent disabled={!activeDraft} onClick={() => void saveDraftRule(false)}>
            <Sparkles size={13} aria-hidden="true" />
            Save Rule
          </Pill>
          <Pill type="button" disabled={!activeDraft} onClick={() => void saveDraftRule(true)}>
            <Zap size={13} aria-hidden="true" />
            Save &amp; Apply Now
          </Pill>
        </BuilderActions>
      </PanelSection>

      {preview ? (
        <PanelSection $emphasis aria-label="Rule dry-run preview">
          <PanelHead>
            <Tag $tone="ai">Dry-Run Preview</Tag>
            <strong style={{ fontSize: 13, minWidth: 0, overflowWrap: 'anywhere' }}>{preview.result.ruleName}</strong>
            <Meta style={{ fontVariantNumeric: 'tabular-nums' }}>
              {preview.result.matchedCount} card{preview.result.matchedCount === 1 ? '' : 's'} matched ·{' '}
              {preview.result.affectedCount} will change
            </Meta>
            <span style={{ flex: '1 1 0' }} />
            {preview.source === 'saved' && preview.ruleId ? (
              <Pill
                type="button"
                $accent
                disabled={preview.result.affectedCount === 0}
                onClick={() => {
                  const found = session.rules.find(r => r.id === preview.ruleId)
                  if (found) void runSavedRule(found)
                }}
              >
                <Play size={12} aria-hidden="true" />
                Apply to {preview.result.affectedCount} card{preview.result.affectedCount === 1 ? '' : 's'}
              </Pill>
            ) : (
              <Pill
                type="button"
                $accent
                disabled={!activeDraft}
                onClick={() => void saveDraftRule(true)}
              >
                <Zap size={12} aria-hidden="true" />
                Save &amp; Apply
              </Pill>
            )}
            <Pill type="button" $quiet onClick={() => setPreview(null)}>
              Close
            </Pill>
          </PanelHead>

          {preview.result.diffs.length === 0 ? (
            <Meta>
              No board cards would be modified by this rule right now (either no cards match the trigger, or matching cards already have the target values).
            </Meta>
          ) : (
            preview.result.diffs.map(diff => (
              <DiffItem key={diff.taskId}>
                <span className="card-title">{diff.taskTitle}</span>
                <div className="changes">
                  {diff.changes.map((line, idx) => (
                    <Tag key={idx} $tone="soon">
                      {line}
                    </Tag>
                  ))}
                </div>
              </DiffItem>
            ))
          )}
        </PanelSection>
      ) : null}

      <SectionRow>
        <h3>Saved Board Rules</h3>
        <span>{session.rules.length}</span>
      </SectionRow>

      {session.rules.length === 0 ? (
        <EmptyRules>
          <Meta style={{ flex: '1 1 220px' }}>No rules on this board yet. Create one above or install starter rules.</Meta>
          <Pill type="button" onClick={() => void installStarterRules()}>
            Add 2 starter rules
          </Pill>
        </EmptyRules>
      ) : (
        <RuleList>
          {session.rules.map(rule => (
            <RuleCard key={rule.id} $disabled={!rule.enabled} data-rule-id={rule.id}>
              <div className="rule-head">
                <p className="rule-english">{rule.plainEnglish || rule.name}</p>
                <Tag $tone={rule.enabled ? 'ok' : undefined}>
                  {rule.enabled ? 'Active' : 'Paused'}
                </Tag>
                <Meta className="runs">
                  {rule.runCount} run{rule.runCount === 1 ? '' : 's'} · no cap
                </Meta>
              </div>
              <div className="rule-chips">
                <Tag $tone="link">{describeTrigger(rule.trigger, session)}</Tag>
                {rule.actions.map((action, idx) => (
                  <Tag key={`${action.type}-${idx}`} $tone="ai">
                    {describeAction(action, session)}
                  </Tag>
                ))}
              </div>
              <div className="rule-actions">
                <Pill type="button" onClick={() => previewSavedRule(rule)}>
                  <Eye size={12} aria-hidden="true" />
                  Dry-Run
                </Pill>
                <Pill type="button" $accent onClick={() => void runSavedRule(rule)}>
                  <Play size={12} aria-hidden="true" />
                  Run Rule
                </Pill>
                <Pill type="button" $quiet onClick={() => void session.toggleRule(rule.id)}>
                  {rule.enabled ? 'Pause' : 'Enable'}
                </Pill>
                <span data-spacer="" />
                <Pill
                  type="button"
                  $quiet
                  aria-label={`Delete rule ${rule.name}`}
                  onClick={() => void session.deleteRule(rule.id)}
                >
                  <Trash2 size={12} aria-hidden="true" />
                  Delete
                </Pill>
              </div>
            </RuleCard>
          ))}
        </RuleList>
      )}

      {session.ruleUndoStack.length > 0 ? (
        <>
          <SectionRow>
            <h3>Reversible Undo Log</h3>
            <span>{session.ruleUndoStack.length}</span>
          </SectionRow>
          <UndoList>
            {session.ruleUndoStack.slice(0, 8).map(snap => (
              <UndoRow key={snap.id}>
                <span>
                  <strong>{snap.ruleName}</strong> · {snap.affectedTaskIds.length} card
                  {snap.affectedTaskIds.length === 1 ? '' : 's'} modified ·{' '}
                  {new Date(snap.appliedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <Pill type="button" onClick={() => void handleUndo(snap.id)}>
                  <Undo2 size={12} aria-hidden="true" />
                  Undo run
                </Pill>
              </UndoRow>
            ))}
          </UndoList>
        </>
      ) : null}
    </PlacePage>
  )
}
