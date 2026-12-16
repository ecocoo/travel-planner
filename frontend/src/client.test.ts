import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { api, list, query, session, signIn, type S } from './client'
const fetcher = vi.fn()
beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  })
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => {
  fetcher.mockReset()
  vi.unstubAllGlobals()
})
describe('FastAPI client', () => {
  it('creates one guest for parallel calls, including the first plan', async () => {
    fetcher.mockImplementation((url: string) =>
      Promise.resolve(Response.json(url.endsWith('guest-sessions') ? { access_token: 'guest' } : {})),
    )
    await Promise.all([
      api('/route-plans', 'POST', {}),
      api('/trips'),
      api('/route-templates/demo/adapt', 'POST', {}),
    ])
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/guest-sessions',
      '/api/v1/route-plans',
      '/api/v1/trips',
      '/api/v1/route-templates/demo/adapt',
    ])
    for (const [, init] of fetcher.mock.calls.slice(1))
      expect(init.headers.Authorization).toBe('Bearer guest')
  })
  it('keeps bearer credentials off public catalog calls', async () => {
    signIn({ access_token: 'account' } as S['AuthSession'])
    fetcher.mockImplementation(() => Promise.resolve(Response.json({})))
    await api('/places')
    await api('/published-routes')
    await api('/guides/me')
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBeUndefined()
    expect(fetcher.mock.calls[1][1].headers.Authorization).toBeUndefined()
    expect(fetcher.mock.calls[2][1].headers.Authorization).toBe('Bearer account')
  })
  it('logs in without persisting form values', () => {
    signIn({
      access_token: 'token',
      user: { name: 'Traveler', email: 'alice@example.org' },
    } as S['AuthSession'])
    expect(session()).toEqual({ kind: 'user', token: 'token' })
  })
  it('handles a response with no body', async () => {
    fetcher.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(api('/auth/logout', 'POST')).resolves.toBeUndefined()
  })
  it('preserves conflicts for the editor', async () => {
    fetcher.mockResolvedValue(Response.json({ detail: 'Concurrent change' }, { status: 409 }))
    await expect(api('/guides/me', 'PUT', { expected_revision: 2 })).rejects.toMatchObject({
      status: 409,
    })
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ expected_revision: 2 })
  })
  it('does not send an empty search term or drop zero', () => {
    expect(query({ q: '  ', min_lon: 0, city_id: 'kazan', limit: undefined })).toBe(
      '?min_lon=0&city_id=kazan',
    )
  })
  it('follows page offsets', async () => {
    fetcher
      .mockResolvedValueOnce(Response.json({ total: 2, items: [1] }))
      .mockResolvedValueOnce(Response.json({ total: 2, items: [2] }))
    expect(await list('/places?city_id=kazan')).toEqual([1, 2])
    expect(fetcher.mock.calls[1][0]).toMatch(/&offset=1$/)
  })
})
