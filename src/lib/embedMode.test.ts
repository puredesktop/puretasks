// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { applyEmbedMobileAttribute, isEmbedMobile } from './embedMode'

describe('isEmbedMobile', () => {
  it.each([
    ['?embed=mobile', true],
    ['?embed=mobile=1', true],
    ['?embed=1&mobile=1', true],
    ['?mobile=1&embed=1', true],
    ['?embed=1', false],
    ['?mobile=1', false],
    ['?embed=desktop', false],
    ['', false],
  ])('%s → %s', (search, expected) => {
    expect(isEmbedMobile(search)).toBe(expected)
    expect(isEmbedMobile(new URLSearchParams(search))).toBe(expected)
  })
})

describe('applyEmbedMobileAttribute', () => {
  afterEach(() => document.documentElement.removeAttribute('data-embed'))

  it('marks the document and the given root when the URL asks for the mobile embed', () => {
    const root = document.createElement('div')
    expect(applyEmbedMobileAttribute('?embed=mobile', root)).toBe(true)
    expect(document.documentElement.getAttribute('data-embed')).toBe('mobile')
    expect(root.getAttribute('data-embed')).toBe('mobile')
  })

  it('clears a stale mark when the URL no longer asks for it', () => {
    document.documentElement.setAttribute('data-embed', 'mobile')
    expect(applyEmbedMobileAttribute('?embed=1')).toBe(false)
    expect(document.documentElement.hasAttribute('data-embed')).toBe(false)
  })
})
