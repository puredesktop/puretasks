import { useEffect, useMemo, useRef, useState } from 'react'
import { Inbox, Mic, MicOff, Sparkles, Square, X } from 'lucide-react'
import { styled } from 'styled-components'
import type { TasksSessionState } from '../../hooks/useTasksSession'
import type { IntakeQueueApi } from '../../hooks/useIntakeQueue'
import { columnLoad } from '../../lib/taskModel'
import {
  formatEstimateMinutes,
  hasNlpMetadata,
  parseNlpTask,
  parsedTaskToUpdatePatch,
} from '../../lib/nlpTaskParser'
import {
  DEFAULT_WHISPER_ENDPOINT,
  SAMPLE_RAMBLE_TRANSCRIPT,
  isBrowserAudioCaptureSupported,
  isLoopbackEndpoint,
  splitRambleTranscript,
  startRambleRecording,
  transcribeRambleAudio,
  type RambleRecorderHandle,
} from '../../lib/rambleCapture'
import {
  ActionRow,
  BoxedInput,
  IconBtn,
  Meta,
  Pill,
  SegmentGroup,
  SegmentTab,
  Tag,
  TextArea,
  narrowMedia,
  phoneMedia,
} from './glassStyles'

/** The capture band under the bar: a sheet with a hairline below, its rows wrapping inside it, never wider than the window. */
const CaptureWrap = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex-shrink: 0;
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  padding: 12px 16px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  ${phoneMedia} { gap: 8px; padding: 10px; }
  [data-phone] & { gap: 8px; padding: 10px; }
  code {
    padding: 0 3px;
    border: 1px solid var(--n-fence);
    border-radius: 2px;
    background: var(--n-hover);
    color: var(--n-ink);
    font: 11.5px var(--tasks-mono);
  }
`

const CaptureHeader = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  min-width: 0;
  label.heading {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 13px var(--platform-typography-font-family);
    color: var(--n-ink);
  }
  .spacer { flex: 1 1 0; }
  /* A phone-width window: heading and close share the first line, the mode switch takes the second, full width. */
  ${narrowMedia} {
    label.heading { flex: 1 1 0; }
    .spacer { display: none; }
    > button { order: 1; }
    > [role='tablist'] { order: 2; flex: 1 0 100%; }
    > [role='tablist'] > button { flex: 1 1 0; justify-content: center; }
  }
`

const CaptureForm = styled.form`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  min-width: 0;
  > input { flex: 1 1 260px; width: auto; }
  > button { flex: none; }
  ${narrowMedia} {
    > input { flex: 1 0 100%; }
    > button { flex: 1 1 0; }
  }
`

const ChipPreview = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 6px 10px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
  font-size: 12px;
  .kicker {
    font: 600 11px var(--platform-typography-font-family);
    color: var(--n-faint);
  }
  .title-preview {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
    color: var(--n-ink);
    margin-right: 4px;
  }
`

const Hint = styled(Meta)`
  line-height: 1.6;
  text-wrap: pretty;
`

const RambleBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`

const RambleControls = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  input.endpoint {
    flex: 1 1 220px;
    width: auto;
    max-width: 340px;
    font-family: var(--tasks-mono);
    font-size: 12px;
  }
  ${narrowMedia} {
    input.endpoint { flex: 1 0 100%; max-width: none; }
    > button { flex: 1 1 auto; }
  }
`

const CandidateList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  max-height: 210px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
`

const CandidateRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--n-fence);
  border-radius: 3px;
  background: var(--n-sheet);
  .cand-title {
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--n-ink);
    margin-right: 4px;
  }
`

const CaptureActions = styled(ActionRow)`
  ${narrowMedia} { > button { flex: 1 1 auto; } }
