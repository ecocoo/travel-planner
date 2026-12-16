import { useState } from 'react'
import { EllipsisVertical, ChevronUp, ChevronDown, GripVertical } from 'lucide-react'
import { useNames } from '../store'
import { type S, useLoad } from '../client'
import { date, count } from '../model'
import { fromPlace, point, replaceStop, type Stop } from '../itinerary'
import { Empty, Modal, Notice, Confirm } from './Common'
import { Picker } from './Picker'
import { MapView } from './Map'
type Props = {
  value: Stop[][]
  city: string
  dates?: string[]
  change?: (d: Stop[][]) => void
  author?: boolean
  rebuild?: () => void
  estimate?: boolean
  initial?: number
}
export function Itinerary({
  value,
  city,
  dates,
  change,
  author,
  rebuild,
  estimate,
  initial = 0,
}: Props) {
  const { category } = useNames()
  const [index, day] = useState(initial),
    [selected, select] = useState(-1),
    [mode, open] = useState(''),
    [drag, start] = useState(-1),
    [map, show] = useState(false)
  const i = Math.min(index, value.length - 1),
    list = value[i] ?? [],
    current = list[selected]
  function close() {
    open('')
  }
  function update(d: Stop[]) {
    change?.(value.map((a, j) => (j === i ? d : a)))
    close()
  }
  function replace(k: number, s?: Stop) {
    const d = list.slice()
    d.splice(k, 1, ...(s ? [s] : []))
    update(d)
    select(s ? k : -1)
  }
  function move(a: number, b: number) {
    if (a === b || a < 0) return
    const d = list.slice()
    d.splice(b, 0, ...d.splice(a, 1))
    update(d)
    select(b)
  }
  function switchDay(j: number) {
    day(j)
    select(-1)
    close()
  }
  const total = list.reduce(
    (n, s) =>
      n +
      (s.plan?.planned_duration_minutes ?? s.duration_minutes ?? 0) +
      (s.plan?.walking_from_previous?.duration_minutes || 0),
    0,
  )
  const distance = list.reduce((n, s) => n + (s.plan?.walking_from_previous?.distance_meters || 0), 0)
  const tabs = (
    <div className="actions tabs">
      {value.map((_, j) => (
        <button key={j} className="chip" aria-pressed={i === j} onClick={() => switchDay(j)}>
          День {j + 1}
          {dates?.[j] ? ' / ' + date(dates[j]) : ''}
        </button>
      ))}
      {author && (
        <button
          className="link"
          disabled={value.length >= 366}
          onClick={() => {
            change?.([...value, []])
            switchDay(value.length)
          }}
        >
          + День
        </button>
      )}
    </div>
  )
  const controls = (
    <div className="actions equal">
      <button className="outline" onClick={() => open('add')}>
        {author ? 'Добавить место из каталога' : 'Добавить место'}
      </button>
      {author && (
        <button className="outline" onClick={() => open('custom')}>
          Добавить свою точку на карте
        </button>
      )}
      {rebuild && (
        <button className="outline tint" onClick={rebuild}>
          Перестроить программу
        </button>
      )}
    </div>
  )
  const geo = (
    <div className="stack geo">
      <MapView
        points={list}
        active={selected}
        select={(k) => {
          select(k)
          open(change ? 'edit' : 'info')
        }}
      />
      {estimate && <Notice>Переходы рассчитаны приблизительно</Notice>}
    </div>
  )
  return (
    <div className={'itinerary ' + (author ? 'constructor' : dates ? 'personal' : 'readonly')}>
      {!author && (
        <div className="mobile actions equal">
          <button className={map ? 'outline' : ''} onClick={() => show(false)}>
            Программа
          </button>
          <button className={!map ? 'outline' : ''} onClick={() => show(true)}>
            Карта
          </button>
        </div>
      )}
      <div className={'grid itinerary-grid ' + (map ? 'map-only' : 'list-only')}>
        <div className="stack">
          {tabs}
          {author && (
            <>
              {geo}
              {controls}
            </>
          )}
          {dates && (
            <p>
              {count(list.length, ['место', 'места', 'мест'])}
              {total > 0 && ' / ' + total + ' мин'}
              {distance > 0 && ' / пешком ' + (distance / 1000).toFixed(1) + ' км'}
            </p>
          )}
          <div className="visits">
            {!list.length && <Empty title="День пока пустой">Добавьте первое место в программу.</Empty>}
            {list.map((s, k) => {
              const p = s.plan,
                walk = p?.walking_from_previous,
                n = p?.planned_duration_minutes ?? s.duration_minutes
              return (
                <div
                  key={s.id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    move(drag, k)
                    start(-1)
                  }}
                >
                  {walk && (
                    <small className="leg">
                      Переход · {walk.duration_minutes} мин / {walk.distance_meters} м
                    </small>
                  )}
                  <article
                    className={'visit panel ' + (selected === k ? 'focus' : '')}
                    onMouseEnter={() => {
                      if (!mode) select(k)
                    }}
                  >
                    <span className="number">{k + 1}</span>
                    <div className="visit-text">
                      <button
                        className="stop-title"
                        onClick={() => {
                          select(k)
                          open(change ? 'edit' : 'info')
                        }}
                      >
                        {s.name}
                      </button>
                      <small>
                        {p && p.start_time.slice(0, 5) + '–' + p.end_time.slice(0, 5) + ' / '}
                        {n ? n + ' мин' : 'Время уточняется'}
                        {s.category ? ' / ' + category(s.category) : !s.place_id ? ' / Своя точка' : ''}
                      </small>
                      {p && p.hours_status !== 'listed_hours' && <small>Уточните расписание</small>}
                      {p?.needs_booking && <small>Проверьте бронирование</small>}
                      {s.description && <p>{s.description}</p>}
                      {s.recommendations && (
                        <small className="purple">Совет автора · {s.recommendations}</small>
                      )}
                      {s.notes && <p>Моя заметка · {s.notes}</p>}
                      {change && !author && (
                        <button
                          className="link"
                          aria-pressed={s.pinned}
                          onClick={() => replace(k, { ...s, pinned: !s.pinned })}
                        >
                          {s.pinned ? 'Закреплено · Открепить' : 'Сохранить при перестроении'}
                        </button>
                      )}
                    </div>
                    <div className="tools">
                      {change && (
                        <span
                          draggable
                          title="Перетащить"
                          onDragStart={(e) => {
                            start(k)
                            e.dataTransfer.setData('text/plain', s.id)
                          }}
                          onDragEnd={() => start(-1)}
                        >
                          <GripVertical size={16} />
                        </span>
                      )}
                      <button
                        className="icon"
                        aria-label={'Действия · ' + s.name}
                        onClick={() => {
                          select(k)
                          open(change ? 'edit' : 'info')
                        }}
                      >
                        <EllipsisVertical size={19} />
                      </button>
                    </div>
                  </article>
                </div>
              )
            })}
          </div>
          {change && !author && controls}
          {author && value.length > 1 && (
            <Confirm
              title="Удалить день?"
              label="Удалить день"
              action={() => {
                change?.(value.filter((_, k) => k !== i))
                switchDay(Math.max(0, i - 1))
              }}
            >
              Остановки этого дня будут удалены.
            </Confirm>
          )}
        </div>
        {!author && geo}
      </div>
      {(mode === 'add' || mode === 'replace') && (
        <Picker
          city={city}
          replace={mode === 'replace'}
          close={close}
          choose={(p) =>
            mode === 'replace'
              ? replace(selected, replaceStop(current, p))
              : replace(list.length, fromPlace(p))
          }
        />
      )}
      {mode === 'info' && current && (
        <Modal title={current.name} close={close}>
          <p>{current.description || current.recommendations || 'Подробности посещения уточняются.'}</p>
          {current.place_id && (
            <a
              href={'#/places/' + encodeURIComponent(current.place_id)}
              target="_blank"
              rel="noreferrer"
              className="link"
            >
              Открыть карточку места
            </a>
          )}
        </Modal>
      )}
      {(mode === 'custom' || (mode === 'edit' && current)) && (
        <StopForm
          city={city}
          author={author}
          initial={mode === 'custom' ? undefined : current}
          close={close}
          save={(s) => replace(mode === 'custom' ? list.length : selected, s)}
        >
          {mode === 'edit' && (
            <>
              <div className="actions">
                {selected > 0 && (
                  <button className="outline" onClick={() => move(selected, selected - 1)}>
                    <ChevronUp />
                    Выше
                  </button>
                )}
                {selected + 1 < list.length && (
                  <button className="outline" onClick={() => move(selected, selected + 1)}>
                    <ChevronDown />
                    Ниже
                  </button>
                )}
                {!current.pinned && (
                  <button className="outline" onClick={() => open('replace')}>
                    Заменить место
                  </button>
                )}
              </div>
              {value.length > 1 && (
                <label>
                  Перенести в другой день
                  <select
                    value={i}
                    onChange={(e) => {
                      const target = +e.target.value
                      change?.(
                        value.map((d, j) =>
                          j === target
                            ? [...d, current]
                            : j === i
                              ? d.filter((_, k) => k !== selected)
                              : d,
                        ),
                      )
                      switchDay(target)
                    }}
                  >
                    {value.map((_, j) => (
                      <option value={j} key={j}>
                        День {j + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!current.pinned && (
                <Confirm
                  title="Убрать место из дня?"
                  label="Убрать из дня"
                  className="link danger"
                  action={() => replace(selected)}
                >
                  Место исчезнет из программы вместе с заметкой.
                </Confirm>
              )}
            </>
          )}
        </StopForm>
      )}
    </div>
  )
}
function StopForm({
  initial,
  author,
  city,
  close,
  save,
  children,
}: {
  initial?: Stop
  author?: boolean
  city: string
  close: () => void
  save: (s: Stop) => void
  children: React.ReactNode
}) {
  const custom = !initial?.place_id
  const [lat, a] = useState(String(initial?.lat ?? '')),
    [lon, b] = useState(String(initial?.lon ?? ''))
  const center = useLoad<S['MapPage']>(
    custom ? '/places/map?city_id=' + encodeURIComponent(city) + '&limit=1' : '',
  ).data?.items[0]
  return (
    <Modal title={initial?.name || 'Своя точка'} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget),
            v = (k: string) => String(fd.get(k) || '').trim()
          save({
            ...initial,
            id: initial?.id ?? crypto.randomUUID(),
            name: custom ? v('name') : initial!.name,
            ...(custom ? { lat: +lat, lon: +lon } : {}),
            duration_minutes: +v('duration'),
            visit_mode: v('mode') as S['VisitMode'],
            ...(author
              ? { description: v('description'), recommendations: v('advice') }
              : { notes: v('notes') }),
          })
        }}
      >
        {custom && (
          <>
            <label>
              Название точки
              <input
                required
                pattern=".*\S.*"
                name="name"
                maxLength={200}
                defaultValue={initial?.name}
              />
            </label>
            <small>Нажмите на карту или укажите координаты точки.</small>
            <MapView
              pick={(x, y) => {
                a(String(x))
                b(String(y))
              }}
              center={center && point(center)}
              points={lat && lon ? [{ name: 'Точка', lat: +lat, lon: +lon }] : []}
            />
            <div className="two">
              <label>
                Широта
                <input
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  required
                  value={lat}
                  onChange={(e) => a(e.target.value)}
                />
              </label>
              <label>
                Долгота
                <input
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  required
                  value={lon}
                  onChange={(e) => b(e.target.value)}
                />
              </label>
            </div>
          </>
        )}
        {author ? (
          <>
            <label>
              Авторское описание
              <textarea name="description" maxLength={4000} defaultValue={initial?.description} />
            </label>
            <label>
              Рекомендации
              <textarea name="advice" maxLength={2000} defaultValue={initial?.recommendations} />
            </label>
          </>
        ) : (
          <label>
            Личная заметка
            <textarea name="notes" maxLength={2000} defaultValue={initial?.notes} />
          </label>
        )}
        <div className="two">
          <label>
            Длительность, мин
            <input
              name="duration"
              type="number"
              min={1}
              max={1440}
              required
              defaultValue={initial?.duration_minutes ?? initial?.plan?.planned_duration_minutes ?? 45}
            />
          </label>
          <label>
            Режим посещения
            <select name="mode" defaultValue={initial?.visit_mode || 'mixed'}>
              <option value="mixed">Смешанный</option>
              <option value="outdoor">На улице</option>
              <option value="indoor">В помещении</option>
              <option value="exterior">Осмотр снаружи</option>
              <option value="scheduled">По расписанию</option>
            </select>
          </label>
        </div>
        <button>{author ? 'Сохранить точку' : 'Готово'}</button>
      </form>
      {children}
    </Modal>
  )
}
