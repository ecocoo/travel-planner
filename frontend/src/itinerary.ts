import type { S, Plan, Trip, Place } from './client'
export type Point = { name: string; lat?: number | null; lon?: number | null }
export type Stop = Point & {
  id: string
  place_id?: string | null
  duration_minutes?: number | null
  visit_mode?: S['VisitMode'] | null
  description?: string
  recommendations?: string
  notes?: string
  pinned?: boolean
  category?: string
  plan?: S['PlannedStop']
}
export const point = (p: Place | S['MapMarker']) => ({
  name: p.name,
  lat: p.location?.latitude,
  lon: p.location?.longitude,
})
export const fromPlace = (p: Place): Stop => ({
  ...point(p),
  id: crypto.randomUUID(),
  place_id: p.id,
  category: p.categories[0],
})
type Source = S['TripStop'] | S['AuthorStop'] | S['RouteTemplateStop'] | S['PlannedStop']
export function fromStop(s: Source): Stop {
  const base = 'place' in s ? s.place : null
  const plan = 'start_time' in s ? s : undefined
  return {
    id: 'id' in s && s.id ? s.id : crypto.randomUUID(),
    place_id: s.place_id,
    name: base?.name || ('name' in s ? s.name : '') || s.place_id || 'Своя точка',
    lat: base?.location?.latitude ?? ('latitude' in s ? s.latitude : null),
    lon: base?.location?.longitude ?? ('longitude' in s ? s.longitude : null),
    category: base?.categories[0],
    visit_mode: s.visit_mode,
    duration_minutes: s.duration_minutes,
    description: 'description' in s ? s.description : '',
    recommendations: 'recommendations' in s ? s.recommendations : '',
    notes: 'notes' in s ? s.notes : '',
    pinned: 'pinned' in s ? s.pinned : false,
    plan,
  }
}
export const program = (data: { days: { stops: Source[] }[] }) =>
  data.days.map((d) => d.stops.map(fromStop))
export function tripDays(trip: Trip): Stop[][] {
  const saved = trip.saved_plan
  const calc = new Map(
    (saved?.status === 'current' ? saved.result.days : []).flatMap((d) =>
      d.stops.map((s) => [s.id, s] as const),
    ),
  )
  return program(trip).map((d) => d.map((s) => ({ ...s, plan: calc.get(s.id) })))
}
export function serialize(days: Stop[][], author = false) {
  return days.map((d, i) => ({
    day_number: i + 1,
    stops: d.map((s) => ({
      id: s.id,
      ...(s.place_id ? { place_id: s.place_id } : { name: s.name, latitude: s.lat, longitude: s.lon }),
      description: s.description || '',
      recommendations: s.recommendations || '',
      duration_minutes: s.duration_minutes,
      visit_mode: s.visit_mode,
      ...(author ? {} : { notes: s.notes || '', pinned: !!s.pinned }),
    })),
  }))
}
export function savePlan(trip: Trip, plan: Plan): S['TripPlanSave'] {
  if (plan.trip_id && plan.trip_id !== trip.id) throw Error('Программа относится к другой поездке.')
  return { expected_revision: plan.expected_revision ?? trip.revision, plan }
}
export function replaceStop(old: Stop, p: Place): Stop {
  return {
    ...fromPlace(p),
    id: old.id,
    notes: old.notes,
    pinned: old.pinned,
    duration_minutes: old.duration_minutes,
    description: '',
    recommendations: '',
  }
}
