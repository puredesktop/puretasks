import { describe, expect, it } from 'vitest'
import {
  formatEstimateMinutes,
  hasNlpMetadata,
  parseNlpTask,
  parsedTaskToUpdatePatch,
} from './nlpTaskParser'

// Fixed anchor: Wednesday 2026-12-02 10:00 local time
const NOW = new Date(2026, 11, 2, 10, 0, 0)

describe('nlpTaskParser', () => {
  it('parses a full natural-language task string into structured metadata', () => {
    const parsed = parseNlpTask('Call Sarah tomorrow 3pm #sales !high @alex 30m', NOW)
    expect(parsed.title).toBe('Call Sarah')
    expect(parsed.dueDate).toBe('2026-12-03')
    expect(parsed.dueTime).toBe('15:00')
    expect(parsed.dueAt).toBe('2026-12-03T15:00')
    expect(parsed.labels).toEqual(['sales'])
    expect(parsed.priority).toBe('high')
    expect(parsed.rawPriority).toBe('high')
    expect(parsed.assignee).toBe('alex')
    expect(parsed.estimateMinutes).toBe(30)
    expect(parsed.estimateHours).toBe(0.5)
    expect(parsed.tokens.length).toBe(6)
    expect(hasNlpMetadata(parsed)).toBe(true)
  })

  it('handles relative dates: today, tomorrow, in N days/weeks, and weekdays', () => {
    expect(parseNlpTask('Submit form today', NOW).dueDate).toBe('2026-12-02')
    expect(parseNlpTask('Follow up in 3 days', NOW).dueDate).toBe('2026-12-05')
    expect(parseNlpTask('Review sprint in 2 weeks', NOW).dueDate).toBe('2026-12-16')
    // Dec 2 2026 is Wednesday -> Friday is Dec 4, next Monday is Dec 7, next Wed is Dec 9
    expect(parseNlpTask('Ship notes by Friday', NOW)).toMatchObject({
      title: 'Ship notes',
      dueDate: '2026-12-04',
    })
    expect(parseNlpTask('Kickoff next mon', NOW)).toMatchObject({
      title: 'Kickoff',
      dueDate: '2026-12-07',
    })
    expect(parseNlpTask('Sync next wednesday', NOW).dueDate).toBe('2026-12-09')
  })

  it('handles explicit ISO, Month-Day, Day-Month, and slash dates', () => {
    expect(parseNlpTask('Audit budget 2026-12-20', NOW)).toMatchObject({
      title: 'Audit budget',
      dueDate: '2026-12-20',
    })
    expect(parseNlpTask('Submit grant by Dec 15', NOW)).toMatchObject({
      title: 'Submit grant',
      dueDate: '2026-12-15',
    })
    expect(parseNlpTask('Keynote 18 Dec 2026', NOW)).toMatchObject({
      title: 'Keynote',
      dueDate: '2026-12-18',
    })
    // Jan 10 is before Dec 2 -> rolls over to 2027
    expect(parseNlpTask('Annual review Jan 10', NOW).dueDate).toBe('2027-01-10')
    expect(parseNlpTask('Check filings 12/22', NOW).dueDate).toBe('2026-12-22')
  })

  it('handles 12h, 24h, noon, and midnight times', () => {
    expect(parseNlpTask('Demo tomorrow at 14:30', NOW)).toMatchObject({
      title: 'Demo',
      dueDate: '2026-12-03',
      dueTime: '14:30',
      dueAt: '2026-12-03T14:30',
    })
    expect(parseNlpTask('Lunch sync tomorrow noon', NOW)).toMatchObject({
      title: 'Lunch sync',
      dueDate: '2026-12-03',
      dueTime: '12:00',
    })
    expect(parseNlpTask('Release window 12am', NOW).dueTime).toBe('00:00')
    expect(parseNlpTask('Standup at 9:15am', NOW).dueTime).toBe('09:15')
  })

  it('supports bang priorities and p1..p4 shortcuts', () => {
    expect(parseNlpTask('Fix outage !urgent', NOW)).toMatchObject({
      title: 'Fix outage',
      priority: 'high',
      rawPriority: 'urgent',
    })
    expect(parseNlpTask('Incident triage p1', NOW)).toMatchObject({
      priority: 'high',
      rawPriority: 'urgent',
    })
    expect(parseNlpTask('Polish docs p4', NOW)).toMatchObject({
      priority: 'low',
      rawPriority: 'low',
    })
    expect(parseNlpTask('Routine update !med', NOW)).toMatchObject({
      priority: 'normal',
      rawPriority: 'normal',
    })

    const patch = parsedTaskToUpdatePatch(parseNlpTask('Hotfix p1 #infra', NOW))
    expect(patch.priority).toBe('high')
    expect(patch.labels).toEqual(['infra', 'urgent'])
  })

  it('parses quoted assignees, multiple tags, compound durations, and recurrence', () => {
    const parsed = parseNlpTask(
      'Weekly budget sync @"Sarah Chen" #finance #ops #Finance 1h30m every week',
      NOW,
    )
    expect(parsed.title).toBe('Weekly budget sync')
    expect(parsed.assignee).toBe('Sarah Chen')
    expect(parsed.labels).toEqual(['finance', 'ops'])
    expect(parsed.estimateMinutes).toBe(90)
    expect(parsed.estimateHours).toBe(1.5)
    expect(parsed.repeat).toBe('weekly')
    expect(formatEstimateMinutes(90)).toBe('1.5h')
    expect(formatEstimateMinutes(45)).toBe('45m')
    expect(formatEstimateMinutes(135)).toBe('2h 15m')
  })

  it('does not misparse emails or URL anchors as assignees or tags', () => {
    const parsed = parseNlpTask('Email sarah@acme.com about https://example.com/docs#section', NOW)
    expect(parsed.assignee).toBeUndefined()
    expect(parsed.labels).toEqual([])
    expect(parsed.title).toBe('Email sarah@acme.com about https://example.com/docs#section')
    expect(hasNlpMetadata(parsed)).toBe(false)
  })

  it('leaves plain task titles and bare 3-letter words like Sun completely untouched', () => {
    const parsed = parseNlpTask('Buy paint', NOW)
    expect(parsed.title).toBe('Buy paint')
    expect(parsed.dueDate).toBeUndefined()
    expect(parsed.priority).toBeUndefined()
    expect(parsed.assignee).toBeUndefined()
    expect(parsed.labels).toEqual([])
    expect(parsed.tokens).toEqual([])
    expect(hasNlpMetadata(parsed)).toBe(false)

    const sunGlare = parseNlpTask('Fix Sun glare', NOW)
    expect(sunGlare.title).toBe('Fix Sun glare')
    expect(sunGlare.dueDate).toBeUndefined()
    expect(hasNlpMetadata(sunGlare)).toBe(false)
  })
})
