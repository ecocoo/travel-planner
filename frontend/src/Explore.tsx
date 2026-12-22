import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { api, list, query, enc, useAction, useLoad, type S, type Trip, type Place } from './client'
import { useNames, usePlanner } from './store'
import { addDays, count, days, date, homeCity, period, safeUrl, stops, today } from './model'
import { fromPlace, point, program, serialize, tripDays } from './itinerary'
import {
  Empty,
  ErrorBox,
  Loading,
  Modal,
  Notice,
  Cover,
  DateField,
  CitySelect,
  Heading,
  Avatar,
} from './ui/Common'
import { MapView, type Bounds } from './ui/Map'
import { Itinerary } from './ui/Itinerary'
import { useSearch } from './ui/Picker'
function Destination({ city, set }: { city: string; set: (id: string) => void }) {
  return (
    <label className="destination">
      Направление
      <CitySelect value={city} change={set} />
    </label>
  )
}
export function Places() {
  const [params, change] = useSearchParams(),
    { categories } = usePlanner(),
    names = useNames()
  const id = params.get('city') || homeCity
  const [q, set] = useState(''),
    [kind, filter] = useState(''),
    [bounds, area] = useState<Bounds>(),
    [size, limit] = useState(3),
    [selected, select] = useState(-1),
    [map, show] = useState(false),
    [place, add] = useState<Place>()
  const search = useSearch(q)
  const path = '/places' + query({ city_id: id, q: search, category_id: kind, ...bounds })
  const state = useLoad(path, (s) => list<Place>(path, s))
  const items = state.data?.slice(0, size) ?? []
  const lead =
    id === 'yekaterinburg'
      ? 'Екатеринбурга'
      : id === 'kazan'
        ? 'Казани'
        : id === 'saint-petersburg'
          ? 'Санкт-Петербурга'
          : '· ' + names.city(id)
  function reset() {
    set('')
    area(undefined)
    filter('')
    limit(3)
    select(-1)
  }
  return (
    <>
      <Heading
        lead="Места"
        accent={lead}
        sub="Найдите места, которые станут частью вашего путешествия."
      />
      <div className="mobile equal actions">
        <button className={map ? 'outline' : ''} onClick={() => show(false)}>
          Список
        </button>
        <button className={!map ? 'outline' : ''} onClick={() => show(true)}>
          Карта
        </button>
      </div>
      <div className={'grid explore ' + (map ? 'map-only' : 'list-only')}>
        <div>
          <div className="filters actions">
            <label className="search">
              <Search size={19} />
              <input
                aria-label="Поиск места"
                type="search"
                placeholder="Поиск места"
                maxLength={200}
                value={q}
                onChange={(e) => {
                  set(e.target.value)
                  limit(3)
                  select(-1)
                }}
              />
            </label>
            <Destination
              city={id}
              set={(city) => {
                change({ city })
                reset()
              }}
            />
            <select
              aria-label="Категория"
              className="filter"
              value={kind}
              onChange={(e) => {
                filter(e.target.value)
                limit(3)
                select(-1)
              }}
            >
              <option value="">Категория</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {bounds && (
              <button className="link" onClick={() => area(undefined)}>
                Весь город
              </button>
            )}
          </div>
          {!state.data ? (
            <Loading state={state} />
          ) : !items.length ? (
            <Empty title="Пока ничего не найдено">
              <button onClick={reset}>Сбросить фильтры</button>
            </Empty>
          ) : (
            <div className="stack">
              <small>Найдено {count(state.data.length, ['место', 'места', 'мест'])}</small>
              {items.map((p, i) => (
                <article
                  className={'panel place ' + (selected === i ? 'focus' : '')}
                  onMouseEnter={() => select(i)}
                  key={p.id}
                >
                  <Cover i={i} />
                  <div>
                    <Link to={'/places/' + enc(p.id)}>
                      <h3>{p.name}</h3>
                    </Link>
                    <small>
                      {p.categories.map(names.category).slice(0, 1)}
                      {p.address && ' / ' + p.address}
                    </small>
                    <Link className="link" to={'/places/' + enc(p.id)}>
                      Подробнее
                    </Link>
                  </div>
                  <button onClick={() => add(p)}>Добавить в поездку</button>
                </article>
              ))}
              {state.data.length > size && (
                <button className="outline" onClick={() => limit(size + 6)}>
                  Показать еще
                </button>
              )}
              <small>© OpenStreetMap contributors</small>
            </div>
          )}
        </div>
        <aside className="geo stack">
          {state.data && (
            <MapView
              points={items.map(point)}
              select={select}
              active={selected}
              area={(b) => {
                area(b)
                limit(12)
                select(-1)
              }}
            />
          )}
          {items[selected] && (
            <Link className="link" to={'/places/' + enc(items[selected].id)}>
              {items[selected].name} · Подробнее
            </Link>
          )}
          {bounds && (
            <button className="link" onClick={() => area(undefined)}>
              Искать по всему городу
            </button>
          )}
        </aside>
      </div>
      {place && <Add place={place} close={() => add(undefined)} />}
    </>
  )
}
function Add({ place, close }: { place: Place; close: () => void }) {
  const state = useLoad('trips', (s) => list<S['TripSummary']>('/trips', s)),
    a = useAction(),
    nav = useNavigate(),
    { city } = useNames()
  const [id, select] = useState(''),
    [day, set] = useState(0),
    [start, from] = useState(today()),
    [end, to] = useState(today())
  const choices = state.data?.filter((t) => t.city_id === place.city_id)
  const trip = choices?.find((t) => t.id === id)
  return (
    <Modal title="Добавить в поездку" close={close}>
      <h3>{place.name}</h3>
      {!choices ? (
        <Loading state={state} />
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            a.run(async () => {
              let current: Trip
              if (id) current = await api<Trip>('/trips/' + id)
              else {
                current = await api<Trip>('/trips', 'POST', {
                  city_id: place.city_id,
                  start_date: start,
                  end_date: end,
                  title: city(place.city_id),
                })
                select(current.id)
                state.retry()
              }
              const days = tripDays(current)
              if (!days[day]) throw Error('Дата поездки изменилась. Выберите день заново.')
              if (days[day].some((s) => s.place_id === place.id))
                throw Error('Место уже есть в этом дне.')
              days[day].push(fromPlace(place))
              await api('/trips/' + current.id + '/itinerary', 'PUT', {
                expected_revision: current.revision,
                days: serialize(days),
              })
              nav('/trips/' + current.id + '?day=' + day)
            })
          }}
        >
          <label>
            Поездка
            <select
              value={id}
              onChange={(e) => {
                select(e.target.value)
                set(0)
              }}
            >
              <option value="">Новая поездка</option>
              {choices.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.title} · {period(t.start_date, t.end_date)}
                </option>
              ))}
            </select>
          </label>
          {trip ? (
            <label>
              День
              <select value={day} onChange={(e) => set(+e.target.value)}>
                {Array.from(
                  {
                    length:
                      Math.round((Date.parse(trip.end_date) - Date.parse(trip.start_date)) / 86400000) +
                      1,
                  },
                  (_, i) => (
                    <option key={i} value={i}>
                      День {i + 1} · {date(addDays(trip.start_date, i))}
                    </option>
                  ),
                )}
              </select>
            </label>
          ) : (
            <div className="two">
              <label>
                Начало
                <input
                  type="date"
                  required
                  value={start}
                  onChange={(e) => {
                    from(e.target.value)
                    if (end < e.target.value) to(e.target.value)
                  }}
                />
              </label>
              <label>
                Окончание
                <input
                  required
                  type="date"
                  min={start}
                  value={end}
                  onChange={(e) => to(e.target.value)}
                />
              </label>
            </div>
          )}
          <ErrorBox error={a.error} />
          <button disabled={a.busy}>Добавить</button>
        </form>
      )}
    </Modal>
  )
}
function WeeklyHours({ hours }: { hours: unknown }) {
  if (!hours || typeof hours !== 'object') return <>сведения уточняются</>
  const weekdays = { mon: 'Пн', tue: 'Вт', wed: 'Ср', thu: 'Чт', fri: 'Пт', sat: 'Сб', sun: 'Вс' }
  return (
    <details>
      <summary>Посмотреть расписание</summary>
      {Object.entries(weekdays).map(([key, label]) => {
        const slots = (hours as Record<string, unknown>)[key]
        const times = Array.isArray(slots)
          ? slots.flatMap((s) =>
              typeof s?.opens === 'string' && typeof s.closes === 'string'
                ? [s.opens + '–' + s.closes]
                : [],
            )
          : []
        return (
          <div key={key}>
            {label} ·{' '}
            {times.join(', ') || (Array.isArray(slots) && slots.length === 0 ? 'закрыто' : 'уточняется')}
          </div>
        )
      })}
      <small>Проверьте изменения на дату посещения.</small>
    </details>
  )
}
export function PlaceDetail() {
  const { id } = useParams(),
    state = useLoad<S['PlaceDetail']>('/places/' + enc(id!)),
    [open, show] = useState(false),
    { city, category } = useNames()
  const p = state.data
  if (!p) return <Loading state={state} />
  const url = safeUrl(p.official_url) || safeUrl(p.detail_url) || safeUrl(String(p.sources[0]?.url))
  const price = p.admission?.price_rub
  const hours = p.opening_hours?.weekly
  return (
    <>
      <Heading
        lead={p.name}
        parent="Места"
        back={'/places?city=' + enc(p.city_id)}
        sub={[city(p.city_id), p.address].filter(Boolean).join(' · ')}
      />
      <div className="grid detail">
        <div className="stack">
          <Cover />
          <section className="panel stack">
            <h2>Перед посещением</h2>
            <div className="facts">
              <div>
                Часы работы · <WeeklyHours hours={hours} />
              </div>
              Сезонность ·{' '}
              {Array.isArray(p.seasonality?.months)
                ? p.seasonality.months.join(', ')
                : 'уточните перед визитом'}
              <br />
              Вход · {typeof price === 'number' ? price + ' ₽' : 'уточните стоимость'}
              {p.admission?.booking_required ? ' · нужно бронирование' : ''}
              <br />
              {p.checked_on && 'Дата проверки · ' + date(p.checked_on, true)}
            </div>
            <hr />
            {url && (
              <a className="link" target="_blank" rel="noreferrer" href={url}>
                {p.official_url ? 'Официальный сайт' : 'Источник сведений'}
              </a>
            )}
          </section>
        </div>
        <aside className="stack">
          <section className="panel stack">
            <div className="actions">
              {p.categories.map((c) => (
                <span className="badge" key={c}>
                  {category(c)}
                </span>
              ))}
            </div>
            <h2>{p.name}</h2>
            <p>{p.description || 'Сведения уточняются'}</p>
            <small>
              Ориентир посещения ·{' '}
              {p.visit_duration?.minutes ? String(p.visit_duration.minutes) + ' мин' : 'уточняется'}
            </small>
            <button onClick={() => show(true)}>Добавить в поездку</button>
          </section>
          <MapView points={[point(p)]} />
        </aside>
      </div>
      {open && <Add place={p} close={() => show(false)} />}
    </>
  )
}
type Summary = S['PublishedRouteSummary'] | S['RouteTemplateSummary']
export function RouteCard({ route: r, i }: { route: Summary; i: number }) {
  const pub = 'author_id' in r
  return (
    <Link className="card route" to={(pub ? '/routes/' : '/templates/') + enc(r.id)}>
      <Cover i={i} url={pub ? r.cover_url : null} />
      <span className={'badge float ' + (pub ? 'green' : '')}>
        {pub ? 'От гида' : r.route_ready ? 'Шаблон' : 'Требует проверки'}
      </span>
      <div className="stack">
        <h3>{pub ? r.title : r.name}</h3>
        <small>
          {pub
            ? r.author_name
            : 'Шаблон сервиса' + (!r.route_ready ? ' / сведения требуют проверки' : '')}
        </small>
        <span className="badge">
          {days(r.days_count)}
          {!pub && ' / ' + stops(r.stops_count)}
        </span>
        <span className="btn outline">Посмотреть маршрут</span>
      </div>
    </Link>
  )
}
export function Catalog() {
  const [params, change] = useSearchParams(),
    id = params.get('city') || homeCity,
    [kind, set] = useState(''),
    { city } = useNames()
  const path = query({ city_id: id })
  const pub = useLoad('p' + path, (s) =>
      list<S['PublishedRouteSummary']>('/published-routes' + path, s),
    ),
    templates = useLoad('t' + path, (s) => list<S['RouteTemplateSummary']>('/route-templates' + path, s))
  const items = [
    ...(kind === 'templates' ? [] : pub.data || []),
    ...(kind === 'guides' ? [] : templates.data || []),
  ]
  return (
    <>
      <Heading
        lead="Найдите"
        accent="свой маршрут"
        sub="Готовые идеи для путешествия. Скопируйте программу и измените под себя"
      />
      <div className="actions">
        <Destination city={id} set={(city) => change({ city })} />
        <select
          className="filter"
          aria-label="Фильтр"
          value={kind}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">Фильтр</option>
          <option value="guides">От гида</option>
          <option value="templates">Шаблоны сервиса</option>
        </select>
      </div>
      <h2 className="section-title">
        Маршруты {id === homeCity ? 'по Екатеринбургу' : '· ' + city(id)}
      </h2>
      <ErrorBox error={pub.error} retry={pub.retry} />
      <ErrorBox error={templates.error} retry={templates.retry} />
      {items.length ? (
        <div className="cards">
          {items.map((r, i) => (
            <RouteCard key={r.id} route={r} i={i} />
          ))}
        </div>
      ) : pub.data && templates.data ? (
        <Empty title="Маршрутов пока нет">В этом направлении есть места для своей поездки.</Empty>
      ) : null}
      <div className="row bottom">
        <div>
          <h3>Не нашли подходящий маршрут?</h3>
          <p>Создайте программу по своим интересам и датам.</p>
        </div>
        <Link className="btn" to={'/city/' + id}>
          Составить свою поездку
        </Link>
      </div>
    </>
  )
}
export function RouteDetail({ template = false }: { template?: boolean }) {
  const { id } = useParams(),
    path = (template ? '/route-templates/' : '/published-routes/') + enc(id!),
    nav = useNavigate(),
    act = useAction()
  const state = useLoad<S['PublishedRouteDetail'] | S['RouteTemplateDetail']>(path)
  const [start, from] = useState(today()),
    { category } = useNames(),
    { user } = usePlanner()
  const r = state.data
  const guide = useLoad<S['GuideProfile']>(r && 'author_id' in r ? '/guides/' + enc(r.author_id) : '')
  if (!r)
    return state.error?.status === 404 ? (
      <Empty title="Маршрут недоступен">
        <Link className="btn" to="/routes">
          Вернуться к каталогу
        </Link>
      </Empty>
    ) : (
      <Loading state={state} />
    )
  const pub = 'author_id' in r,
    name = pub ? r.title : r.name,
    words = name.split(' '),
    items = program(r)
  return (
    <>
      <Heading
        lead={words[0]}
        accent={words.slice(1).join(' ')}
        parent="Маршруты"
        back={'/routes?city=' + r.city_id}
        sub={[
          days(r.days_count),
          stops(items.flat().length),
          pub ? r.category_ids.map(category).join(', ') : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      />
      <div className="grid route-head">
        <section className="panel stack">
          <span className={'badge ' + (pub ? 'green' : '')}>
            {pub ? 'Авторский маршрут · версия ' + r.version : 'Шаблон сервиса'}
          </span>
          <h2>{name}</h2>
          <p>{r.description}</p>
          {!pub && !r.route_ready && <Notice>Сведения требуют проверки</Notice>}
        </section>
        <div className="panel stack">
          {pub ? (
            <Link className="actions" to={'/author/' + r.author_id}>
              <Avatar key={r.author_id} name={r.author_name} url={guide.data?.photo_url} big={false} />
              <div>
                <h3>{r.author_name}</h3>
                <small className="purple">Местный гид · профиль автора</small>
              </div>
            </Link>
          ) : (
            <Link className="link" to={'/city/' + r.city_id + '?template=' + enc(r.id)}>
              Подстроить под меня
            </Link>
          )}
          {pub && user?.id === r.author_id && (
            <Link className="link" to={'/edit/' + r.id}>
              Редактировать
            </Link>
          )}
          <div className="actions equal">
            <DateField label="Начало поездки" value={start} set={from} />
            <button
              disabled={!start || act.busy}
              onClick={() =>
                act.run(async () => {
                  const t = await api<Trip>(path + '/copy', 'POST', {
                    start_date: start,
                    ...(pub ? { version: r.version } : {}),
                  })
                  nav('/trips/' + t.id)
                })
              }
            >
              Добавить в мою поездку
            </button>
          </div>
          <ErrorBox error={act.error} />
        </div>
      </div>
      <Itinerary value={items} city={r.city_id} />
    </>
  )
}
