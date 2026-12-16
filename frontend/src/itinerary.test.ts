import { expect, it } from 'vitest'
import { replaceStop, savePlan, serialize, type Stop } from './itinerary'
import type { Place, Trip, Plan } from './client'
import { countDays, safeUrl } from './model'
const stop: Stop = {
  id: 'a',
  place_id: 'museum',
  name: 'Музей',
  lat: 12,
  lon: 24,
  pinned: true,
  notes: 'Проверить время',
  description: 'Автор',
  recommendations: 'Совет',
  duration_minutes: 37,
}
it('keeps stable IDs and never writes catalog coordinates', () => {
  const rows = serialize([[], [stop]])
  expect(rows.map((d) => d.day_number)).toEqual([1, 2])
  const s = rows[1].stops[0]
  expect(s).toMatchObject({
    id: 'a',
    place_id: 'museum',
    pinned: true,
    description: 'Автор',
    recommendations: 'Совет',
  })
  expect(s).not.toHaveProperty('name')
  expect(s).not.toHaveProperty('latitude')
})
it('sends custom coordinates and strips private fields from author stops', () => {
  const s = serialize([[{ ...stop, place_id: null }]], true)[0].stops[0]
  expect(s).toMatchObject({ name: 'Музей', latitude: 12, longitude: 24 })
  for (const k of ['notes', 'pinned', 'place_id', 'plan']) expect(s).not.toHaveProperty(k)
})
it('keeps the duration and note when replacing a stop, clears advice', () => {
  const replacement = replaceStop(stop, { id: 'park', name: 'Парк', categories: [] } as unknown as Place)
  expect(replacement).toMatchObject({
    id: 'a',
    place_id: 'park',
    duration_minutes: 37,
    notes: stop.notes,
    description: '',
    recommendations: '',
  })
})
it('respects the version that was used to generate a plan', () => {
  const t = { id: 't', revision: 4 } as Trip
  const p = { trip_id: 't', expected_revision: 3 } as Plan
  expect(savePlan(t, p)).toEqual({ expected_revision: 3, plan: p })
  expect(savePlan(t, { ...p, trip_id: null, expected_revision: null }).expected_revision).toBe(4)
  expect(() => savePlan(t, { ...p, trip_id: 'other' })).toThrow()
})
it('counts travel dates inclusively', () => expect(countDays('2028-02-28', '2028-03-01')).toBe(3))
it('allows only web links', () => {
  expect(safeUrl('javascript:void(0)')).toBe('')
  expect(safeUrl('https://example.com')).toBe('https://example.com/')
})
