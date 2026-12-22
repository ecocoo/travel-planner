import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, enc, list, useAction, useLoad, type S, type Trip, type Plan } from './client'
import { useNames, usePlanner } from './store'
import { homeCity, today, addDays, countDays, period, days } from './model'
import { program, savePlan } from './itinerary'
import { Picker } from './ui/Picker'
import { Itinerary } from './ui/Itinerary'
import { Heading, DateField, CitySelect, Cover, Empty, ErrorBox, Loading, Notice } from './ui/Common'
const featured = [homeCity, 'kazan', 'saint-petersburg']
export function Home() {
  const { cities } = usePlanner(),
    [all, show] = useState(false),
    [city, set] = useState(''),
    [start, from] = useState(''),
    [end, to] = useState(''),
    [error, invalid] = useState('')
  const nav = useNavigate()
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!city || !start || !end) return invalid('Выберите город и даты поездки')
    if (end < start || countDays(start, end) > 366) return invalid('Выберите от 1 до 366 дней')
    nav('/city/' + enc(city) + '?start=' + start + '&end=' + end)
  }
  const items = [...cities].sort(
    (a, b) => (featured.indexOf(a.id) + 1 || 4) - (featured.indexOf(b.id) + 1 || 4),
  )
  return (
    <div className="home">
      <section className="hero">
        <div>
          <strong>ПУТЕШЕСТВУЙТЕ ПО РОССИИ</strong>
          <h1>
            Откройте город
            <br />
            <em>по-своему</em>
          </h1>
          <p>
            Ваши интересы, ваш темп, ваши впечатления
            <br /> Соберите поездку, которую хочется вспомнить
          </p>
        </div>
        <Cover hero />
      </section>
      <form className="searchbox panel" onSubmit={submit} noValidate onChange={() => invalid('')}>
        <CitySelect placeholder value={city} change={set} />
        <DateField label="Начало" value={start} set={from} />
        <DateField label="Окончание" value={end} min={start} set={to} />
        <button>Спланировать поездку</button>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </form>
      <div className="row section-title">
        <h2>
          Выберите <em>свое направление</em>
        </h2>
        <button className="link" onClick={() => show(!all)}>
          {all ? 'Свернуть' : 'Все направления'}
        </button>
      </div>
      {!cities.length && <Empty title="Пока нет доступных направлений" />}
      <div className="cards">
        {items.slice(0, all ? undefined : 3).map((c, i) => (
          <Link className="card city" key={c.id} to={'/city/' + enc(c.id)}>
            <Cover i={i} />
            <div>
              <h3>{c.name}</h3>
              <small>
                {['Город с характером', 'На перекрёстке культур', 'Искусство быть в городе'][i] ||
                  'Мест в каталоге · ' + c.places_count}
              </small>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
export function PlanPage() {
  const { city } = useParams(),
    [params] = useSearchParams(),
    id = params.get('trip')
  const state = useLoad<Trip>(id ? '/trips/' + enc(id) : '')
  if (id && !state.data) return <Loading state={state} />
  return <Settings origin={state.data} initial={city!} />
}
export function PlanPreview({
  plan,
  save,
  busy,
  error,
  back,
  editing,
}: {
  plan: Plan
  save: () => void
  busy: boolean
  error?: Error
  back: () => void
  editing: boolean
}) {
  const { city } = useNames()
  const w = plan.warnings
  const path = '/places/map?city_id=' + enc(plan.city_id)
  const markers = useLoad(path, (s) => list<S['MapMarker']>(path, s))
  const byId = new Map(markers.data?.map((m) => [m.id, m.location]))
  const mapped = program(plan).map((d) =>
    d.map((s) => {
      const loc = s.place_id && byId.get(s.place_id)
      return loc ? { ...s, lat: loc.latitude, lon: loc.longitude } : s
    }),
  )
  return (
    <>
      <Heading
        lead="Программа поездки"
        accent={city(plan.city_id)}
        sub={
          <button className="link" onClick={back}>
            Вернуться к редактированию
          </button>
        }
      >
        <button disabled={busy} onClick={save}>
          {editing ? 'Применить изменения' : 'Сохранить поездку'}
        </button>
      </Heading>
      <ErrorBox error={error} />
      {!!plan.metrics.uncertain_hours && (
        <Notice>
          Уточните расписание перед посещением. Мест без подтверждённых часов работы ·{' '}
          {plan.metrics.uncertain_hours}
        </Notice>
      )}
      {!!w.empty_days.length && <Notice>Свободные дни · {w.empty_days.join(', ')}</Notice>}
      {!!(
        w.unmatched_preferred_places.length +
        w.omitted_template_places.length +
        w.unmatched_preferred_categories.length +
        w.pinned_excluded_places.length
      ) && <Notice>Не все пожелания получилось учесть. Проверьте программу перед сохранением.</Notice>}
      {!!plan.preferences.unhandled_requests?.length && (
        <Notice>Не учтено · {plan.preferences.unhandled_requests.join(', ')}</Notice>
      )}
      <ErrorBox error={markers.error} retry={markers.retry} />
      <Itinerary
        value={mapped}
        dates={plan.days.map((d) => d.date)}
        city={plan.city_id}
        estimate={plan.routing_source === 'estimate'}
      />
    </>
  )
}
function Settings({ initial, origin }: { initial: string; origin?: Trip }) {
  const { categories, cities } = usePlanner(),
    { city } = useNames(),
    [params] = useSearchParams(),
    nav = useNavigate()
  const [id, set] = useState(origin?.city_id || initial),
    template = params.get('template')
  const [start, from] = useState(origin?.start_date || params.get('start') || today()),
    [end, to] = useState(origin?.end_date || params.get('end') || addDays(today(), 1))
  const [edit, show] = useState(false),
    [free, mode] = useState(false),
    [text, write] = useState('')
  const [prefs, update] = useState<S['TravelPreferences']>(origin?.preferences ?? {})
  const [picker, pick] = useState<'preferred_places' | 'excluded_places'>(),
    [names, name] = useState<Record<string, string | null>>({})
  const [preview, result] = useState<Plan>(),
    [created, remember] = useState(origin)
  const act = useAction(),
    n = countDays(start, end)
  // A saved trip stores place IDs rather than display names.
  useEffect(() => {
    const controller = new AbortController()
    const ids = new Set([
      ...(origin?.preferences?.preferred_places ?? []),
      ...(origin?.preferences?.excluded_places ?? []),
    ])
    const rememberName = (id: string, value: string | null) => {
      if (!controller.signal.aborted)
        name((current) => (current[id] ? current : { ...current, [id]: value }))
    }
    for (const id of ids) {
      api<S['PlaceDetail']>('/places/' + enc(id), 'GET', undefined, controller.signal)
        .then((place) => rememberName(id, place.name || null))
        .catch(() => rememberName(id, null))
    }
    return () => controller.abort()
  }, [origin])
  if (!cities.some((c) => c.id === id))
    return (
      <Empty title="Направление недоступно">
        <Link to="/">Выбрать другой город</Link>
      </Empty>
    )
  const assign = (patch: Partial<S['TravelPreferences']>) => update({ ...prefs, ...patch })
  async function create() {
    if (created) return created
    const trip = await api<Trip>('/trips', 'POST', {
      title: city(id),
      city_id: id,
      start_date: start,
      end_date: end,
    } satisfies S['TripCreate'])
    remember(trip)
    return trip
  }
  function validate() {
    if (!Number.isInteger(n) || n < 1 || n > 366) throw Error('Выберите от 1 до 366 дней')
  }
  function generate(e: FormEvent) {
    e.preventDefault()
    act.run(async () => {
      validate()
      if (n > 14)
        throw Error('Подбор программы доступен до 14 дней. Длительную поездку можно составить вручную.')
      if (!free && (prefs.day_start || '09:00') >= (prefs.day_end || '19:00'))
        throw Error('Окончание дня должно быть позже начала.')
      const input = free ? { wishes: text.trim() } : { preferences: prefs }
      const dates = { start_date: start, end_date: end }
      const plan = created
        ? await api<Plan>('/trips/' + created.id + '/itinerary/rebuild', 'POST', {
            ...input,
            expected_revision: created.revision,
          } satisfies S['RebuildRouteInput'])
        : template
          ? await api<Plan>('/route-templates/' + enc(template) + '/adapt', 'POST', {
              ...input,
              ...dates,
            } satisfies S['AdaptRouteInput'])
          : await api<Plan>('/route-plans', 'POST', {
              ...input,
              ...dates,
              city_id: id,
            } satisfies S['GenerateRouteInput'])
      result(plan)
      window.scrollTo(0, 0)
    })
  }
  if (preview)
    return (
      <PlanPreview
        plan={preview}
        editing={!!origin}
        busy={act.busy}
        error={act.error}
        back={() => {
          act.dismiss()
          result(undefined)
        }}
        save={() =>
          act.run(async () => {
            const trip = await create()
            await api<Trip>('/trips/' + trip.id + '/plan', 'PUT', savePlan(trip, preview))
            nav('/trips/' + trip.id, { replace: true })
          })
        }
      />
    )
  const first = ['architecture', 'culture', 'walking', 'food']
  const active = prefs.preferred_categories ?? []
  const chips = (ids: string[]) =>
    ids.map((c) => (
      <button
        type="button"
        className="chip"
        aria-pressed={active.includes(c)}
        key={c}
        onClick={() =>
          assign({
            preferred_categories: active.includes(c) ? active.filter((v) => v !== c) : [...active, c],
          })
        }
      >
        {c === 'food' ? 'Еда' : categories.find((x) => x.id === c)?.name}
      </button>
    ))
  return (
    <>
      <Heading
        lead="Поездка"
        accent="под вас"
        crumb="Какой будет ваша поездка?"
        sub="Выберите интересы и удобный ритм — остальное соберём в программу"
      />
      <div className="grid">
        <form className="panel stack settings" id="plan" onSubmit={generate}>
          <div className="actions">
            <button type="button" className="chip" aria-pressed={!free} onClick={() => mode(false)}>
              По параметрам
            </button>
            <button type="button" className="chip" aria-pressed={free} onClick={() => mode(true)}>
              Описать пожелания
            </button>
          </div>
          {free ? (
            <label>
              Опишите пожелания
              <textarea
                placeholder="Люблю музеи и прогулки, с 10 до 17, до трёх мест в день"
                value={text}
                onChange={(e) => write(e.target.value)}
                required
                maxLength={2000}
              />
            </label>
          ) : (
            <>
              <h2>Что вам интересно?</h2>
              <div className="actions">{chips(first)}</div>
              <details>
                <summary>Другие интересы</summary>
                <div className="actions">
                  {chips(categories.map((c) => c.id).filter((k) => !first.includes(k)))}
                </div>
              </details>
              <div className="actions">
                <label>
                  Начало дня
                  <input
                    type="time"
                    value={prefs.day_start?.slice(0, 5) || ''}
                    onChange={(e) => assign({ day_start: e.target.value || undefined })}
                  />
                </label>
                <label>
                  Завершение дня
                  <input
                    type="time"
                    value={prefs.day_end?.slice(0, 5) || ''}
                    onChange={(e) => assign({ day_end: e.target.value || undefined })}
                  />
                </label>
              </div>
              <div className="actions">
                <input
                  type="number"
                  aria-label="Максимум посещений в день"
                  placeholder="Максимум посещений в день"
                  min="1"
                  max="12"
                  value={prefs.max_stops_per_day ?? ''}
                  onChange={(e) =>
                    assign({ max_stops_per_day: e.target.value ? +e.target.value : undefined })
                  }
                />
                <input
                  type="number"
                  aria-label="Пешком в день, мин"
                  placeholder="Пешком в день, мин"
                  min="0"
                  max="720"
                  value={prefs.max_walking_minutes_per_day ?? ''}
                  onChange={(e) =>
                    assign({ max_walking_minutes_per_day: e.target.value ? +e.target.value : undefined })
                  }
                />
              </div>
              <hr />
              {(['preferred_places', 'excluded_places'] as const).map((k, i) => (
                <section key={k}>
                  <h2>{i ? 'Исключённые места' : 'Места, которые хочется увидеть'}</h2>
                  <div className="actions">
                    {prefs[k]?.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className="chip"
                        title={names[p] === null ? p : undefined}
                        onClick={() => assign({ [k]: prefs[k]?.filter((v) => v !== p) })}
                      >
                        {names[p] ?? (names[p] === null ? 'Место недоступно' : 'Загрузка названия…')} ×
                      </button>
                    ))}
                    <button
                      className={'outline ' + (i ? 'danger' : 'positive')}
                      disabled={(prefs[k]?.length || 0) >= 15}
                      type="button"
                      onClick={() => pick(k)}
                    >
                      {i ? 'Исключить место' : 'Добавить место'}
                    </button>
                  </div>
                </section>
              ))}
            </>
          )}
        </form>
        <aside className="stack">
          <div className="card summary">
            <Cover />
            <div className="stack">
              <h2>{city(id)}</h2>
              {edit ? (
                <>
                  {!template && (
                    <CitySelect
                      value={id}
                      change={(v) => {
                        set(v)
                        update({})
                      }}
                    />
                  )}
                  <div className="two">
                    <label>
                      Начало
                      <input type="date" value={start} onChange={(e) => from(e.target.value)} />
                    </label>
                    <label>
                      Окончание
                      <input type="date" value={end} min={start} onChange={(e) => to(e.target.value)} />
                    </label>
                  </div>
                </>
              ) : (
                <p>{n >= 1 ? period(start, end) + ' · ' + days(n) : 'Уточните даты поездки'}</p>
              )}
              {!created && (
                <button className="link" onClick={() => show(!edit)}>
                  {edit ? 'Готово' : template ? 'Изменить даты' : 'Изменить город и даты'}
                </button>
              )}
            </div>
          </div>
          <Notice>
            {origin
              ? 'Закреплённые места останутся в выбранных днях'
              : 'Программа подстроится под ваши интересы'}
          </Notice>
          <ErrorBox error={act.error} />
          {free && act.error && (
            <button
              className="link"
              onClick={() => {
                mode(false)
                act.dismiss()
              }}
            >
              Перейти к параметрам
            </button>
          )}
          <button form="plan" disabled={act.busy}>
            {act.busy ? 'Составляем программу…' : 'Составить программу'}
          </button>
          {!created && (
            <button
              className="link"
              disabled={act.busy}
              onClick={() =>
                act.run(async () => {
                  validate()
                  const trip = await create()
                  nav('/trips/' + trip.id)
                })
              }
            >
              Составить вручную
            </button>
          )}
          {created ? (
            <Link className="link" to={'/trips/' + created.id}>
              Вернуться к поездке
            </Link>
          ) : (
            <small>
              Можно планировать без регистрации
              <br />
              Сохраните поездку в аккаунте позже
            </small>
          )}
        </aside>
      </div>
      {picker && (
        <Picker
          city={id}
          close={() => pick(undefined)}
          choose={(p) => {
            const other = picker === 'preferred_places' ? 'excluded_places' : 'preferred_places'
            name((current) => ({ ...current, [p.id]: p.name }))
            assign({
              [picker]: [...new Set([...(prefs[picker] || []), p.id])],
              [other]: prefs[other]?.filter((v) => v !== p.id),
            })
            pick(undefined)
          }}
        />
      )}
    </>
  )
}
