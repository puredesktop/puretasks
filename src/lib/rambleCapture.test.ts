import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_WHISPER_ENDPOINT,
  RambleLoopbackError,
  SAMPLE_RAMBLE_TRANSCRIPT,
  assertLoopbackEndpoint,
  isLoopbackEndpoint,
  splitRambleTranscript,
  transcribeRambleAudio,
} from './rambleCapture'

const NOW = new Date(2026, 11, 2, 10, 0, 0)

describe('rambleCapture loopback guard', () => {
  it('permits loopback endpoints on 127.0.0.1, localhost, and [::1]', () => {
    expect(isLoopbackEndpoint(DEFAULT_WHISPER_ENDPOINT)).toBe(true)
    expect(isLoopbackEndpoint('http://localhost:11434/v1/audio/transcriptions')).toBe(true)
    expect(isLoopbackEndpoint('http://[::1]:8178/inference')).toBe(true)
    expect(isLoopbackEndpoint('https://127.0.0.1:8443/whisper')).toBe(true)
  })

  it('strictly blocks remote hosts, LAN IPs, credentials, and non-http protocols', () => {
    const blocked = [
      'https://api.openai.com/v1/audio/transcriptions',
      'http://192.168.1.42:8178/inference',
      'http://0.0.0.0:8178/inference',
      'http://localhost.evil.com/inference',
      'http://user:pass@127.0.0.1:8178/inference',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'not-a-url',
    ]
    for (const url of blocked) {
      expect(isLoopbackEndpoint(url)).toBe(false)
      expect(() => assertLoopbackEndpoint(url)).toThrow(RambleLoopbackError)
    }
  })

  it('refuses non-loopback endpoints and HTTP redirects in transcribeRambleAudio', async () => {
    const blob = new Blob(['fake-audio'], { type: 'audio/webm' })
    const fetchSpy = vi.fn()

    await expect(
      transcribeRambleAudio(blob, {
        endpoint: 'https://api.openai.com/v1/audio/transcriptions',
        fetchImpl: fetchSpy as unknown as typeof fetch,
      }),
    ).rejects.toThrow(RambleLoopbackError)
    expect(fetchSpy).not.toHaveBeenCalled()

    const redirectFetch = vi.fn(async () => ({
      status: 302,
      ok: false,
      headers: new Headers(),
      text: async () => '',
    }))
    await expect(
      transcribeRambleAudio(blob, {
        endpoint: DEFAULT_WHISPER_ENDPOINT,
        fetchImpl: redirectFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(RambleLoopbackError)
  })

  it('sends FormData with redirect:error to loopback Whisper and parses JSON text', async () => {
    const blob = new Blob(['audio-bytes'], { type: 'audio/webm' })
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.redirect).toBe('error')
      expect(init?.method).toBe('POST')
      expect(init?.body).toBeInstanceOf(FormData)
      return {
        status: 200,
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ text: '  Call Sarah tomorrow 3pm #sales !high  ' }),
      } as unknown as Response
    })

    const result = await transcribeRambleAudio(blob, {
      endpoint: DEFAULT_WHISPER_ENDPOINT,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })
    expect(result.text).toBe('Call Sarah tomorrow 3pm #sales !high')
    expect(result.endpoint).toBe(DEFAULT_WHISPER_ENDPOINT)
  })
})

describe('splitRambleTranscript', () => {
  it('splits a spoken brain-dump paragraph into structured NLP task candidates', () => {
    const candidates = splitRambleTranscript(SAMPLE_RAMBLE_TRANSCRIPT, NOW)
    expect(candidates).toHaveLength(3)

    expect(candidates[0].parsed).toMatchObject({
      title: 'Call Sarah about the Q4 grant budget',
      dueDate: '2026-12-03',
      dueTime: '15:00',
      priority: 'high',
      assignee: 'alex',
      labels: ['finance'],
      estimateMinutes: 30,
    })
    expect(candidates[1].parsed).toMatchObject({
      title: 'Review the lab safety checklist',
      dueDate: '2026-12-04',
      labels: ['ops'],
      estimateMinutes: 45,
    })
    expect(candidates[2].parsed).toMatchObject({
      title: 'Draft the keynote slides',
      dueDate: '2026-12-07',
      assignee: 'maya',
      labels: ['press'],
      estimateMinutes: 120,
    })
  })

  it('handles bulleted / numbered lists and skips filler-only noise', () => {
    const transcript = `
      - Send invoice tomorrow #billing 15m
      2. Um, okay
      3. Remember to book flight next Friday #travel
      That's it.
    `
    const candidates = splitRambleTranscript(transcript, NOW)
    expect(candidates).toHaveLength(2)
    expect(candidates[0].parsed.title).toBe('Send invoice')
    expect(candidates[1].parsed.title).toBe('Book flight')
    expect(candidates[1].parsed.labels).toEqual(['travel'])
  })
})