`

function priorityTone(raw: string): 'over' | 'pri' | undefined {
  return raw === 'urgent' ? 'over' : raw === 'high' ? 'pri' : undefined
}

function priorityWord(raw: string): string {
  return raw === 'urgent' ? 'Urgent' : raw[0].toUpperCase() + raw.slice(1)
}

/**
 * Quick Capture bar with live inline NLP parsing + Local Whisper "Ramble" voice/transcript capture.
 * A draft stays local until submitted; plain or NLP cards use the normal board write path or route to Intake.
 */
export function QuickCapture({
  session,
  boardName,
  intake,
  initialMode = 'nlp',
  onClose,
  onCreated,
  onSentToIntake,
}: {
  session: TasksSessionState
  boardName: string
  intake?: IntakeQueueApi
  initialMode?: 'nlp' | 'ramble'
  onClose: () => void
  onCreated: (id: string) => void
  onSentToIntake?: (count: number) => void
}): React.ReactElement {
  const [mode, setMode] = useState<'nlp' | 'ramble'>(initialMode)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(false)

  // Local Whisper Ramble state
  const [endpoint, setEndpoint] = useState(DEFAULT_WHISPER_ENDPOINT)
  const [transcript, setTranscript] = useState('')
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [rambleStatus, setRambleStatus] = useState<string | null>(null)
  const recorderRef = useRef<RambleRecorderHandle | null>(null)
  const mountedRef = useRef(true)
  const cancelRequestedRef = useRef(false)
  const startingRecordRef = useRef(false)

  const cancelActiveRecording = () => {
    cancelRequestedRef.current = true
    if (recorderRef.current) {
      recorderRef.current.cancel()
      recorderRef.current = null
    }
    setRecording(false)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      cancelRequestedRef.current = true
      if (recorderRef.current) {
        recorderRef.current.cancel()
        recorderRef.current = null
      }
    }
  }, [])

  const column =
    session.columns.find(col => col.id === 'inbox') ??
    session.columns.find(col => !col.done)

  const parsed = useMemo(() => parseNlpTask(title), [title])
  const parsedHasMeta = useMemo(() => hasNlpMetadata(parsed), [parsed])
  const rambleCandidates = useMemo(() => splitRambleTranscript(transcript), [transcript])
  const endpointSafe = useMemo(() => isLoopbackEndpoint(endpoint), [endpoint])

  async function applyParsedMetadataPreservingRules(taskId: string, parsedTask: typeof parsed) {
    const patch = parsedTaskToUpdatePatch(parsedTask)
    const created = session.readStore().tasks.find(t => t.id === taskId)
    if (created && patch.labels?.length) {
      const seen = new Set(created.labels.map(l => l.toLowerCase()))
      const merged = [...created.labels]
      for (const label of patch.labels) {
        if (!seen.has(label.toLowerCase())) {
          seen.add(label.toLowerCase())
          merged.push(label)
        }
      }
      patch.labels = merged
    }
    await session.updateTask(taskId, patch)
  }

  async function submitNlp() {
    if (!title.trim() || !column || pending.current) return
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      const targetTitle = parsedHasMeta ? parsed.title : title.trim()
      const id = await session.createTask(targetTitle, column.id)
      if (id && session.readStore().tasks.some(task => task.id === id)) {
        if (parsedHasMeta) {
          await applyParsedMetadataPreservingRules(id, parsed)
        }
        onCreated(id)
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function sendNlpToIntake() {
    if (!title.trim() || !intake) return
    const added = intake.enqueueNlp(title.trim(), 'quick-capture', column?.id ?? 'inbox')
    if (added) {
      setTitle('')
      onSentToIntake?.(1)
    }
  }

  async function toggleRecording() {
    setError(null)
    setRambleStatus(null)
    if (recording && recorderRef.current) {
      setRecording(false)
      setTranscribing(true)
      try {
        const audio = await recorderRef.current.stop()
        recorderRef.current = null
        const result = await transcribeRambleAudio(audio, { endpoint })
        if (!mountedRef.current) return
        if (result.text) {
          setTranscript(prev => (prev.trim() ? `${prev.trim()}\n${result.text}` : result.text))
          setRambleStatus(`Transcribed locally via ${endpoint} (${result.durationMs}ms)`)
        } else {
          setRambleStatus('No speech detected in recording. Paste or edit text below.')
        }
      } catch (failure) {
        if (mountedRef.current) setError(failure instanceof Error ? failure.message : String(failure))
      } finally {
        if (mountedRef.current) setTranscribing(false)
      }
      return
    }

    if (!endpointSafe) {
      setError('Endpoint must be a local loopback URL (127.0.0.1, localhost, or [::1]).')
      return
    }

    if (startingRecordRef.current) return
    startingRecordRef.current = true
    cancelRequestedRef.current = false
    try {
      const handle = await startRambleRecording()
      if (!mountedRef.current || cancelRequestedRef.current) {
        handle.cancel()
        return
      }
      recorderRef.current = handle
      setRecording(true)
      setRambleStatus('Listening locally… click Stop & Transcribe when done.')
    } catch (failure) {
      if (mountedRef.current) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      startingRecordRef.current = false
    }
  }

  function sendRambleToIntake() {
    if (!intake || !rambleCandidates.length) return
    const added = intake.enqueueRamble(transcript, column?.id ?? 'inbox')
    if (added.length) {
      setTranscript('')
      onSentToIntake?.(added.length)
    }
  }

  async function addRambleToBoard() {
    if (!column || !rambleCandidates.length || pending.current) return
    // Check WIP capacity upfront so batch creation never partially writes and retries duplicates.
    if (column.wipLimit) {
      const remaining = Math.max(0, column.wipLimit - columnLoad(session.readStore(), column.id))
      if (rambleCandidates.length > remaining) {
        setError(
          `${column.label} has room for ${remaining} more card${remaining === 1 ? '' : 's'} (WIP limit ${column.wipLimit}), but this ramble has ${rambleCandidates.length} tasks. Send them to Intake Queue instead.`,
        )
        return
      }
    }
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      let lastId: string | null = null
      const remainingLines: string[] = []
      let hitError: Error | null = null
      for (let i = 0; i < rambleCandidates.length; i += 1) {
        const candidate = rambleCandidates[i]
        try {
          const id = await session.createTask(candidate.parsed.title, column.id)
          if (id && session.readStore().tasks.some(task => task.id === id)) {
            if (hasNlpMetadata(candidate.parsed)) {
              await applyParsedMetadataPreservingRules(id, candidate.parsed)
            }
            lastId = id
          }
        } catch (failure) {
          hitError = failure instanceof Error ? failure : new Error(String(failure))
          remainingLines.push(...rambleCandidates.slice(i).map(c => c.rawSegment))
          break
        }
      }
      if (hitError) {
        setTranscript(remainingLines.join('\n'))
        setError(hitError.message)
      } else {
        setTranscript('')
        if (lastId) onCreated(lastId)
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const handleClose = () => {
    cancelRequestedRef.current = true
    if (recorderRef.current) {
      recorderRef.current.cancel()
      recorderRef.current = null
    }
    onClose()
  }

  return (
    <CaptureWrap
      aria-label="Quick capture"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          handleClose()
        }
      }}
    >
      <CaptureHeader>
        <label className="heading" htmlFor="quick-task-title">
          Add to {boardName} · {column?.label ?? 'Inbox'}
        </label>
        <SegmentGroup role="tablist" aria-label="Capture mode">
          <SegmentTab
            type="button"
            role="tab"
            aria-selected={mode === 'nlp'}
            $active={mode === 'nlp'}
            onClick={() => { cancelActiveRecording(); setMode('nlp') }}
          >
            <Sparkles size={12} aria-hidden="true" />
            NLP Quick Add
          </SegmentTab>
          <SegmentTab
            type="button"
            role="tab"
            aria-selected={mode === 'ramble'}
            $active={mode === 'ramble'}
            onClick={() => setMode('ramble')}
          >
            <Mic size={12} aria-hidden="true" />
            Local Ramble
          </SegmentTab>
        </SegmentGroup>
        <span className="spacer" />
        <IconBtn type="button" aria-label="Cancel capture" title="Close (Esc)" onClick={handleClose}>
          <X size={16} />
        </IconBtn>
      </CaptureHeader>

      {mode === 'nlp' ? (
        <>
          <CaptureForm
            onSubmit={event => {
              event.preventDefault()
              void submitNlp()
            }}
          >
            <BoxedInput
              id="quick-task-title"
              autoFocus
              placeholder="e.g. Call Sarah tomorrow 3pm #sales !high @alex 30m"
              value={title}
              disabled={busy}
              onChange={event => setTitle(event.target.value)}
            />
            <Pill type="submit" $accent disabled={busy || !title.trim()}>
              {busy ? 'Adding…' : 'Add task'}
            </Pill>
            {intake ? (
              <Pill
                type="button"
                disabled={busy || !title.trim()}
                onClick={sendNlpToIntake}
                title="Queue in Universal Intake Triage instead of adding directly"
              >
                <Inbox size={13} aria-hidden="true" />
                Send to Intake
              </Pill>
            ) : null}
          </CaptureForm>

          {title.trim() && parsedHasMeta ? (
            <ChipPreview aria-label="Parsed task preview" data-nlp-preview="">
              <span className="kicker">Will add</span>
              <span className="title-preview">{parsed.title}</span>
              {parsed.dueDate ? (
                <Tag $tone="soon">
                  Due {parsed.dueDate}
                  {parsed.dueTime ? ` · ${parsed.dueTime}` : ''}
                </Tag>
              ) : parsed.dueTime ? (
                <Tag $tone="soon">Time {parsed.dueTime}</Tag>
              ) : null}
              {parsed.rawPriority ? (
                <Tag $tone={priorityTone(parsed.rawPriority)}>{priorityWord(parsed.rawPriority)}</Tag>
              ) : null}
              {parsed.assignee ? <Tag $tone="link">@{parsed.assignee}</Tag> : null}
              {parsed.estimateMinutes !== undefined ? (
                <Tag>{formatEstimateMinutes(parsed.estimateMinutes)}</Tag>
              ) : null}
              {parsed.repeat ? <Tag $tone="ai">Repeats {parsed.repeat}</Tag> : null}
              {parsed.labels.map(tag => (
                <Tag key={tag}>#{tag}</Tag>
              ))}
            </ChipPreview>
          ) : (
            <Hint>
              Supports dates (<code>tomorrow</code>, <code>next fri</code>, <code>in 3 days</code>), times (<code>3pm</code>, <code>14:30</code>), <code>#tags</code>, <code>!high</code>/<code>p1</code>, <code>@owner</code>, and estimates (<code>30m</code>, <code>1.5h</code>).
            </Hint>
          )}
        </>
      ) : (
        <RambleBox>
          <RambleControls>
            <Pill
              type="button"
              $accent={!recording}
              disabled={transcribing || !endpointSafe}
              onClick={() => void toggleRecording()}
            >
              {recording ? (
                <>
                  <Square size={12} aria-hidden="true" /> Stop &amp; Transcribe
                </>
              ) : isBrowserAudioCaptureSupported() ? (
                <>
                  <Mic size={13} aria-hidden="true" /> {transcribing ? 'Transcribing…' : 'Record Ramble'}
                </>
              ) : (
                <>
                  <MicOff size={13} aria-hidden="true" /> Mic Unavailable
                </>
              )}
            </Pill>
            <BoxedInput
              className="endpoint"
              aria-label="Local Whisper endpoint"
              value={endpoint}
              onChange={event => setEndpoint(event.target.value)}
              placeholder={DEFAULT_WHISPER_ENDPOINT}
            />
            <Tag $tone={endpointSafe ? 'ok' : 'over'}>
              {endpointSafe ? 'Loopback only' : 'Blocked: non-loopback URL'}
            </Tag>
            <Pill
              type="button"
              $quiet
              onClick={() => setTranscript(SAMPLE_RAMBLE_TRANSCRIPT)}
            >
              Try sample ramble
            </Pill>
          </RambleControls>

          <TextArea
            aria-label="Ramble transcript"
            rows={3}
            value={transcript}
            placeholder="Speak via local Whisper or paste a messy brain dump — PureTasks splits it into structured tasks automatically…"
            onChange={event => setTranscript(event.target.value)}
          />

          {rambleStatus ? <Meta role="status">{rambleStatus}</Meta> : null}

          {rambleCandidates.length > 0 ? (
            <>
              <CandidateList aria-label="Extracted ramble tasks">
                {rambleCandidates.map(candidate => (
                  <CandidateRow key={candidate.id}>
                    <span className="cand-title">{candidate.parsed.title}</span>
                    {candidate.parsed.dueDate ? (
                      <Tag $tone="soon">
                        {candidate.parsed.dueDate}
                        {candidate.parsed.dueTime ? ` ${candidate.parsed.dueTime}` : ''}
                      </Tag>
                    ) : null}
                    {candidate.parsed.rawPriority ? (
                      <Tag $tone={priorityTone(candidate.parsed.rawPriority)}>
                        {priorityWord(candidate.parsed.rawPriority)}
                      </Tag>
                    ) : null}
                    {candidate.parsed.assignee ? (
                      <Tag $tone="link">@{candidate.parsed.assignee}</Tag>
                    ) : null}
                    {candidate.parsed.estimateMinutes !== undefined ? (
                      <Tag>{formatEstimateMinutes(candidate.parsed.estimateMinutes)}</Tag>
                    ) : null}
                    {candidate.parsed.labels.map(tag => (
                      <Tag key={tag}>#{tag}</Tag>
                    ))}
                  </CandidateRow>
                ))}
              </CandidateList>
              <CaptureActions>
                {intake ? (
                  <Pill type="button" $accent onClick={sendRambleToIntake}>
                    <Inbox size={13} aria-hidden="true" />
                    Send {rambleCandidates.length} to Intake Queue
                  </Pill>
                ) : null}
                <Pill type="button" disabled={busy} onClick={() => void addRambleToBoard()}>
                  Add {rambleCandidates.length} directly to {column?.label ?? 'Inbox'}
                </Pill>
              </CaptureActions>
            </>
          ) : (
            <Hint>
              Audio stays 100% on your machine (strict loopback-only Whisper). Paste or dictate a multi-sentence ramble to preview split tasks.
            </Hint>
          )}
        </RambleBox>
      )}

      {error ? (
        <Meta role="alert" style={{ width: '100%', color: 'var(--tasks-bad-ink)', fontWeight: 600 }}>
          {error}
        </Meta>
      ) : null}
    </CaptureWrap>
  )
}
