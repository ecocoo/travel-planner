import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { EyeOff, Eye, ChevronLeft } from 'lucide-react'
import {
  api,
  enc,
  Failure,
  list,
  session,
  signIn,
  useAction,
  useLoad,
  type S,
  type Guide,
} from './client'
import { useNames, usePlanner } from './store'
import { initials, period, safeUrl, today } from './model'
import { Heading, Empty, ErrorBox, Loading, Cover, Multi, Notice, Modal } from './ui/Common'
import { RouteCard } from './Explore'
export function Auth({ register = false }: { register?: boolean }) {
  const [visible, toggle] = useState(false),
    [guide, role] = useState(false)
  const { update, notify, user } = usePlanner(),
    act = useAction(),
    nav = useNavigate(),
    [params] = useSearchParams()
  const next = params.get('next') || ''
  const dest = /^\/(trips|edit|my-routes|guide|profile)([/?]|$)/.test(next) ? next : '/profile'
  if (user)
    return (
      <Empty title="Вы уже вошли">
        <Link to={dest}>Продолжить</Link>
      </Empty>
    )
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    act.run(async () => {
      const guest = session()
      const data = await api<S['AuthSession']>(register ? '/auth/register' : '/auth/login', 'POST', {
        email: String(form.get('email')).trim(),
        password: form.get('password'),
        guest_token: guest?.kind === 'guest' ? guest.token : undefined,
        ...(register
          ? { name: String(form.get('name')).trim(), role: guide ? 'guide' : 'traveler' }
          : {}),
      })
      signIn(data)
      update(data.user)
      if (data.transferred_trips) notify('Поездки перенесены в аккаунт · ' + data.transferred_trips)
      nav(dest, { replace: true })
    })
  }
  return (
    <form className="auth panel" onSubmit={submit}>
      <h1>{register ? 'Регистрация' : 'Вход'}</h1>
      <input
        aria-label="Email"
        name="email"
        placeholder="Email*"
        type="email"
        maxLength={254}
        required
        autoComplete="email"
      />
      {register && (
        <input
          aria-label="Имя"
          name="name"
          placeholder="Имя*"
          autoComplete="name"
          pattern=".*\S.*"
          maxLength={100}
          required
        />
      )}
      <div className="password">
        <input
          aria-label="Пароль"
          name="password"
          placeholder="Пароль*"
          autoComplete={register ? 'new-password' : 'current-password'}
          type={visible ? 'text' : 'password'}
          minLength={register ? 8 : 1}
          maxLength={128}
          required
        />
        <button
          type="button"
          className="icon"
          aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
          onClick={() => toggle(!visible)}
        >
          {visible ? <Eye /> : <EyeOff />}
        </button>
      </div>
      {register ? (
        <>
          <p>От 8 до 128 символов</p>
          <div className="actions">
            <button type="button" className="chip" aria-pressed={!guide} onClick={() => role(false)}>
              Путешественник
            </button>
            <button type="button" className="chip" aria-pressed={guide} onClick={() => role(true)}>
              Гид
            </button>
          </div>
        </>
      ) : (
        <Link className="link" to="/recover">
          Восстановить
        </Link>
      )}
      <ErrorBox error={act.error} />
      <button className="enter" disabled={act.busy}>
        {register ? 'Зарегистрироваться' : 'Войти'}
      </button>
      <div>
        {register ? 'Уже есть аккаунт?' : 'Еще нет аккаунта?'}{' '}
        <Link to={(register ? '/login' : '/register') + '?next=' + enc(dest)}>
          {register ? 'Войти' : 'Зарегистрироваться'}
        </Link>
      </div>
    </form>
  )
}
export function Recovery({ code = false }: { code?: boolean }) {
  return (
    <section className="auth recover panel">
      <Link className="back" aria-label="Назад" to={code ? '/recover' : '/login'}>
        <ChevronLeft />
      </Link>
      <h1>Восстановление пароля</h1>
      {code ? (
        <>
          <p>Код подтверждения</p>
          <div className="digits">
            {Array.from({ length: 6 }, (_, i) => (
              <input key={i} disabled aria-label={'Цифра ' + (i + 1)} placeholder="–" />
            ))}
          </div>
        </>
      ) : (
        <input disabled type="email" placeholder="Email" aria-label="Email" />
      )}
      <Notice>Восстановление пароля пока недоступно. Отправка и проверка кодов не подключены.</Notice>
      <button className="outline" disabled>
        {code ? 'Получить новый код' : 'Получить код'}
      </button>
      <Link className="link" to="/login">
        Вернуться ко входу
      </Link>
    </section>
  )
}
function Avatar({ name, url }: { name: string; url?: string | null }) {
  const [failed, set] = useState('')
  return safeUrl(url) && failed !== url ? (
    <img
      className="avatar big"
      src={safeUrl(url)}
      referrerPolicy="no-referrer"
      alt={name}
      onError={() => set(url!)}
    />
  ) : (
    <span className="avatar big">{initials(name)}</span>
  )
}
export function Profile({ logout }: { logout: () => void }) {
  const { user, update } = usePlanner(),
    nav = useNavigate(),
    { city } = useNames(),
    act = useAction()
  const trips = useLoad('/trips', (signal) => list<S['TripSummary']>('/trips', signal))
  const t = trips.data
    ?.filter((t) => t.end_date >= today())
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  const guide = user!.role === 'guide'
  const become = () =>
    act.run(async () => {
      update(await api('/auth/me/guide', 'POST'))
      nav('/guide')
    })
  const action = guide ? (
    <Link to="/guide" className="btn">
      Профиль гида
    </Link>
  ) : (
    <button disabled={act.busy} onClick={become}>
      Стать гидом
    </button>
  )
  return (
    <>
      <Heading lead="Ваши" accent="путешествия и планы" sub="Всё о вашем аккаунте — в одном месте." />
      <div className="profile grid">
        <div className="panel stack">
          <div className="actions">
            <Avatar name={user!.name} />
            <div>
              <small className="purple">{guide ? 'Гид' : 'Путешественник'}</small>
              <h2>{user!.name}</h2>
            </div>
          </div>
          <hr />
          <div>
            Электронная почта<p>{user!.email}</p>
          </div>
          <div>
            Тип аккаунта<p>{guide ? 'Гид' : 'Путешественник'}</p>
          </div>
          <hr />
          <Link className="btn" to="/trips">
            Мои поездки
          </Link>
          {guide ? (
            <Link className="btn outline" to="/my-routes">
              Мои маршруты
            </Link>
          ) : (
            <button className="outline" disabled={act.busy} onClick={become}>
              Стать гидом
            </button>
          )}
          <button className="link muted" onClick={logout}>
            Выйти из аккаунта
          </button>
        </div>
        <div className="stack">
          <div className="panel row nearest">
            <div className="stack">
              <h2>Ближайшая поездка</h2>
              {!trips.data ? (
                <Loading state={trips} />
              ) : t ? (
                <>
                  <p>
                    {city(t.city_id)} / {period(t.start_date, t.end_date)}
                  </p>
                  <Link className="btn outline" to={'/trips/' + t.id}>
                    Продолжить планирование
                  </Link>
                </>
              ) : (
                <Link className="btn outline" to="/">
                  Спланировать поездку
                </Link>
              )}
            </div>
            <Cover />
          </div>
          <section className="panel stack stretch">
            <span className="badge">ДЕЛИТЕСЬ ГОРОДОМ</span>
            <h2>{guide ? 'Ваши авторские маршруты' : 'Знаете места с историей?'}</h2>
            <p>
              {!guide && 'Станьте гидом и создавайте собственные маршруты. '}Путешественники смогут
              бесплатно брать их за основу поездки.
            </p>
            <div className="actions">
              {action}
              {guide && (
                <Link className="btn outline" to="/edit/new">
                  Создать маршрут
                </Link>
              )}
            </div>
            <small>Вы продолжите пользоваться тем же аккаунтом</small>
            <ErrorBox error={act.error} />
          </section>
        </div>
      </div>
    </>
  )
}
export async function ownGuide(signal: AbortSignal) {
  try {
    return await api<Guide>('/guides/me', 'GET', undefined, signal)
  } catch (e) {
    if (e instanceof Failure && e.status === 404) return null
    throw e
  }
}
export function GuideEdit() {
  const data = useLoad('/guides/me', ownGuide)
  if (data.data === undefined) return <Loading state={data} />
  return <GuideForm initial={data.data} />
}
function GuideForm({ initial: g }: { initial: Guide | null }) {
  const { cities, categories, user, notify } = usePlanner(),
    { city, category } = useNames(),
    nav = useNavigate(),
    act = useAction()
  const [form, set] = useState({
    description: g?.description ?? '',
    photo_url: g?.photo_url ?? '',
    city_ids: g?.city_ids ?? [],
    category_ids: g?.category_ids ?? [],
    telegram_username: g?.telegram_username ?? '',
    phone: g?.phone ?? '',
  })
  const [preview, show] = useState(false)
  const card = (
    <>
      <Avatar name={user!.name} url={form.photo_url} />
      <h2>{user!.name}</h2>
      <p>
        {[form.city_ids.map(city).join(', '), form.category_ids.map(category).join(', ')]
          .filter(Boolean)
          .join(' / ')}
      </p>
    </>
  )
  return (
    <>
      <Heading
        lead="Профиль"
        accent="гида"
        sub="Расскажите о себе — путешественникам будет проще выбрать ваш маршрут"
      />
      <div className="grid">
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault()
            act.run(async () => {
              if (form.photo_url && !safeUrl(form.photo_url))
                throw Error('Для фотографии нужна ссылка HTTP или HTTPS.')
              const saved = await api<Guide>('/guides/me', 'PUT', {
                ...form,
                photo_url: form.photo_url || null,
                phone: form.phone || null,
                telegram_username: form.telegram_username || null,
                expected_revision: g?.revision ?? 0,
              } satisfies S['GuideProfileUpdate'])
              notify('Профиль сохранён')
              nav('/author/' + saved.user_id)
            })
          }}
        >
          <label>
            Описание
            <textarea
              value={form.description}
              maxLength={2000}
              onChange={(e) => set({ ...form, description: e.target.value })}
            />
          </label>
          <div className="two">
            <Multi
              label="Города"
              items={cities}
              values={form.city_ids}
              change={(city_ids) => set({ ...form, city_ids })}
            />
            <Multi
              label="Тематика"
              items={categories}
              values={form.category_ids}
              change={(category_ids) => set({ ...form, category_ids })}
            />
          </div>
          <label>
            Ссылка на фотографию
            <input
              type="url"
              placeholder="https://..."
              value={form.photo_url}
              onChange={(e) => set({ ...form, photo_url: e.target.value })}
            />
          </label>
          <div className="two">
            <label>
              Публичный Telegram
              <input
                placeholder="@guide_example"
                value={form.telegram_username}
                onChange={(e) => set({ ...form, telegram_username: e.target.value })}
              />
            </label>
            <label>
              Публичный телефон (необязательно)
              <input
                placeholder="Не указан"
                type="tel"
                value={form.phone}
                onChange={(e) => set({ ...form, phone: e.target.value })}
              />
            </label>
          </div>
          <Notice>Описание, фото, города и указанные контакты будут видны всем</Notice>
          <ErrorBox error={act.error} />
          <div className="two bottom">
            <button disabled={act.busy}>Сохранить профиль</button>
            <button className="outline" type="button" onClick={() => show(true)}>
              Предпросмотр
            </button>
          </div>
        </form>
        <aside className="panel stack guide-preview">
          {card}
          <p>
            Сначала сохраните профиль,
            <br />
            затем опубликуйте первый маршрут.
            <br />
            Имя берётся из аккаунта.
            <br />
            Email остаётся в личном кабинете.
          </p>
        </aside>
      </div>
      {preview && (
        <Modal title="Предпросмотр профиля" close={() => show(false)}>
          <div className="guide-preview stack">
            {card}
            <p>{form.description}</p>
            <p>
              {form.telegram_username} {form.phone}
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}
export function Author() {
  const { id } = useParams(),
    { user } = usePlanner(),
    { city, category } = useNames()
  const profile = useLoad<Guide>('/guides/' + enc(id!)),
    routes = useLoad('author-' + id, (s) =>
      list<S['PublishedRouteSummary']>('/published-routes?author_id=' + enc(id!), s),
    )
  const g = profile.data
  if (profile.error?.status === 404)
    return (
      <Empty title="Профиль ещё не заполнен">
        <Link to={user?.id === id ? '/guide' : '/routes'}>
          {user?.id === id ? 'Заполнить профиль гида' : 'К маршрутам'}
        </Link>
      </Empty>
    )
  if (!g) return <Loading state={profile} />
  return (
    <>
      <div className="crumb">
        <Link to="/routes">Маршруты</Link> / Профиль гида
      </div>
      <div className="panel row public">
        <div className="actions">
          <Avatar name={g.name} url={g.photo_url} />
          <div>
            <span className="badge green">ГИД</span>
            <h1>{g.name}</h1>
            <p>{g.description}</p>
          </div>
        </div>
        <div className="stack">
          <div className="actions">
            {[...g.city_ids.map(city), ...g.category_ids.map(category)].map((t) => (
              <span key={t} className="badge">
                {t}
              </span>
            ))}
          </div>
          {g.telegram_username && (
            <a className="link" href={'https://t.me/' + enc(g.telegram_username)}>
              Telegram автора · @{g.telegram_username}
            </a>
          )}
          {g.phone && (
            <a className="link" href={'tel:' + g.phone}>
              {g.phone}
            </a>
          )}
          {user?.id === id && (
            <Link className="link" to="/guide">
              Редактировать профиль
            </Link>
          )}
        </div>
      </div>
      <h2 className="section-title">Маршруты гида</h2>
      <div className="cards">
        {!routes.data ? (
          <Loading state={routes} />
        ) : routes.data.length ? (
          routes.data.map((r, i) => <RouteCard key={r.id} route={r} i={i} />)
        ) : (
          <Empty title="Пока нет опубликованных маршрутов">
            {user?.id === id && (
              <Link className="btn" to="/edit/new">
                Создать маршрут
              </Link>
            )}
          </Empty>
        )}
        <aside className="panel stack">
          <h3>О маршрутах автора</h3>
          <p>Каждый маршрут можно скопировать в свою поездку и изменить под себя.</p>
          <p>Авторские рекомендации сохранятся рядом с вашими заметками.</p>
          <span className="badge green">Бесплатно</span>
        </aside>
      </div>
    </>
  )
}
