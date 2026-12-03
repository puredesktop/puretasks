import { createId } from './taskModel'
import { parseNlpTask, type ParsedNlpTask } from './nlpTaskParser'

export const DEFAULT_WHISPER_ENDPOINT = 'http://127.0.0.1:8178/inference'

export class RambleLoopbackError extends Error {
  readonly endpoint: string
  constructor(endpoint: string, reason: string) {
    super(`Blocked non-loopback transcription endpoint "${endpoint}": ${reason}`)
    this.name = 'RambleLoopbackError'
    this.endpoint = endpoint
  }
}

/**
 * Strictly validates that a local Whisper / Ollama endpoint points ONLY to loopback
 * (`127.0.0.1`, `localhost`, `::1`, `[::1]`) over `http:` or `https:` with no embedded credentials.
 */
export function assertLoopbackEndpoint(rawUrl: string): URL {
  const trimmed = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new RambleLoopbackError(rawUrl, 'Malformed URL.')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new RambleLoopbackError(rawUrl, `Unsupported protocol "${parsed.protocol}".`)
  }
  if (parsed.username || parsed.password) {
    throw new RambleLoopbackError(rawUrl, 'Embedded credentials are not permitted.')
  }
  const host = parsed.hostname.toLowerCase()
  const allowed =
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]'
  if (!allowed) {
    throw new RambleLoopbackError(
      rawUrl,
      `Host "${parsed.hostname}" is not a loopback address (only 127.0.0.1, localhost, or [::1] allowed).`,
    )
  }
  return parsed
}

export function isLoopbackEndpoint(rawUrl: string): boolean {
  try {
    assertLoopbackEndpoint(rawUrl)
    return true
  } catch {
    return false
  }
}

export interface RambleTranscribeOptions {
  /** Loopback Whisper/Ollama transcription endpoint (defaults to http://127.0.0.1:8178/inference). */
  endpoint?: string
  /** Optional model field for OpenAI-compatible local endpoints (e.g. `whisper-1` or `base.en`). */
  model?: string
  /** Optional language hint (e.g. `en`). */
  language?: string
  /** Request timeout in ms (default 30_000). */
  timeoutMs?: number
  /** Custom fetch implementation for testing. */
  fetchImpl?: typeof fetch
}

export interface RambleTranscriptionResult {
  text: string
  endpoint: string
  durationMs: number
}

/**
 * Sends a recorded audio Blob strictly to a local loopback Whisper server.
 * Redirects are refused (`redirect: 'error'` + 3xx status check) so audio never leaves the machine.
 */
