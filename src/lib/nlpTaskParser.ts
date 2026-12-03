import type { TaskPriority, TaskRepeat } from '../types'

export type NlpTokenKind =
  | 'dueDate'
  | 'dueTime'
  | 'tag'
  | 'priority'
  | 'assignee'
  | 'estimate'
  | 'repeat'

export interface NlpToken {
  kind: NlpTokenKind
  raw: string
  value: string
  start: number
  end: number
}

export type NlpPriority = 'low' | 'normal' | 'high' | 'urgent'

export interface ParsedNlpTask {
  raw: string
  title: string
  dueDate?: string
  dueTime?: string
  /** Combined ISO-like due date string compatible with SuiteTask.dueAt (`YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`). */
  dueAt?: string
  labels: string[]
  priority?: TaskPriority
  rawPriority?: NlpPriority
  assignee?: string
  estimateMinutes?: number
  estimateHours?: number
  repeat?: TaskRepeat
  tokens: NlpToken[]
}

const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
}

const MONTHS: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function startOfDay(date: Date): Date {
  const out = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  return out
}

function addDays(date: Date, days: number): Date {
  const out = startOfDay(date)
  out.setDate(out.getDate() + days)
  return out
}

function addMonths(date: Date, months: number): Date {
  const out = startOfDay(date)
  const targetDay = out.getDate()
  out.setDate(1)
  out.setMonth(out.getMonth() + months)
  const maxDay = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate()
  out.setDate(Math.min(targetDay, maxDay))
  return out
}

function resolveWeekday(now: Date, targetDay: number, explicitNext: boolean): Date {
  const today = startOfDay(now)
  const current = today.getDay()
  let delta = (targetDay - current + 7) % 7
  if (delta === 0) delta = 7
  if (explicitNext && delta < 7) {
    // "next <weekday>" — if today is e.g. Tue and user says "next mon", delta is 6 (already next week).
    // If today is Mon and user says "next fri", delta is 4 (this Friday) vs 11; keep upcoming occurrence
    // when explicitNext is used unless it's today (delta === 7).
  }
  return addDays(today, delta)
}

function isValidCalendarDate(year: number, monthIndex: number, day: number): boolean {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return false
  const check = new Date(year, monthIndex, day)
  return (
    check.getFullYear() === year &&
    check.getMonth() === monthIndex &&
    check.getDate() === day
  )
}

function resolveMonthDay(now: Date, monthIndex: number, day: number, explicitYear?: number): string | undefined {
  const today = startOfDay(now)
  const year = explicitYear ?? today.getFullYear()
  if (!isValidCalendarDate(year, monthIndex, day)) return undefined
  const candidate = new Date(year, monthIndex, day)
  if (!explicitYear && candidate < today) {
    const nextYear = year + 1
    if (isValidCalendarDate(nextYear, monthIndex, day)) {
      return formatIsoDate(new Date(nextYear, monthIndex, day))
    }
  }
  return formatIsoDate(candidate)
}

function normalizeTime(hours: number, minutes: number, meridiem?: string): string | undefined {
  if (minutes < 0 || minutes > 59) return undefined
  let h = hours
  if (meridiem) {
    const m = meridiem.toLowerCase()
    if (h < 1 || h > 12) return undefined
    if (m === 'am') h = h === 12 ? 0 : h
    else if (m === 'pm') h = h === 12 ? 12 : h + 12
  } else if (h < 0 || h > 23) {
    return undefined
  }
  return `${pad2(h)}:${pad2(minutes)}`
}

interface SpanClaim {
  start: number
  end: number
  token: NlpToken
}

/**
 * Deterministic inline NLP task parser.
 * Parses natural-language task lines like:
 *   "Call Sarah tomorrow 3pm #sales !high @alex 30m"
 * into structured task metadata plus live token spans.
 */
