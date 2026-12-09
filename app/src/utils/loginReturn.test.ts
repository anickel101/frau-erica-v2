import { describe, expect, it } from 'vitest'
import { loginHref, safeReturnPath } from './loginReturn'

describe('loginHref', () => {
  it('carries the page, query and all', () => {
    expect(loginHref('/family/13?about=19&photo=3006')).toBe(
      '/login?next=%2Ffamily%2F13%3Fabout%3D19%26photo%3D3006',
    )
  })
  it('needs nothing for the home page', () => {
    expect(loginHref('/')).toBe('/login')
  })
})

describe('safeReturnPath', () => {
  it('returns to a page on this site', () => {
    expect(safeReturnPath('/family/13?about=19&photo=3006')).toBe(
      '/family/13?about=19&photo=3006',
    )
  })
  it.each([
    null,
    '',
    'family/13',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example',
    '/login',
    '/login?next=%2F',
  ])('goes home for %j', (next) => {
    expect(safeReturnPath(next)).toBe('/')
  })
})