export async function transcribeRambleAudio(
  audio: Blob,
  options: RambleTranscribeOptions = {},
): Promise<RambleTranscriptionResult> {
  const rawEndpoint = options.endpoint?.trim() || DEFAULT_WHISPER_ENDPOINT
  const validated = assertLoopbackEndpoint(rawEndpoint)
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.')
  }

  const form = new FormData()
  const ext = audio.type.includes('wav')
    ? 'wav'
    : audio.type.includes('ogg')
      ? 'ogg'
      : audio.type.includes('mp4')
        ? 'm4a'
        : 'webm'
  form.append('file', audio, `ramble.${ext}`)
  form.append('response_format', 'json')
  if (options.model?.trim()) form.append('model', options.model.trim())
  if (options.language?.trim()) form.append('language', options.language.trim())

  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? 30_000
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const startedAt = Date.now()

  try {
    const response = await fetchFn(validated.toString(), {
      method: 'POST',
      body: form,
      redirect: 'error',
      signal: controller.signal,
    })

    if (response.status >= 300 && response.status < 400) {
      throw new RambleLoopbackError(
        rawEndpoint,
        `Refused HTTP ${response.status} redirect to prevent audio leaving loopback.`,
      )
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(
        `Local Whisper server returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 160)}` : ''}.`,
      )
    }

    const contentType = response.headers.get('content-type') ?? ''
    let text = ''
    if (contentType.includes('application/json')) {
      const data = (await response.json()) as {
        text?: unknown
        transcription?: Array<{ text?: unknown }>
        segments?: Array<{ text?: unknown }>
      }
      if (typeof data.text === 'string') {
        text = data.text
      } else if (Array.isArray(data.transcription)) {
        text = data.transcription
          .map(seg => (typeof seg?.text === 'string' ? seg.text : ''))
          .join(' ')
      } else if (Array.isArray(data.segments)) {
        text = data.segments
          .map(seg => (typeof seg?.text === 'string' ? seg.text : ''))
          .join(' ')
      }
    } else {
      text = await response.text()
    }

    return {
      text: text.trim(),
      endpoint: validated.toString(),
      durationMs: Math.max(0, Date.now() - startedAt),
    }
  } finally {
    clearTimeout(timer)
  }
}

export interface RambleRecorderHandle {
  stop: () => Promise<Blob>
  cancel: () => void
  mimeType: string
}

export function isBrowserAudioCaptureSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  )
}

/**
 * Starts browser MediaRecorder audio capture for local Whisper Ramble dictation.
 */
export async function startRambleRecording(): Promise<RambleRecorderHandle> {
  if (!isBrowserAudioCaptureSupported()) {
    throw new Error(
      'Microphone capture is not available in this browser. Paste or type a ramble transcript below instead.',
    )
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
    .find(type => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(type)) ?? ''

  const recorder = preferredMime
    ? new MediaRecorder(stream, { mimeType: preferredMime })
    : new MediaRecorder(stream)
  const chunks: BlobPart[] = []
  let stopped = false

  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) chunks.push(event.data)
  }

  const releaseTracks = () => {
    for (const track of stream.getTracks()) track.stop()
  }

  recorder.start(250)

  return {
    mimeType: recorder.mimeType || preferredMime || 'audio/webm',
    stop: () =>
      new Promise<Blob>((resolve, reject) => {
        if (stopped) {
          resolve(new Blob(chunks, { type: recorder.mimeType || preferredMime || 'audio/webm' }))
          return
        }
        stopped = true
        recorder.onerror = () => {
          releaseTracks()
          reject(new Error('Audio recording failed.'))
        }
        recorder.onstop = () => {
          releaseTracks()
          resolve(new Blob(chunks, { type: recorder.mimeType || preferredMime || 'audio/webm' }))
        }
        if (recorder.state !== 'inactive') recorder.stop()
        else {
          releaseTracks()
          resolve(new Blob(chunks, { type: recorder.mimeType || preferredMime || 'audio/webm' }))
        }
      }),
    cancel: () => {
      stopped = true
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop()
        } catch {
          // ignore
        }
      }
      releaseTracks()
    },
  }
}

export interface RambleCandidate {
  id: string
  rawSegment: string
  parsed: ParsedNlpTask
  confidence: number
}

const FILLER_PREFIX_RE =
  /^(?:(?:okay|ok|alright|so|well|um|uh|hey|basically|anyway|actually|first|second|third|next|then|also|plus|finally|lastly|and|oh)\b[\s,:-]*)+/i

const ACTION_OPENER_RE =
  /^(?:(?:we\s+need\s+to|i\s+need\s+to|need\s+to|we\s+should|i\s+should|don'?t\s+forget\s+to|remember\s+to|make\s+sure\s+to|please|gotta|got\s+to|let'?s)\s+)+/i

const NOISE_ONLY_RE = /^(?:okay|ok|um|uh|yeah|yes|no|thanks|thank you|alright|done|that'?s it|that'?s all|nothing else)\.?$/i

/**
 * Splits a spoken brain-dump / ramble transcript into clean candidate tasks
 * and parses each segment with the deterministic NLP task parser.
 */
export function splitRambleTranscript(
  transcript: string,
  now: Date = new Date(),
): RambleCandidate[] {
  const normalized = transcript.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []

  // First split by explicit lines / bullets / numbered lists
  const rawLines = normalized
    .split(/\n+/)
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)

  // Then split each line on sentence boundaries, semicolons, and spoken transition cues
  const transitionRe =
    /(?:[.!?]+\s+|\s*;\s+|,?\s+(?:and\s+also|oh\s+and|and\s+then|and\s+don'?t\s+forget(?:\s+to)?|don'?t\s+forget(?:\s+to)?|also\s+(?:we\s+need\s+to|i\s+need\s+to|remember\s+to)?|plus\s+(?:we\s+need\s+to|i\s+need\s+to)?|after\s+that|next\s+we\s+need\s+to|then\s+we\s+need\s+to|remember\s+to)\s+)/gi

  const rawSegments: string[] = []
  for (const line of rawLines) {
    const parts = line
      .split(transitionRe)
      .map(part => part.trim())
      .filter(Boolean)
    rawSegments.push(...parts)
  }

  const candidates: RambleCandidate[] = []
  for (const segment of rawSegments) {
    const cleanedSegment = segment
      .replace(FILLER_PREFIX_RE, '')
      .replace(ACTION_OPENER_RE, '')
      .replace(/^[,\s;:-]+|[.\s,;:-]+$/g, '')
      .trim()

    if (cleanedSegment.length < 3 || NOISE_ONLY_RE.test(cleanedSegment)) continue

    const parsedRaw = parseNlpTask(cleanedSegment, now)
    if (!parsedRaw.title || parsedRaw.title.length < 2 || NOISE_ONLY_RE.test(parsedRaw.title)) continue

    // Capitalize first alphabetic char of the cleaned title (after leading date/time tokens are stripped)
    const normalizedTitle =
      /^[a-z]/.test(parsedRaw.title)
        ? parsedRaw.title[0].toUpperCase() + parsedRaw.title.slice(1)
        : parsedRaw.title
    const parsed: ParsedNlpTask =
      normalizedTitle === parsedRaw.title ? parsedRaw : { ...parsedRaw, title: normalizedTitle }

    // Confidence heuristic: base 0.78 + boost for structured NLP tokens & clear verb length
    const tokenBoost = Math.min(0.18, parsed.tokens.length * 0.05)
    const lengthBoost = parsed.title.split(/\s+/).length >= 3 ? 0.04 : 0
    const confidence = Number(Math.min(0.98, 0.76 + tokenBoost + lengthBoost).toFixed(2))

    candidates.push({
      id: createId('ramble'),
      rawSegment: segment,
      parsed,
      confidence,
    })
  }

  return candidates
}

export const SAMPLE_RAMBLE_TRANSCRIPT =
  "Okay so tomorrow 3pm call Sarah about the Q4 grant budget #finance !high @alex 30m. Also we need to review the lab safety checklist by Friday #ops 45m, and don't forget to draft the keynote slides next Monday @maya #press 2h."
