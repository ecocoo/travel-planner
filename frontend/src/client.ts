import { useEffect, useRef, useState } from 'react'
import type { components } from './api'
export type S = components['schemas']
export type User = S['UserProfile']
export type Trip = S['TripDetail']
export type Place = S['PlaceSummary']
export type Guide = S['GuideProfile']
export type Plan = S['RoutePreview']
export type Route = S['AuthorRouteDetail']
export const key = 'travel-planner:session:v2'
type Session = { kind: 'guest' | 'user'; token: string }
export function session(): Session | null {
  const value = localStorage.getItem(key)
  return value ? JSON.parse(value) : null
}
export function signIn(auth: S['AuthSession']) {
  localStorage.setItem(key, JSON.stringify({ kind: 'user', token: auth.access_token }))
}
export function clear() {
  localStorage.removeItem(key)
}
export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function explain(status: number, detail: unknown) {
  const text = typeof detail === 'string' ? detail : ''
  if (/already registered/i.test(text)) return 'Этот email уже используется. Войдите в аккаунт.'
  if (/invalid email or password/i.test(text)) return 'Неверная почта или пароль.'
  if (/pin(ned)? (stop|visit)|pinned/i.test(text))
    return 'Закреплённые места не помещаются. Измените длительность дня или снимите закрепление.'
  if (status === 401) return 'Сессия завершилась. Войдите ещё раз.'
  if (status === 403) return 'Недостаточно прав для этого действия.'
  if (status === 404) return 'Страница недоступна. Возможно, запись удалена или снята с публикации.'
  if (status === 409)
    return 'Данные изменились в другом окне. Проверьте свои правки и загрузите актуальную версию.'
  if (status === 422 && Array.isArray(detail))
    return detail.map((e) => [e.loc?.slice(1).join(' → '), e.msg].filter(Boolean).join(' — ')).join('. ')
  if (status >= 500) return 'Сервис временно недоступен. Попробуйте ещё раз.'
  return text || 'Не удалось выполнить запрос. Проверьте введённые данные.'
}
export const enc = encodeURIComponent
export function query(data: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(data))
    if (v !== undefined && String(v).trim()) params.set(k, String(v).trim())
  return params.size ? '?' + params : ''
}
let creating: Promise<void> | undefined
async function owner() {
  if (session()) return
  creating ??= api<S['GuestSession']>('/guest-sessions', 'POST')
    .then((data) => {
      if (!session())
        localStorage.setItem(key, JSON.stringify({ kind: 'guest', token: data.access_token }))
    })
    .finally(() => {
      creating = undefined
    })
  return creating
}
export async function api<T = void>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const trips =
    /^\/trips(?:[/?]|$)/.test(path) ||
    path.endsWith('/copy') ||
    path.endsWith('/adapt') ||
    path === '/route-plans'
  if (trips) await owner()
  const secured =
    trips || /^\/(author-routes|guides\/me|auth\/(me|logout|claim-guest-trips))(?:[/?]|$)/.test(path)
  const token = secured ? session()?.token : undefined
  const res = await fetch('/api/v1' + path, {
    method,
    signal,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  }).catch((error) => {
    if (signal?.aborted) throw error
    throw new Failure(0, 'Не удалось связаться с сервером. Проверьте подключение.')
  })
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail
    if (res.status === 401 && token && session()?.token === token) {
      clear()
      window.dispatchEvent(new Event('session-end'))
    }
    throw new Failure(res.status, explain(res.status, detail))
  }
  if (res.status === 204) return undefined as T
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw new Failure(0, 'Проверьте настройку прокси /api.')
  return res.json()
}
export async function list<T>(path: string, signal?: AbortSignal) {
  let rows: T[] = []
  while (true) {
    const page = await api<{ items: T[]; total: number }>(
      path + (path.includes('?') ? '&' : '?') + 'limit=100&offset=' + rows.length,
      'GET',
      undefined,
      signal,
    )
    rows = rows.concat(page.items)
    if (!page.items.length || rows.length >= page.total) return rows
  }
}
export function useLoad<T>(path: string, load?: (signal: AbortSignal) => Promise<T>) {
  const [state, set] = useState<{ path: string; data?: T; error?: Failure }>({ path: '' })
  const [n, tick] = useState(0)
  const loader = useRef(load)
  loader.current = load
  useEffect(() => {
    if (!path) return
    const c = new AbortController()
    const pending = loader.current ? loader.current(c.signal) : api<T>(path, 'GET', undefined, c.signal)
    pending
      .then((data) => {
        if (!c.signal.aborted) set({ path, data })
      })
      .catch((error) => {
        if (!c.signal.aborted) set({ path, error })
      })
    return () => c.abort()
  }, [path, n])
  return {
    ...(state.path === path ? state : {}),
    retry: () => {
      set({ path: '' })
      tick((n) => n + 1)
    },
  }
}
export function useAction() {
  const [error, setError] = useState<Error>(),
    [busy, set] = useState(false),
    lock = useRef(false)
  async function run(fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    set(true)
    setError(undefined)
    try {
      await fn()
    } catch (err) {
      setError(err as Error)
    } finally {
      lock.current = false
      set(false)
    }
  }
  return { error, busy, run, dismiss: () => setError(undefined) }
}