export function parseNlpTask(rawInput: string, now: Date = new Date()): ParsedNlpTask {
  const raw = rawInput
  const used = new Array<boolean>(raw.length).fill(false)
  const claims: SpanClaim[] = []

  const isFree = (start: number, end: number): boolean => {
    for (let i = start; i < end; i += 1) {
      if (used[i]) return false
    }
    return true
  }

  const claim = (start: number, end: number, kind: NlpTokenKind, value: string): boolean => {
    if (start < 0 || end > raw.length || start >= end || !isFree(start, end)) return false
    for (let i = start; i < end; i += 1) used[i] = true
    claims.push({
      start,
      end,
      token: { kind, raw: raw.slice(start, end), value, start, end },
    })
    return true
  }

  // Mask URLs so `#anchor`, `@handle`, or numbers inside URLs are never misread as task tokens.
  const urlRe = /\bhttps?:\/\/\S+/gi
  for (const m of raw.matchAll(urlRe)) {
    const start = m.index ?? 0
    for (let i = start; i < start + m[0].length; i += 1) used[i] = true
  }

  // 1. Tags: `#sales`, `#q4-budget`, `#ops_check` (preceded by start or whitespace/open-paren)
  const labels: string[] = []
  const seenLabels = new Set<string>()
  const tagRe = /(^|[\s(,;])#([a-zA-Z][a-zA-Z0-9_-]{0,39})\b/g
  for (const m of raw.matchAll(tagRe)) {
    const prefixLen = m[1].length
    const start = (m.index ?? 0) + prefixLen
    const end = start + 1 + m[2].length
    const tag = m[2]
    if (claim(start, end, 'tag', tag)) {
      const lower = tag.toLowerCase()
      if (!seenLabels.has(lower)) {
        seenLabels.add(lower)
        labels.push(tag)
      }
    }
  }

  // 2. Assignee: `@"Sarah Chen"` or `@alex` (preceded by start or whitespace/open-paren; avoids emails)
  let assignee: string | undefined
  const quotedAssigneeRe = /(^|[\s(,;])@"([^"]{1,60})"/g
  for (const m of raw.matchAll(quotedAssigneeRe)) {
    if (assignee) break
    const prefixLen = m[1].length
    const start = (m.index ?? 0) + prefixLen
    const end = start + m[0].length - prefixLen
    const name = m[2].trim()
    if (name && claim(start, end, 'assignee', name)) {
      assignee = name
    }
  }
  if (!assignee) {
    const simpleAssigneeRe = /(^|[\s(,;])@([a-zA-Z][a-zA-Z0-9._-]{0,39})(?=$|[\s,.;:!?)\]])/g
    for (const m of raw.matchAll(simpleAssigneeRe)) {
      const prefixLen = m[1].length
      const start = (m.index ?? 0) + prefixLen
      const end = start + 1 + m[2].length
      const name = m[2].replace(/[._-]+$/g, '')
      if (name && claim(start, end, 'assignee', name)) {
        assignee = name
        break
      }
    }
  }

  // 3. Priority: `!urgent`, `!high`, `!med`, `!medium`, `!normal`, `!low`, or `p1`..`p4`
  let priority: TaskPriority | undefined
  let rawPriority: NlpPriority | undefined
  const bangPriorityRe = /(^|[\s(,;])!(urgent|high|med|medium|normal|low)\b/gi
  for (const m of raw.matchAll(bangPriorityRe)) {
    const prefixLen = m[1].length
    const start = (m.index ?? 0) + prefixLen
    const end = start + 1 + m[2].length
    const word = m[2].toLowerCase()
    const mappedRaw: NlpPriority =
      word === 'urgent' ? 'urgent'
      : word === 'high' ? 'high'
      : word === 'low' ? 'low'
      : 'normal'
    const mapped: TaskPriority = mappedRaw === 'urgent' ? 'high' : mappedRaw
    if (claim(start, end, 'priority', mappedRaw)) {
      priority = mapped
      rawPriority = mappedRaw
      break
    }
  }
  if (!priority) {
    const pLevelRe = /(^|[\s(,;])(p[1-4])(?=$|[\s,.;:!?)\]])/gi
    for (const m of raw.matchAll(pLevelRe)) {
      const prefixLen = m[1].length
      const start = (m.index ?? 0) + prefixLen
      const end = start + m[2].length
      const code = m[2].toLowerCase()
      const mappedRaw: NlpPriority =
        code === 'p1' ? 'urgent'
        : code === 'p2' ? 'high'
        : code === 'p3' ? 'normal'
        : 'low'
      const mapped: TaskPriority = mappedRaw === 'urgent' ? 'high' : mappedRaw
      if (claim(start, end, 'priority', mappedRaw)) {
        priority = mapped
        rawPriority = mappedRaw
        break
      }
    }
  }

  // 4. Recurrence: prefer explicit `every day/week/month` over standalone `daily/weekly/monthly`
  // so titles like "Weekly budget sync every week" keep "Weekly" in the title.
  let repeat: TaskRepeat | undefined
  const everyRepeatRe = /\bevery\s+(day|week|month)\b/gi
  for (const m of raw.matchAll(everyRepeatRe)) {
    const start = m.index ?? 0
    const end = start + m[0].length
    const word = m[1].toLowerCase()
    const mapped: TaskRepeat =
      word === 'day' ? 'daily' : word === 'week' ? 'weekly' : 'monthly'
    if (claim(start, end, 'repeat', mapped)) {
      repeat = mapped
      break
    }
  }
  if (!repeat) {
    const standaloneRepeatRe = /\b(daily|weekly|monthly)\b/gi
    for (const m of raw.matchAll(standaloneRepeatRe)) {
      const start = m.index ?? 0
      const end = start + m[0].length
      const word = m[1].toLowerCase() as TaskRepeat
      if (claim(start, end, 'repeat', word)) {
        repeat = word
        break
      }
    }
  }

  // 5. Duration / Estimate: `2h30m`, `1.5h`, `30m`, `45min`, `2hrs`
  let estimateMinutes: number | undefined
  const compoundDurRe = /(?:^|[\s(,;])(?:for\s+)?(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\s*(\d+)\s*(?:m|min|mins|minute|minutes)\b/gi
  for (const m of raw.matchAll(compoundDurRe)) {
    const full = m[0]
    const trimLead = full.length - full.trimStart().length
    const start = (m.index ?? 0) + trimLead
    const end = (m.index ?? 0) + full.length
    const mins = Math.round(Number(m[1]) * 60 + Number(m[2]))
    if (mins > 0 && mins <= 24 * 60 && claim(start, end, 'estimate', `${mins}m`)) {
      estimateMinutes = mins
      break
    }
  }
  if (estimateMinutes === undefined) {
    const simpleDurRe = /(?:^|[\s(,;])(?:for\s+)?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi
    for (const m of raw.matchAll(simpleDurRe)) {
      const full = m[0]
      const trimLead = full.length - full.trimStart().length
      const start = (m.index ?? 0) + trimLead
      const end = (m.index ?? 0) + full.length
      const amount = Number(m[1])
      const unit = m[2].toLowerCase()
      const mins = Math.round(unit.startsWith('h') ? amount * 60 : amount)
      if (mins > 0 && mins <= 24 * 60 && claim(start, end, 'estimate', `${mins}m`)) {
        estimateMinutes = mins
        break
      }
    }
  }

  // 6. Due Dates (ordered from most specific to least specific)
  let dueDate: string | undefined

  const tryClaimDate = (matchStart: number, matchEnd: number, iso: string | undefined): boolean => {
    if (!iso || dueDate) return false
    if (claim(matchStart, matchEnd, 'dueDate', iso)) {
      dueDate = iso
      return true
    }
    return false
  }

  // 6a. Explicit ISO date: (by|on|due)? 2026-12-15
  const isoDateRe = /\b(?:(?:by|on|due)\s+)?(\d{4})-(\d{2})-(\d{2})\b/gi
  for (const m of raw.matchAll(isoDateRe)) {
    const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3])
    if (isValidCalendarDate(y, mo, d)) {
      if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, `${m[1]}-${m[2]}-${m[3]}`)) break
    }
  }

  // 6b. Relative offset: (in N days|weeks|months)
  if (!dueDate) {
    const inRelRe = /\b(?:(?:by|due)\s+)?in\s+(\d{1,3})\s+(day|days|week|weeks|month|months)\b/gi
    for (const m of raw.matchAll(inRelRe)) {
      const amount = Number(m[1])
      const unit = m[2].toLowerCase()
      if (!Number.isFinite(amount) || amount < 0) continue
      const target =
        unit.startsWith('day') ? addDays(now, amount)
        : unit.startsWith('week') ? addDays(now, amount * 7)
        : addMonths(now, amount)
      if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, formatIsoDate(target))) break
    }
  }

  // 6c. Relative day words: today, tomorrow, yesterday
  if (!dueDate) {
    const relWordRe = /\b(?:(?:by|on|due)\s+)?(today|tod|tomorrow|tmr|tmrw|yesterday)\b/gi
    for (const m of raw.matchAll(relWordRe)) {
      const w = m[1].toLowerCase()
      const offset = w === 'yesterday' ? -1 : w === 'today' || w === 'tod' ? 0 : 1
      if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, formatIsoDate(addDays(now, offset)))) break
    }
  }

  // 6d. "next/this/by/on/due <weekday|abbr>" OR standalone full weekday name ("Friday", "Monday")
  // Bare 3-letter abbreviations like "Sun" in "Fix Sun glare" require a modifier/preposition to avoid false positives.
  if (!dueDate) {
    const allWeekdays = 'monday|mon|tuesday|tues|tue|wednesday|weds|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun'
    const fullWeekdays = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday'
    const qualifiedWeekdayRe = new RegExp(`\\b(?:(?:by|on|due)\\s+(?:(next|this)\\s+)?|(next|this)\\s+)(${allWeekdays})\\b`, 'gi')
    for (const m of raw.matchAll(qualifiedWeekdayRe)) {
      const modifier = (m[1] ?? m[2])?.toLowerCase()
      const dayKey = m[3].toLowerCase()
      const targetDay = WEEKDAYS[dayKey]
      if (targetDay === undefined) continue
      const resolved = resolveWeekday(now, targetDay, modifier === 'next')
      if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, formatIsoDate(resolved))) break
    }
    if (!dueDate) {
      const bareFullWeekdayRe = new RegExp(`\\b(${fullWeekdays})\\b`, 'gi')
      for (const m of raw.matchAll(bareFullWeekdayRe)) {
        const targetDay = WEEKDAYS[m[1].toLowerCase()]
        if (targetDay === undefined) continue
        const resolved = resolveWeekday(now, targetDay, false)
        if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, formatIsoDate(resolved))) break
      }
    }
  }

  // 6e. Month Day ("Dec 15", "December 15, 2026") or Day Month ("15 Dec 2026")
  if (!dueDate) {
    const monthNames = 'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec'
    const mdRe = new RegExp(`\\b(?:(?:by|on|due)\\s+)?(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?\\b`, 'gi')
    for (const m of raw.matchAll(mdRe)) {
      const monthIndex = MONTHS[m[1].toLowerCase()]
      const day = Number(m[2])
      const year = m[3] ? Number(m[3]) : undefined
      const iso = resolveMonthDay(now, monthIndex, day, year)
      if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, iso)) break
    }
  }
  if (!dueDate) {
    const monthNames = 'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec'
    const dmRe = new RegExp(`\\b(?:(?:by|on|due)\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})(?:,?\\s*(\\d{4}))?\\b`, 'gi')
    for (const m of raw.matchAll(dmRe)) {
      const day = Number(m[1])
      const monthIndex = MONTHS[m[2].toLowerCase()]
      const year = m[3] ? Number(m[3]) : undefined
      const iso = resolveMonthDay(now, monthIndex, day, year)
      if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, iso)) break
    }
  }

  // 6f. Slash numeric date: MM/DD or MM/DD/YYYY (with optional leading by/on/due)
  if (!dueDate) {
    const slashRe = /\b(?:(?:by|on|due)\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/gi
    for (const m of raw.matchAll(slashRe)) {
      const monthIndex = Number(m[1]) - 1
      const day = Number(m[2])
      let year: number | undefined
      if (m[3]) {
        const y = Number(m[3])
        year = y < 100 ? 2000 + y : y
      }
      const iso = resolveMonthDay(now, monthIndex, day, year)
      if (tryClaimDate(m.index ?? 0, (m.index ?? 0) + m[0].length, iso)) break
    }
  }

  // 7. Due Times: `3pm`, `3:30pm`, `14:30`, `noon`, `midnight`, optionally preceded by `at`
  let dueTime: string | undefined
  const noonRe = /\b(?:at\s+)?(noon|midnight)\b/gi
  for (const m of raw.matchAll(noonRe)) {
    const start = m.index ?? 0
    const end = start + m[0].length
    const val = m[1].toLowerCase() === 'noon' ? '12:00' : '00:00'
    if (claim(start, end, 'dueTime', val)) {
      dueTime = val
      break
    }
  }
  if (!dueTime) {
    const meridiemRe = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi
    for (const m of raw.matchAll(meridiemRe)) {
      const start = m.index ?? 0
      const end = start + m[0].length
      const normalized = normalizeTime(Number(m[1]), m[2] ? Number(m[2]) : 0, m[3])
      if (normalized && claim(start, end, 'dueTime', normalized)) {
        dueTime = normalized
        break
      }
    }
  }
  if (!dueTime) {
    const time24Re = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/gi
    for (const m of raw.matchAll(time24Re)) {
      const start = m.index ?? 0
      const end = start + m[0].length
      const normalized = normalizeTime(Number(m[1]), Number(m[2]))
      if (normalized && claim(start, end, 'dueTime', normalized)) {
        dueTime = normalized
        break
      }
    }
  }

  // Build cleaned title by slicing out claimed token spans (keeping URLs intact!)
  const sortedClaims = [...claims].sort((a, b) => a.start - b.start)
  let titleParts = ''
  let cursor = 0
  for (const span of sortedClaims) {
    titleParts += raw.slice(cursor, span.start)
    cursor = span.end
  }
  titleParts += raw.slice(cursor)

  const cleanedTitle = titleParts
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    // Clean dangling prepositions left at the end after removing date/time tokens
    .replace(/\s+(?:by|on|at|due|for)$/i, '')
    .trim()

  const title = cleanedTitle || raw.trim()
  const dueAt = dueDate ? (dueTime ? `${dueDate}T${dueTime}` : dueDate) : undefined
  const estimateHours =
    estimateMinutes !== undefined
      ? Math.max(0.25, Math.round((estimateMinutes / 60) * 4) / 4)
      : undefined

  return {
    raw,
    title,
    ...(dueDate ? { dueDate } : {}),
    ...(dueTime ? { dueTime } : {}),
    ...(dueAt ? { dueAt } : {}),
    labels,
    ...(priority ? { priority } : {}),
    ...(rawPriority ? { rawPriority } : {}),
    ...(assignee ? { assignee } : {}),
    ...(estimateMinutes !== undefined ? { estimateMinutes, estimateHours } : {}),
    ...(repeat ? { repeat } : {}),
    tokens: sortedClaims.map(c => c.token),
  }
}

