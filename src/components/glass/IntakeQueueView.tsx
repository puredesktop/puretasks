import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Inbox,
  LayoutGrid,
  Mail,
  Mic,
  Radio,
  RefreshCw,
  Sparkles,
  Undo2,
  Upload,
  Video,
  X,
} from 'lucide-react'
import { styled } from 'styled-components'
import type { TasksSessionState } from '../../hooks/useTasksSession'
import type { IntakeQueueApi } from '../../hooks/useIntakeQueue'
import {
  INTAKE_ORIGIN_BADGE_LABELS,
  INTAKE_SOURCE_LABELS,
  findPotentialDuplicate,
  type CrossAppProposalInput,
  type IntakeProposal,
  type IntakeSource,
} from '../../lib/intakeQueue'
import { getSharedProposalBus } from '../../lib/proposalBus'
import { formatEstimateMinutes, formatIsoDate } from '../../lib/nlpTaskParser'
import { SAMPLE_RAMBLE_TRANSCRIPT, splitRambleTranscript } from '../../lib/rambleCapture'
import {
  ActionRow,
  BoxedInput,
  BoxedSelect,
  CountBadge,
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
  Tag,
  TextArea,
  narrowMedia,
  phoneMedia,
} from './glassStyles'

/** The filters as square tabs. Wrapping on a desktop; on a phone one strip that scrolls sideways inside itself, every tab whole. */
const phoneStrip = `
  flex-wrap: nowrap;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
  > [data-spacer] { display: none; }
  > button { flex: 0 0 auto; }
`

const FilterStrip = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  ${phoneMedia} { ${phoneStrip} }
  [data-phone] & { ${phoneStrip} }
`

const FilterTab = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  height: 28px;
  padding: 0 10px;
  border: 1px solid ${({ $active }) => ($active ? 'var(--p-text)' : 'var(--n-line)')};
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-sheet)')};
  box-shadow: ${({ $active }) => ($active ? 'var(--p-chosen-edge)' : 'none')};
  color: ${({ $active }) => ($active ? 'var(--n-ink)' : 'var(--n-soft)')};
  /* One weight on and off: the open tab is ground and edge, never bolder type. */
  font: 600 12.5px var(--platform-typography-font-family);
  white-space: nowrap;
  cursor: pointer;
  &:hover { color: var(--n-ink); background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-hover)')}; }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }
  svg { flex: none; color: var(--tab-mark, currentColor); }
  /* A source tab's icon carries its origin colour, matching the badge on each card. */
  &[data-source-tab='puremail'] { --tab-mark: var(--p-working-text); }
  &[data-source-tab='puremeet'] { --tab-mark: var(--p-made-by-ai-text); }
  &[data-source-tab='purewhiteboard'] { --tab-mark: var(--p-people-text); }
  &[data-source-tab='ramble'] { --tab-mark: var(--p-needs-you-text); }
`

/** The Proposal Bus panel's head: its title on one line, then sync and the three source arrivals as one wrapping group. */
const BusPanelHead = styled(PanelHead)`
  justify-content: space-between;
  row-gap: 8px;
  .panel-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: 1 1 280px;
    min-width: 0;
    overflow-wrap: anywhere;
    > svg { flex: none; color: var(--p-done-text); }
  }
  .panel-sub { color: var(--n-soft); font-weight: 400; }
  .bus-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
  }
  ${narrowMedia} {
    .panel-title { flex-basis: 100%; }
    .bus-actions { flex: 1 1 100%; > button { flex: 1 1 auto; } }
  }
`

type OriginTone = 'working' | 'made-by-ai' | 'people' | 'done' | 'needs-you' | 'idle'

/**
 * Where a proposal came from: a flat chip on its source's tint with a square accent bar at the left, its own icon in place of
 * the generic tag stub. Mail blue, Meet violet, Whiteboard teal; every theme supplies the --p-<tone>-* ramp.
 */
const OriginBadge = styled.span<{ $tone: OriginTone }>`
  display: inline-flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 5px;
  box-sizing: border-box;
  height: 20px;
  max-width: 100%;
  min-width: 0;
  padding: 0 7px 0 6px;
  border: 1px solid var(--p-${({ $tone }) => $tone}-line);
  border-left: 3px solid var(--p-${({ $tone }) => $tone}-text);
  border-radius: 0;
  background: var(--p-${({ $tone }) => $tone}-tint);
  color: var(--p-${({ $tone }) => $tone}-on-tint);
  font: 600 11px/1 var(--platform-typography-font-family);
  white-space: nowrap;
  cursor: default;
  > svg { flex: none; color: var(--p-${({ $tone }) => $tone}-text); }
  > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
`

