import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Check, EllipsisVertical, CircleAlert } from 'lucide-react'
import { api, list, enc, useAction, useLoad, type S, type Route } from './client'
import { useNames, usePlanner } from './store'
import { date, days, homeCity, safeUrl, stops } from './model'
import { program, serialize } from './itinerary'
import { Itinerary } from './ui/Itinerary'
import {
  Empty,
  ErrorBox,
  Loading,
  Modal,
  Notice,
  Cover,
  Confirm,
  CitySelect,
  Heading,
  Multi,
} from './ui/Common'
import { ownGuide } from './Account'
type Summary = S['AuthorRouteSummary']
export function MyRoutes() {
  const state = useLoad('routes', (s) => list<Summary>('/author-routes', s)),
    a = useAction(),
    { notify } = usePlanner()
  const [kind, filter] = useState(''),
    [menu, open] = useState<Summary>()
  const rows = state.data?.filter((r) => !kind || (r.status === 'published') === (kind === 'published'))
  function remove(r: Summary, unpublish: boolean) {
    open(undefined)
    a.run(async () => {
      if (unpublish)
        await api('/author-routes/' + r.id + '/unpublish', 'POST', { expected_revision: r.revision })
      else await api('/author-routes/' + r.id + '?expected_revision=' + r.revision, 'DELETE')
      notify(unpublish ? 'Маршрут снят с публикации' : 'Маршрут удалён')
      state.retry()
    })
  }
  return (
    <>
      <Heading
        lead="Мои"
        accent="маршруты"
        sub="Создавайте, редактируйте и делитесь своим взглядом на город."
      >
        <Link className="btn" to="/edit/new">
          Создать маршрут
        </Link>
      </Heading>
      <select
        aria-label="Статус"
        className="filter"
        value={kind}
        onChange={(e) => filter(e.target.value)}
      >
        <option value="">Фильтр</option>
        <option value="published">Опубликованные</option>
        <option value="draft">Черновики</option>
      </select>
      <ErrorBox error={a.error} />
      {!rows ? (
        <Loading state={state} />
      ) : !rows.length ? (
        <Empty title={kind ? 'Нет маршрутов с таким статусом' : 'Ваш первый авторский маршрут'}>
          <Link className="btn" to="/edit/new">
            Создать маршрут
          </Link>
        </Empty>
      ) : (
        <div className="stack">
          {rows.map((r, i) => {
            const published = r.status === 'published',
              changed = published && r.published_revision !== r.revision
            return (
              <article className="panel mine" key={r.id}>
                <Cover url={r.cover_url} i={i} />
                <div className="stack">
                  <Link to={(published ? '/routes/' : '/edit/') + r.id}>
                    <h2>{r.title}</h2>
                  </Link>
                  <span className={'badge ' + (published ? 'green' : '')}>
                    {published ? (changed ? 'Опубликован / Есть изменения' : 'Опубликован') : 'Черновик'}
                  </span>
                  <small>
                    {published ? 'Публичная версия ' + r.published_version : 'Не опубликован'} /{' '}
                    {changed ? 'изменения в черновике' : 'обновлён ' + date(r.updated_at)}
                  </small>
                </div>
                <div className="actions">
                  <Link className="btn outline" to={'/edit/' + r.id}>
                    Редактировать
                  </Link>
                  <Link className="btn outline" to={'/edit/' + r.id + '?preview=1'}>
                    Предпросмотр
                  </Link>
                  <button
                    className="round outline"
                    aria-label={'Действия · ' + r.title}
                    onClick={() => open(r)}
                  >
                    <EllipsisVertical />
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
      {menu && (
        <Modal title={menu.title} close={() => open(undefined)}>
          {menu.status === 'published' && (
            <>
              <Link className="btn" to={'/routes/' + menu.id}>
                Открыть маршрут
              </Link>
              <button
                className="link"
                onClick={() =>
                  a.run(async () => {
                    open(undefined)
                    await navigator.clipboard.writeText(
                      location.href.split('#')[0] + '#/routes/' + menu.id,
                    )
                    notify('Ссылка скопирована')
                  })
                }
              >
                Скопировать ссылку
              </button>
              <Confirm
                title="Снять с публикации?"
                label="Снять с публикации"
                action={() => remove(menu, true)}
              >
                Ссылка станет недоступна. Личные копии останутся.
              </Confirm>
            </>
          )}
          <Confirm
            title="Удалить маршрут?"
            label="Удалить маршрут"
            className="link danger"
            action={() => remove(menu, false)}
          >
            Черновик и опубликованная версия будут удалены.
          </Confirm>
        </Modal>
      )}
    </>
  )
}
export function Editor() {
  const { id } = useParams(),
    state = useLoad<Route>(id === 'new' ? '' : '/author-routes/' + enc(id!))
  if (id !== 'new' && !state.data) return <Loading state={state} />
  return <Draft initial={state.data} />
}
function Draft({ initial }: { initial?: Route }) {
  const { user, categories, notify } = usePlanner(),
    { city } = useNames(),
    [params] = useSearchParams(),
    nav = useNavigate()
  const [record, remember] = useState(initial),
    [preview, show] = useState(params.has('preview')),
    [confirm, ask] = useState(false),
    [full, expand] = useState(false)
  const [meta, set] = useState({
    title: initial?.title ?? '',
    city_id: initial?.city_id ?? homeCity,
    description: initial?.description ?? '',
    category_ids: initial?.category_ids ?? [],
    cover_url: initial?.cover_url ?? '',
  })
  const [value, change] = useState(() => (initial ? program(initial) : [[]]))
  const [dirty, mark] = useState(false),
    a = useAction(),
    guide = useLoad('own', ownGuide)
  const edit = (patch: Partial<typeof meta>) => {
    set({ ...meta, ...patch })
    mark(true)
    a.dismiss()
  }
  const count = value.flat().length,
    version = (record?.published_version ?? 0) + 1
  const issues = [
    !meta.title.trim() && 'Введите название',
    !meta.description.trim() && 'Добавьте описание',
    !count && 'Добавьте хотя бы одну остановку',
    meta.cover_url && !safeUrl(meta.cover_url) && 'Проверьте ссылку на обложку',
  ]
  const save = (publish: boolean) =>
    a.run(async () => {
      ask(false)
      const problem = publish ? issues.find(Boolean) : issues[0] || issues[3]
      if (problem) throw Error(problem)
      const fields = { ...meta, title: meta.title.trim(), cover_url: meta.cover_url || null }
      const itinerary = { days_count: value.length, days: serialize(value, true) }
      let route = record
      if (!route) {
        route = await api<Route>('/author-routes', 'POST', {
          ...fields,
          ...itinerary,
        } satisfies S['AuthorRouteCreate'])
        remember(route)
      } else if (dirty) {
        route = await api<Route>('/author-routes/' + route.id, 'PATCH', {
          ...fields,
          expected_revision: route.revision,
        } satisfies S['AuthorRouteUpdate'])
        remember(route)
        route = await api<Route>('/author-routes/' + route.id + '/itinerary', 'PUT', {
          ...itinerary,
          expected_revision: route.revision,
        } satisfies S['AuthorItineraryUpdate'])
        remember(route)
      }
      mark(false)
      if (publish) {
        const result = await api<S['PublicationResult']>(
          '/author-routes/' + route.id + '/publish',
          'POST',
          { expected_revision: route.revision },
        )
        notify('Маршрут опубликован · версия ' + result.publication.version)
        nav('/routes/' + result.publication.id, { replace: true })
      } else {
        notify('Черновик сохранён')
        nav('/my-routes', { replace: true })
      }
    })
  const publish = (
    <button
      disabled={
        a.busy ||
        (!dirty && record?.status === 'published' && record.published_revision === record.revision)
      }
      onClick={() => ask(true)}
    >
      {preview ? 'Опубликовать бесплатно' : 'Опубликовать'}
    </button>
  )
  return (
    <>
      <Heading
        lead={preview ? 'Предпросмотр' : meta.title || 'Новый маршрут'}
        accent={preview ? 'маршрута' : ''}
        parent="Мои маршруты"
        back="/my-routes"
        crumb={preview ? 'Предпросмотр' : 'Конструктор'}
        sub={
          preview
            ? 'Проверьте программу и публичные данные перед публикацией.'
            : dirty
              ? 'Есть несохранённые изменения'
              : 'Черновик'
        }
      >
        <div className="actions">
          {preview ? (
            <button className="outline" onClick={() => show(false)}>
              Вернуться к редактированию
            </button>
          ) : (
            <>
              <button className="outline" disabled={a.busy} onClick={() => save(false)}>
                Сохранить черновик
              </button>
              <button className="outline" onClick={() => show(true)}>
                Предпросмотр
              </button>
            </>
          )}
          {publish}
        </div>
      </Heading>
      <ErrorBox error={a.error} />
      {preview ? (
        <div className="grid preview">
          <article className="card">
            <Cover url={meta.cover_url} />
            <div className="stack">
              <span className="badge">ПРЕДПРОСМОТР ВЕРСИИ {version}</span>
              <h2>{meta.title || 'Без названия'}</h2>
              <small>
                {user?.name} / {city(meta.city_id)} / {days(value.length)} / {stops(count)}
              </small>
              <p>{meta.description}</p>
              <p>Авторские рекомендации останутся в личной копии путешественника.</p>
              <button className="link" onClick={() => expand(!full)}>
                {full ? 'Свернуть программу' : 'Посмотреть всю программу'}
              </button>
              {full ? (
                <Itinerary city={meta.city_id} value={value} />
              ) : (
                value[0]?.slice(0, 2).map((s, i) => (
                  <div key={s.id}>
                    {i + 1}. {s.name} {s.duration_minutes && ' / ' + s.duration_minutes + ' мин'}
                  </div>
                ))
              )}
            </div>
          </article>
          <section className="panel stack">
            <h2>Готовность к публикации</h2>
            {['Название заполнено', 'Описание добавлено', stops(count) + ' в программе'].map((ok, i) => (
              <div className="actions" key={i}>
                {issues[i] ? <CircleAlert className="danger" /> : <Check className="positive" />}
                {issues[i] || ok}
              </div>
            ))}
            <p>{guide.data ? 'Публичный профиль сохранён' : 'Публичный профиль ещё не заполнен'}</p>
            {record?.status === 'published' && (
              <Notice>
                Сейчас доступна публичная версия {record.published_version}. Публикация заменит её на
                версию {version}. Личные копии поездок сохранятся.
              </Notice>
            )}
            {publish}
          </section>
        </div>
      ) : (
        <fieldset disabled={a.busy} className="grid editor">
          <section className="panel stack">
            <h2>О маршруте</h2>
            <label>
              Название
              <input
                value={meta.title}
                maxLength={200}
                onChange={(e) => edit({ title: e.target.value })}
              />
            </label>
            <label>
              Город
              <CitySelect
                disabled={!!count || !!record?.days.some((d) => d.stops.length)}
                value={meta.city_id}
                change={(city_id) => edit({ city_id })}
              />
            </label>
            {count > 0 && <small>Для смены города сохраните черновик без остановок.</small>}
            <label>
              Описание
              <textarea
                value={meta.description}
                maxLength={10000}
                onChange={(e) => edit({ description: e.target.value })}
              />
            </label>
            <Multi
              label="Тематика"
              items={categories}
              values={meta.category_ids}
              change={(category_ids) => edit({ category_ids })}
            />
            <label>
              Ссылка на обложку
              <input
                value={meta.cover_url}
                type="url"
                placeholder="https://..."
                onChange={(e) => edit({ cover_url: e.target.value })}
              />
            </label>
          </section>
          <Itinerary
            value={value}
            city={meta.city_id}
            author
            change={(d) => {
              change(d)
              mark(true)
            }}
          />
        </fieldset>
      )}
      {confirm && (
        <Modal title="Опубликовать маршрут?" close={() => ask(false)}>
          <p>Программа станет доступна путешественникам. Уже созданные личные копии не изменятся.</p>
          <div className="actions">
            <button className="outline" onClick={() => ask(false)}>
              Отмена
            </button>
            <button onClick={() => save(true)}>Опубликовать</button>
          </div>
        </Modal>
      )}
    </>
  )
}