/** True when the parsed task extracted at least one structured NLP attribute beyond the plain title. */
export function hasNlpMetadata(parsed: ParsedNlpTask): boolean {
  return (
    Boolean(parsed.dueAt) ||
    Boolean(parsed.dueTime) ||
    Boolean(parsed.priority) ||
    Boolean(parsed.assignee) ||
    parsed.labels.length > 0 ||
    parsed.estimateHours !== undefined ||
    Boolean(parsed.repeat)
  )
}

/** Format minutes as human-readable estimate chip (e.g. `30m`, `1.5h`, `2h 15m`). */
export function formatEstimateMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (m === 0) return `${h}h`
  if (m === 30) return `${h}.5h`
  return `${h}h ${m}m`
}

/** Convert a ParsedNlpTask into an updateTask patch compatible with SuiteTask. */
export function parsedTaskToUpdatePatch(parsed: ParsedNlpTask): {
  priority?: TaskPriority
  labels?: string[]
  ownerName?: string
  dueAt?: string
  estimateHours?: number
  repeat?: TaskRepeat
  notes?: string
} {
  const patch: {
    priority?: TaskPriority
    labels?: string[]
    ownerName?: string
    dueAt?: string
    estimateHours?: number
    repeat?: TaskRepeat
    notes?: string
  } = {}

  if (parsed.priority) patch.priority = parsed.priority
  const labels = [...parsed.labels]
  if (parsed.rawPriority === 'urgent' && !labels.some(l => l.toLowerCase() === 'urgent')) {
    labels.push('urgent')
  }
  if (labels.length > 0) patch.labels = labels
  if (parsed.assignee) patch.ownerName = parsed.assignee
  if (parsed.dueAt) patch.dueAt = parsed.dueAt
  if (parsed.estimateHours !== undefined) patch.estimateHours = parsed.estimateHours
  if (parsed.repeat) patch.repeat = parsed.repeat
  if (parsed.dueTime && !parsed.dueDate) {
    patch.notes = `Preferred time: ${parsed.dueTime}`
  }
  return patch
}
