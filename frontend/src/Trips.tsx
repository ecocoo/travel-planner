import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { EllipsisVertical } from 'lucide-react'
import { api, list, enc, useAction, useLoad, type Trip, type S } from './client'
import { useNames, usePlanner } from './store'
import { today, countDays, days, period } from './model'
import { serialize, tripDays, type Stop } from './itinerary'
import { Itinerary } from './ui/Itinerary'
import { Heading, ErrorBox, Loading, Cover, Empty, Notice, Modal, Confirm } from './ui/Common'
export function TripList() {
  const state = useLoad('trips', (signal) => list<S['TripSummary']>('/trips', signal))
  const [filter, set] = useState(''),
    [selected, select] = useState<S['TripSummary']>()
  const { user, notify } = usePlanner(),
    act = useAction()
  const rows = state.data?.filter(
    (t) => !filter || (filter === 'past' ? t.end_date < today() : t.end_date >= today()),
  )
  return (
    <>
      <Heading
        lead="Мои"
        accent="поездки"
        sub="Все ваши планы — в одном месте. Продолжите с того, на чём остановились."
      >
        <Link className="btn" to="/">
          Создать поездку
        </Link>
      </Heading>
      <select
        aria-label="Период"
        className="filter"
        value={filter}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">Фильтр</option>
        <option value="future">Предстоящие</option>
        <option value="past">Прошедшие</option>
      </select>
      <ErrorBox error={act.error} />
      {!rows ? (
        <Loading state={state} />
      ) : !rows.length ? (
        <Empty title={filter ? 'Нет поездок за этот период' : 'Здесь будут ваши поездки'}>
          <Link className="btn" to="/">
            Создать поездку
          </Link>
        </Empty>
      ) : (
        <div className="cards trips">
          {rows.map((t, i) => (
            <article key={t.id} className="card">
              <Cover i={i} />
              <div className="stack">
                <h3>{t.title}</h3>
                <small>
                  {period(t.start_date, t.end_date)} / {days(countDays(t.start_date, t.end_date))}
                </small>
                <span className="badge green">Сохранено</span>
                <div className="row">
                  <Link className="btn outline" to={'/trips/' + t.id}>
                    Открыть поездку
                  </Link>
                  <button
                    aria-label={'Действия · ' + t.title}
                    className="outline"
                    onClick={() => select(t)}
                  >
                    <EllipsisVertical />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {!user && (
        <Link to="/login?next=/trips">
          <Notice>
            Планируете без входа? Поездки доступны в этом браузере. Войдите, чтобы перенести их в аккаунт
          </Notice>
        </Link>
      )}
      {selected && (
        <Modal title={selected.title} close={() => select(undefined)}>
          <Link className="btn" to={'/trips/' + selected.id + '?edit=1'}>
            Изменить название и даты
          </Link>
          <Confirm
            title="Удалить поездку?"
            label="Удалить поездку"
            action={() => {
              select(undefined)
              act.run(async () => {
                await api('/trips/' + selected.id + '?expected_revision=' + selected.revision, 'DELETE')
                notify('Поездка удалена')
                state.retry()
              })
            }}
          >
            Все дни и заметки поездки будут удалены.
          </Confirm>
        </Modal>
      )}
    </>
  )
}
export function TripEditor() {
  const { id } = useParams(),
    state = useLoad<Trip>('/trips/' + enc(id!))
  return state.data ? <TripForm initial={state.data} /> : <Loading state={state} />
}
function TripForm({ initial }: { initial: Trip }) {
  const [trip, set] = useState(initial),
    [value, update] = useState<Stop[][]>(() => tripDays(initial)),
    [dirty, mark] = useState(false),
    [edit, show] = useState(location.hash.endsWith('?edit=1'))
  const { user, notify } = usePlanner(),
    { city } = useNames(),
    act = useAction(),
    meta = useAction(),
    nav = useNavigate()
  const path = '/trips/' + trip.id
  async function save() {
    if (!dirty) {
      notify('Поездка сохранена')
      return trip
    }
    const next = await api<Trip>(path + '/itinerary', 'PUT', {
      expected_revision: trip.revision,
      days: serialize(value),
    } satisfies S['ItineraryUpdate'])
    set(next)
    update(tripDays(next))
    mark(false)
    notify('Поездка сохранена')
    return next
  }
  const stale = trip.plan_status === 'stale' || (dirty && !!trip.saved_plan)
  return (
    <>
      <Heading
        back="/trips"
        parent="Мои поездки"
        lead={trip.title}
        sub={
          <>
            {period(trip.start_date, trip.end_date)} ·{' '}
            <button className="link muted" onClick={() => show(true)}>
              Изменить название и даты
            </button>
          </>
        }
      >
        <button
          disabled={act.busy}
          onClick={() =>
            act.run(async () => {
              await save()
            })
          }
        >
          Сохранить поездку
        </button>
      </Heading>
      <ErrorBox error={act.error} />
      {dirty && <Notice>Есть несохранённые изменения</Notice>}
      {stale && (
        <Notice>Требуется пересчёт. Перестройте программу, чтобы обновить время посещения.</Notice>
      )}
      {trip.source_author_route && (
        <p>
          Маршрут гида · {trip.source_author_route.author_name} · версия{' '}
          {trip.source_author_route.version}
        </p>
      )}
      {trip.source_template && <p>Шаблон сервиса · {trip.source_template.name}</p>}
      <fieldset disabled={act.busy}>
        <Itinerary
          initial={Math.max(0, Number(new URLSearchParams(location.hash.split('?')[1]).get('day')) || 0)}
          city={trip.city_id}
          dates={trip.days.map((d) => d.date)}
          value={value}
          estimate={!stale && trip.saved_plan?.result.routing_source === 'estimate'}
          change={(d) => {
            update(d.map((day) => day.map((s) => ({ ...s, plan: undefined }))))
            mark(true)
          }}
          rebuild={
            value.length > 14
              ? undefined
              : () =>
                  act.run(async () => {
                    if (dirty) await save()
                    nav('/city/' + trip.city_id + '?trip=' + trip.id)
                  })
          }
        />
      </fieldset>
      {!user && (
        <button
          className="link"
          onClick={() =>
            act.run(async () => {
              if (dirty) await save()
              nav('/login?next=' + enc(path))
            })
          }
        >
          Сохранить в аккаунт
        </button>
      )}
      {edit && (
        <Modal title="Изменить поездку" close={() => show(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              meta.run(async () => {
                const title = String(fd.get('title')).trim(),
                  start_date = String(fd.get('start')),
                  end_date = String(fd.get('end')),
                  n = countDays(start_date, end_date)
                if (!title || n < 1 || n > 366)
                  throw Error('Введите название и выберите от 1 до 366 дней.')
                if (value.slice(n).some((d) => d.length))
                  throw Error('Сначала перенесите или уберите места из последних дней.')
                const current = dirty ? await save() : trip
                const next = await api<Trip>(path, 'PATCH', {
                  title,
                  start_date,
                  end_date,
                  expected_revision: current.revision,
                } satisfies S['TripUpdate'])
                set(next)
                update(tripDays(next))
                show(false)
                notify('Поездка обновлена')
              })
            }}
          >
            <p>{city(trip.city_id)}</p>
            <label>
              Название
              <input name="title" required maxLength={200} defaultValue={trip.title} />
            </label>
            <div className="two">
              <label>
                Начало
                <input type="date" name="start" required defaultValue={trip.start_date} />
              </label>
              <label>
                Окончание
                <input type="date" name="end" required defaultValue={trip.end_date} />
              </label>
            </div>
            <ErrorBox error={meta.error} />
            <button disabled={meta.busy}>Сохранить</button>
          </form>
        </Modal>
      )}
    </>
  )
}