/** Live Bus provenance: the transport, not the source, so it reads as an outlined sheet chip with a green edge, not a tint. */
const LiveBusBadge = styled(OriginBadge)`
  background: var(--n-sheet);
  border-color: var(--p-done-line);
  border-left-color: var(--p-done-text);
  color: var(--p-done-text);
  letter-spacing: 0.02em;
`

const UndoBanner = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 10px;
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--p-text);
  border-radius: 3px;
  background: var(--p-chosen);
  color: var(--n-ink);
  font-size: 12.5px;
  > span { min-width: 0; overflow-wrap: anywhere; }
`

const ProposalList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`

/** A proposal: a sheet on a hairline. One still waiting carries a slim violet edge at the left (AI proposed it, you decide). */
const ProposalCard = styled.article<{ $resolved?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  box-sizing: border-box;
  padding: 12px 14px;
  border: 1px solid var(--n-line);
  border-left: 3px solid ${({ $resolved }) => ($resolved ? 'var(--n-line)' : 'var(--p-made-by-ai-text)')};
  border-radius: 3px;
  background: var(--n-sheet);
  opacity: ${({ $resolved }) => ($resolved ? 0.82 : 1)};
  ${phoneMedia} { padding: 10px; }
`

const ProposalTop = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  .title-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1 1 260px;
  }
  h4 {
    margin: 0;
    font: 600 14.5px/1.35 var(--platform-typography-font-family);
    color: var(--n-ink);
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }
  .citation {
    font-size: 12px;
    color: var(--n-soft);
    overflow-wrap: anywhere;
  }
  .confidence { font-variant-numeric: tabular-nums; }
`

const ChipRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
`

const ActionBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding-top: 8px;
  border-top: 1px solid var(--n-fence);
  label.column-pick {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 12px;
    color: var(--n-soft);
  }
  select { ${BoxedSelect} }
  [data-spacer] { flex: 1 1 0; }
  /* A phone-width window: the column picker gets its own line; Approve, Schedule and Dismiss share the next, edge to edge. */
  ${narrowMedia} {
    label.column-pick { flex: 1 0 100%; select { flex: 1 1 auto; min-width: 0; } }
    [data-spacer] { display: none; }
    > button { flex: 1 1 0; }
  }
`

const SchedulePanel = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
  input { ${BoxedSelect} font-weight: 400; }
  ${narrowMedia} {
    > button { flex: 1 1 auto; }
    input { flex: 1 1 140px; min-width: 0; }
  }
`

/** A possible duplicate needs you: amber edge and mark on the panel ground, its two ways out right there. */
const DuplicateNotice = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 6px 10px;
  border: 1px solid var(--b-amber);
  border-left-width: 3px;
  border-radius: 3px;
  background: var(--n-panel);
  font-size: 12px;
  color: var(--n-ink);
  > svg { flex: none; color: var(--p-needs-you-text, var(--b-amber)); }
  > span { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
`

const EmptyNote = styled.div`
  padding: 18px 14px;
  border: 1px dashed var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
  font-size: 12.5px;
  color: var(--n-soft);
  text-wrap: pretty;
`

const ComposerForm = styled.form`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  > input { flex: 1 1 260px; width: auto; }
  ${narrowMedia} { > input { flex: 1 0 100%; } > button { flex: 1 1 auto; } }
`

function sourceIcon(source: IntakeSource): React.ReactElement {
  if (source === 'puremail') return <Mail size={12} aria-hidden="true" />
  if (source === 'puremeet') return <Video size={12} aria-hidden="true" />
  if (source === 'purewhiteboard') return <LayoutGrid size={12} aria-hidden="true" />
  if (source === 'ramble') return <Mic size={12} aria-hidden="true" />
  return <Sparkles size={12} aria-hidden="true" />
}

function sourceTone(source: IntakeSource): OriginTone {
  if (source === 'puremail') return 'working'
  if (source === 'puremeet') return 'made-by-ai'
  if (source === 'purewhiteboard') return 'people'
  if (source === 'ramble') return 'needs-you'
  return 'idle'
}

function offsetDate(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return formatIsoDate(d)
}

export function IntakeQueueView({
  session,
  boardName,
  intake,
  onInspectTask,
  onToast,
}: {
  session: TasksSessionState
  boardName: string
  intake: IntakeQueueApi
  onInspectTask: (taskId: string) => void
  onToast: (message: string) => void
}): React.ReactElement {
  const [sourceFilter, setSourceFilter] = useState<IntakeSource | 'all'>('all')
  const [tab, setTab] = useState<'pending' | 'resolved'>('pending')
  const [composer, setComposer] = useState<'none' | 'nlp' | 'ramble' | 'import'>('none')
  const [nlpText, setNlpText] = useState('')
  const [rambleText, setRambleText] = useState('')
  const [importJson, setImportJson] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [schedulingId, setSchedulingId] = useState<string | null>(null)
  const [schedDate, setSchedDate] = useState<string>(() => offsetDate(1))
  const [schedTime, setSchedTime] = useState<string>('09:00')
  const [busyId, setBusyId] = useState<string | null>(null)

  const openColumns = useMemo(
    () => session.columns.filter(c => !c.hidden),
    [session.columns],
  )
  const defaultColumnId =
    openColumns.find(c => c.id === 'inbox')?.id ??
    openColumns.find(c => !c.done)?.id ??
    'inbox'

  const baseList = tab === 'pending' ? intake.pending : intake.resolved
  const visibleProposals = useMemo(
    () =>
      sourceFilter === 'all'
        ? baseList
        : baseList.filter(p => p.source === sourceFilter),
    [baseList, sourceFilter],
  )

  const countBySource = useMemo(() => {
    const counts: Record<IntakeSource, number> = {
      puremail: 0,
      puremeet: 0,
      purewhiteboard: 0,
      ramble: 0,
      'quick-capture': 0,
    }
    for (const p of intake.pending) counts[p.source] += 1
    return counts
  }, [intake.pending])

  const ramblePreview = useMemo(() => splitRambleTranscript(rambleText), [rambleText])

  const handleApprove = async (proposal: IntakeProposal) => {
    setBusyId(proposal.id)
    try {
      await intake.approve(proposal.id, proposal.targetColumnId ?? defaultColumnId)
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error))
    } finally {
      setBusyId(null)
    }
  }

  const openSchedule = (proposal: IntakeProposal) => {
    setSchedulingId(current => (current === proposal.id ? null : proposal.id))
    setSchedDate(proposal.dueDate ?? offsetDate(1))
    setSchedTime(proposal.dueTime ?? '09:00')
  }

  const confirmSchedule = async (proposal: IntakeProposal) => {
    if (!schedDate) return
    setBusyId(proposal.id)
    try {
      await intake.schedule(proposal.id, {
        dueDate: schedDate,
        dueTime: schedTime || undefined,
        targetColumnId: proposal.targetColumnId ?? defaultColumnId,
      })
      setSchedulingId(null)
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error))
    } finally {
      setBusyId(null)
    }
  }

  const handleImportSubmit = () => {
    setImportError(null)
    try {
      const parsed = JSON.parse(importJson) as CrossAppProposalInput | CrossAppProposalInput[]
      const list = Array.isArray(parsed) ? parsed : [parsed]
      const added = intake.ingestPayloads(list)
      if (!added.length) {
        setImportError('No new valid proposals found in payload (duplicates or empty titles are skipped).')
        return
      }
      setImportJson('')
      setComposer('none')
      onToast(`Imported ${added.length} proposal${added.length === 1 ? '' : 's'} into Intake`)
    } catch (error) {
      setImportError(`Invalid JSON payload: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const simulateCrossAppArrival = (source: 'puremail' | 'puremeet' | 'purewhiteboard') => {
    const bus = getSharedProposalBus()
    const stamp = Date.now()
    const timeStr = new Date(stamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    if (source === 'puremail') {
      void bus.publish({
        sourceApp: 'puremail',
        targetApp: 'puretasks',
        kind: 'task',
        title: 'Reply to vendor invoice query before tomorrow 2pm',
        body: 'Email flagged as action-required in PureMail Morning Triage.',
        metadata: { priority: 'high', labels: ['finance'], assignee: 'Alex', estimateMinutes: 20, dueHint: 'tomorrow 2pm' },
        origin: {
          app: 'puremail',
          itemId: `mail-${stamp}`,
          label: 'Invoice #4082 — Instrumentation Renewal',
          deepLink: `purescience://puremail/thread/mail-${stamp}`,
          senderOrSpeaker: 'Billing Desk',
          timestamp: timeStr,
        },
        idempotencyKey: `sample:puremail:${stamp}`,
      })
      return
    }
    if (source === 'puremeet') {
      void bus.publish({
        sourceApp: 'puremeet',
        targetApp: 'puretasks',
        kind: 'task',
        title: 'Share benchmark slides with steering committee',
        body: 'Action item approved from PureMeet Post-Meeting Proposal Deck.',
        metadata: { priority: 'normal', labels: ['research'], assignee: 'Maya', estimateMinutes: 45, dueHint: 'next Wednesday' },
        origin: {
          app: 'puremeet',
          itemId: `meet-${stamp}`,
          label: 'Steering Committee Check-in (14:22)',
          deepLink: `purescience://puremeet/meeting/meet-${stamp}?at=862000`,
          senderOrSpeaker: 'Jordan Patel',
          timestamp: timeStr,
        },
        idempotencyKey: `sample:puremeet:${stamp}`,
      })
      return
    }
    void bus.publish({
      sourceApp: 'purewhiteboard',
      targetApp: 'puretasks',
      kind: 'task',
      title: 'Harden webhook idempotency keys in relay gateway',
      body: 'Cluster: API Hardening · 4 votes · High priority workshop action.',
      metadata: { priority: 'high', cluster: 'API Hardening', votes: 4, labels: ['api-hardening', 'workshop'] },
      origin: {
        app: 'purewhiteboard',
        itemId: `sticky-${stamp}`,
        label: 'Architecture Retro · API Hardening',
        deepLink: `purescience://purewhiteboard/sticky/sticky-${stamp}`,
        timestamp: timeStr,
      },
      idempotencyKey: `sample:purewhiteboard:${stamp}`,
    })
  }

  return (
    <PlacePage aria-label="Universal Intake Triage Queue">
      <PlaceHeader>
        <div className="titles">
          <Kicker>Universal Triage · Target board: {boardName}</Kicker>
          <PlaceTitle>Intake Queue</PlaceTitle>
        </div>
        <div className="actions">
        <Pill
          type="button"
          $accent={composer === 'nlp'}
          onClick={() => setComposer(c => (c === 'nlp' ? 'none' : 'nlp'))}
        >
          <Sparkles size={13} aria-hidden="true" />
          Quick Capture
        </Pill>
        <Pill
          type="button"
          $on={composer === 'ramble'}
          onClick={() => setComposer(c => (c === 'ramble' ? 'none' : 'ramble'))}
        >
          <Mic size={13} aria-hidden="true" />
          Ramble
        </Pill>
        <Pill
          type="button"
          $on={composer === 'import'}
          onClick={() => setComposer(c => (c === 'import' ? 'none' : 'import'))}
        >
          <Upload size={13} aria-hidden="true" />
          Import / Sync
        </Pill>
        </div>
      </PlaceHeader>

      <Lede>
        Live Universal Intake receiving proposals from PureMail, PureMeet, PureWhiteboard, Quick Capture, and Local Whisper Ramble. Nothing writes to a column until you approve or schedule it.
      </Lede>

      {intake.lastUndo ? (
        <UndoBanner role="status">
          <span>
            Last action: <strong>{intake.lastUndo.action}</strong> “{intake.lastUndo.previousProposal.title}”
          </span>
          <Pill type="button" onClick={() => void intake.undo(intake.lastUndo!.id)}>
            <Undo2 size={13} aria-hidden="true" />
            Undo
          </Pill>
        </UndoBanner>
      ) : null}

      {composer === 'nlp' ? (
        <PanelSection aria-label="Inline NLP intake capture">
          <PanelHead>
            <span className="panel-title">Quick Capture to Intake (NLP parsed)</span>
          </PanelHead>
          <ComposerForm
            onSubmit={event => {
              event.preventDefault()
              if (!nlpText.trim()) return
              intake.enqueueNlp(nlpText.trim(), 'quick-capture', defaultColumnId)
              setNlpText('')
              setTab('pending')
            }}
          >
            <BoxedInput
              aria-label="Capture task to intake"
              autoFocus
              placeholder="e.g. Call Sarah tomorrow 3pm #sales !high @alex 30m"
              value={nlpText}
              onChange={event => setNlpText(event.target.value)}
            />
            <Pill type="submit" $accent disabled={!nlpText.trim()}>
              Queue proposal
            </Pill>
          </ComposerForm>
        </PanelSection>
      ) : null}

      {composer === 'ramble' ? (
        <PanelSection aria-label="Ramble transcript intake">
          <PanelHead>
            <span className="panel-title">Local Whisper Ramble Splitter</span>
            <Pill type="button" $quiet onClick={() => setRambleText(SAMPLE_RAMBLE_TRANSCRIPT)}>
              Load sample ramble
            </Pill>
          </PanelHead>
          <TextArea
            aria-label="Paste ramble transcript"
            rows={3}
            value={rambleText}
            placeholder="Paste a spoken brain dump or meeting notes to split into individual proposals…"
            onChange={event => setRambleText(event.target.value)}
          />
          <ActionRow>
            <Pill
              type="button"
              $accent
              disabled={!ramblePreview.length}
              onClick={() => {
                const added = intake.enqueueRamble(rambleText, defaultColumnId)
                setRambleText('')
                setComposer('none')
                setTab('pending')
                onToast(`Queued ${added.length} ramble proposal${added.length === 1 ? '' : 's'}`)
              }}
            >
              Queue {ramblePreview.length} candidate{ramblePreview.length === 1 ? '' : 's'}
            </Pill>
            <Meta>Splits multi-sentence brain dumps locally and extracts dates, tags, priorities, and owners.</Meta>
          </ActionRow>
        </PanelSection>
      ) : null}

      {composer === 'import' ? (
        <PanelSection aria-label="Cross-app proposal import">
          <BusPanelHead>
            <span className="panel-title">
              <Radio size={13} aria-hidden="true" />
              <span>
                Live Cross-App Proposal Bus <span className="panel-sub">(PureMail · PureMeet · PureWhiteboard)</span>
              </span>
            </span>
            <div className="bus-actions">
              <Pill
                type="button"
                onClick={() => {
                  const count = intake.syncCrossAppBus()
                  onToast(count ? `Synced ${count} live proposal${count === 1 ? '' : 's'} from Proposal Bus` : 'Proposal Bus is up to date')
                }}
              >
                <RefreshCw size={12} aria-hidden="true" />
                Sync Proposal Bus
              </Pill>
              <Pill type="button" onClick={() => simulateCrossAppArrival('puremail')}>
                <Mail size={12} aria-hidden="true" />
                From PureMail
              </Pill>
              <Pill type="button" onClick={() => simulateCrossAppArrival('puremeet')}>
                <Video size={12} aria-hidden="true" />
                From PureMeet
              </Pill>
              <Pill type="button" onClick={() => simulateCrossAppArrival('purewhiteboard')}>
                <LayoutGrid size={12} aria-hidden="true" />
                From PureWhiteboard
              </Pill>
            </div>
          </BusPanelHead>
          <TextArea
            aria-label="Cross-app proposal JSON"
            rows={3}
            value={importJson}
            placeholder='{"source":"puremail","rawText":"Send lab report Friday 2pm #ops !high @alex 30m","citation":{"label":"Re: Lab Report"}}'
            onChange={event => setImportJson(event.target.value)}
          />
          {importError ? (
            <Meta role="alert" style={{ color: 'var(--tasks-bad-ink)' }}>
              {importError}
            </Meta>
          ) : null}
          <ActionRow>
            <Pill type="button" $accent disabled={!importJson.trim()} onClick={handleImportSubmit}>
              Import JSON payload
            </Pill>
          </ActionRow>
        </PanelSection>
      ) : null}

      <FilterStrip role="tablist" aria-label="Intake filters">
        <FilterTab
          type="button"
          role="tab"
          aria-selected={tab === 'pending' && sourceFilter === 'all'}
          $active={tab === 'pending' && sourceFilter === 'all'}
          onClick={() => { setTab('pending'); setSourceFilter('all') }}
        >
          <Inbox size={12} aria-hidden="true" />
          Pending
          <CountBadge $tone={intake.pendingCount > 0 ? 'alert' : undefined}>{intake.pendingCount}</CountBadge>
        </FilterTab>
        {(['puremail', 'puremeet', 'purewhiteboard', 'ramble', 'quick-capture'] as IntakeSource[]).map(src => (
          <FilterTab
            key={src}
            type="button"
            role="tab"
            data-source-tab={src}
            aria-selected={tab === 'pending' && sourceFilter === src}
            $active={tab === 'pending' && sourceFilter === src}
            onClick={() => { setTab('pending'); setSourceFilter(src) }}
          >
            {sourceIcon(src)}
            {INTAKE_SOURCE_LABELS[src]}
            <CountBadge>{countBySource[src]}</CountBadge>
          </FilterTab>
        ))}
        <span data-spacer="" style={{ flex: 1 }} />
        <FilterTab
          type="button"
          role="tab"
          aria-selected={tab === 'resolved'}
          $active={tab === 'resolved'}
          onClick={() => { setTab('resolved'); setSourceFilter('all') }}
        >
          History
          <CountBadge>{intake.resolved.length}</CountBadge>
        </FilterTab>
      </FilterStrip>

      <SectionRow>
        <h3>{tab === 'pending' ? 'Needs Triage' : 'Resolved Proposals'}</h3>
        <span>{visibleProposals.length}</span>
      </SectionRow>

      {visibleProposals.length === 0 ? (
        <EmptyNote role="status">
          {tab === 'pending'
            ? 'Intake Queue is clear. Use Quick Capture, Local Ramble, or Import/Sync to queue new proposals.'
            : 'No resolved proposals yet.'}
        </EmptyNote>
      ) : (
        <ProposalList>
          {visibleProposals.map(proposal => {
            const duplicate =
              proposal.status === 'pending'
                ? findPotentialDuplicate(proposal, session.store.tasks)
                : null
            const targetCol = proposal.targetColumnId ?? defaultColumnId
            const isScheduling = schedulingId === proposal.id

            return (
              <ProposalCard
                key={proposal.id}
                $resolved={proposal.status !== 'pending'}
                data-intake-id={proposal.id}
              >
                <ProposalTop>
                  <div className="title-block">
                    <ChipRow>
                      <OriginBadge $tone={sourceTone(proposal.source)} data-origin-badge={proposal.source}>
                        {sourceIcon(proposal.source)}
                        <span>{INTAKE_ORIGIN_BADGE_LABELS[proposal.source]}</span>
                      </OriginBadge>
                      {proposal.liveBus ? (
                        <LiveBusBadge $tone="done" data-live-bus-badge="true">
                          <Radio size={11} aria-hidden="true" />
                          <span>Live Bus</span>
                        </LiveBusBadge>
                      ) : null}
                      {proposal.status !== 'pending' ? (
                        <Tag $tone={proposal.status === 'dismissed' ? undefined : 'ok'}>
                          {proposal.status[0].toUpperCase() + proposal.status.slice(1)}
                        </Tag>
                      ) : null}
                      <Meta className="confidence">{Math.round(proposal.confidence * 100)}% confidence</Meta>
                    </ChipRow>
                    <h4>{proposal.title}</h4>
                    {proposal.citation ? (
                      <span className="citation">
                        {proposal.citation.app}: {proposal.citation.label}
                        {proposal.citation.senderOrSpeaker ? ` · ${proposal.citation.senderOrSpeaker}` : ''}
                        {proposal.citation.timestamp ? ` (${proposal.citation.timestamp})` : ''}
                      </span>
                    ) : null}
                    {proposal.notes ? <Meta>{proposal.notes}</Meta> : null}
                  </div>
                </ProposalTop>

                <ChipRow>
                  {proposal.dueDate ? (
                    <Tag $tone="soon">
                      Due {proposal.dueDate}
                      {proposal.dueTime ? ` · ${proposal.dueTime}` : ''}
                    </Tag>
                  ) : proposal.dueTime ? (
                    <Tag $tone="soon">Time {proposal.dueTime}</Tag>
                  ) : null}
                  {proposal.urgent ? (
                    <Tag $tone="over">Urgent</Tag>
                  ) : proposal.priority === 'high' ? (
                    <Tag $tone="pri">High</Tag>
                  ) : proposal.priority === 'low' ? (
                    <Tag>Low</Tag>
                  ) : null}
                  {proposal.assignee ? <Tag $tone="link">@{proposal.assignee}</Tag> : null}
                  {proposal.estimateMinutes !== undefined ? (
                    <Tag>{formatEstimateMinutes(proposal.estimateMinutes)}</Tag>
                  ) : null}
                  {proposal.repeat ? <Tag $tone="ai">Repeats {proposal.repeat}</Tag> : null}
                  {proposal.labels.map(label => (
                    <Tag key={label}>#{label}</Tag>
                  ))}
                </ChipRow>

                {duplicate ? (
                  <DuplicateNotice role="status">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>
                      Possible duplicate of existing card <strong>“{duplicate.title}”</strong>
                    </span>
                    <Pill
                      type="button"
                      $quiet
                      onClick={() => onInspectTask(duplicate.id)}
                    >
                      Inspect card
                    </Pill>
                    <Pill
                      type="button"
                      $quiet
                      onClick={() => intake.dismiss(proposal.id)}
                    >
                      Dismiss duplicate
                    </Pill>
                  </DuplicateNotice>
                ) : null}

                {proposal.status === 'pending' ? (
                  <>
                    <ActionBar>
                      <label className="column-pick">
                        <span>Column</span>
                        <select
                          aria-label={`Target column for ${proposal.title}`}
                          value={targetCol}
                          onChange={event => intake.setTargetColumn(proposal.id, event.target.value)}
                        >
                          {openColumns.map(col => (
                            <option key={col.id} value={col.id}>
                              {col.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span data-spacer="" />
                      <Pill
                        type="button"
                        $accent
                        disabled={busyId === proposal.id}
                        onClick={() => void handleApprove(proposal)}
                      >
                        <Check size={13} aria-hidden="true" />
                        Approve
                      </Pill>
                      <Pill
                        type="button"
                        $on={isScheduling}
                        disabled={busyId === proposal.id}
                        onClick={() => openSchedule(proposal)}
                      >
                        <CalendarClock size={13} aria-hidden="true" />
                        Schedule
                      </Pill>
                      <Pill
                        type="button"
                        $quiet
                        disabled={busyId === proposal.id}
                        onClick={() => intake.dismiss(proposal.id)}
                      >
                        <X size={13} aria-hidden="true" />
                        Dismiss
                      </Pill>
                    </ActionBar>

                    {isScheduling ? (
                      <SchedulePanel aria-label="Schedule slot picker">
                        <Pill
                          type="button"
                          $quiet
                          onClick={() => { setSchedDate(offsetDate(0)); setSchedTime('14:00') }}
                        >
                          Today 14:00
                        </Pill>
                        <Pill
                          type="button"
                          $quiet
                          onClick={() => { setSchedDate(offsetDate(1)); setSchedTime('09:00') }}
                        >
                          Tomorrow 09:00
                        </Pill>
                        <Pill
                          type="button"
                          $quiet
                          onClick={() => { setSchedDate(offsetDate(7)); setSchedTime('10:00') }}
                        >
                          Next week 10:00
                        </Pill>
                        <input
                          type="date"
                          aria-label="Schedule date"
                          value={schedDate}
                          onChange={event => setSchedDate(event.target.value)}
                        />
                        <input
                          type="time"
                          aria-label="Schedule time"
                          value={schedTime}
                          onChange={event => setSchedTime(event.target.value)}
                        />
                        <Pill
                          type="button"
                          $accent
                          disabled={!schedDate || busyId === proposal.id}
                          onClick={() => void confirmSchedule(proposal)}
                        >
                          Confirm slot
                        </Pill>
                      </SchedulePanel>
                    ) : null}
                  </>
                ) : (
                  <ActionBar>
                    <Meta>
                      {proposal.status === 'dismissed'
                        ? 'Dismissed from intake'
                        : 'Created on board'}
                    </Meta>
                    <span data-spacer="" />
                    {proposal.createdTaskId &&
                    session.store.tasks.some(t => t.id === proposal.createdTaskId) ? (
                      <Pill
                        type="button"
                        $quiet
                        onClick={() => onInspectTask(proposal.createdTaskId!)}
                      >
                        Open card
                      </Pill>
                    ) : null}
                  </ActionBar>
                )}
              </ProposalCard>
            )
          })}
        </ProposalList>
      )}
    </PlacePage>
  )
}
