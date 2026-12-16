import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, Navigate } from 'react-router-dom'
import { Compass, Menu, X } from 'lucide-react'
import { api, clear, enc, session, useLoad, Failure, key, type User, type S } from './client'
import { Context, usePlanner } from './store'
import { initials } from './model'
import { Empty, Loading, Modal } from './ui/Common'
import { Home, PlanPage } from './Plan'
import { Auth, Profile, GuideEdit, Author, Recovery } from './Account'
import { Places, PlaceDetail, Catalog, RouteDetail } from './Explore'
import { TripList, TripEditor } from './Trips'
const Editor = lazy(() => import('./Editor').then((m) => ({ default: m.Editor })))
const MyRoutes = lazy(() => import('./Editor').then((m) => ({ default: m.MyRoutes })))
import { States } from './States'

async function boot(signal: AbortSignal) {
  const [cities, categories, user] = await Promise.all([
    api<S['CitySummary'][]>('/cities', 'GET', undefined, signal),
    api<S['Category'][]>('/categories', 'GET', undefined, signal),
    session()?.kind === 'user'
      ? api<User>('/auth/me', 'GET', undefined, signal).catch((e) => {
          if (e instanceof Failure && e.status === 401) return null
          throw e
        })
      : null,
  ])
  return { cities, categories, user }
}
export default function App() {
  const state = useLoad('boot', boot),
    [user, update] = useState<User | null>(),
    [msg, notify] = useState('')
  useEffect(() => {
    const t = setTimeout(() => notify(''), 3600)
    return () => clearTimeout(t)
  }, [msg])
  useEffect(() => {
    const end = () => {
      update(null)
      notify('Сессия завершилась. Войдите ещё раз.')
    }
    const other = (e: StorageEvent) => {
      if (e.key === key && e.oldValue !== e.newValue) {
        update(undefined)
        state.retry()
      }
    }
    window.addEventListener('session-end', end)
    window.addEventListener('storage', other)
    return () => {
      window.removeEventListener('session-end', end)
      window.removeEventListener('storage', other)
    }
  }, [])
  if (!state.data)
    return (
      <main className="wrap">
        <Loading state={state} />
      </main>
    )
  return (
    <Context.Provider
      value={{ ...state.data, user: user === undefined ? state.data.user : user, update, notify }}
    >
      <Layout />
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </Context.Provider>
  )
}
function Guard({ children, guide = false }: { children: ReactNode; guide?: boolean }) {
  const { user } = usePlanner(),
    { pathname, search } = useLocation()
  if (!user) return <Navigate replace to={'/login?next=' + enc(pathname + search)} />
  if (guide && user.role !== 'guide')
    return (
      <Empty title="Авторские маршруты доступны гидам">
        <Link className="btn" to="/profile">
          Стать гидом
        </Link>
      </Empty>
    )
  return children
}
function Layout() {
  const { pathname, search } = useLocation(),
    nav = useNavigate(),
    { user, update, notify } = usePlanner()
  const [menu, toggle] = useState(''),
    [help, show] = useState(false)
  const auth = ['/login', '/register', '/recover', '/recover/code'].includes(pathname)
  const home = pathname === '/'
  useEffect(() => {
    toggle('')
    window.scrollTo(0, 0)
  }, [pathname, search])
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (!(e.target as Element).closest('header')) toggle('')
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggle('')
    }
    document.addEventListener('click', click)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('click', click)
      document.removeEventListener('keydown', esc)
    }
  }, [])
  async function logout() {
    try {
      await api('/auth/logout', 'POST')
      clear()
      update(null)
      nav('/login', { replace: true })
    } catch (e) {
      notify((e as Error).message)
    }
  }
  const links = (
    <>
      <NavLink to="/places">Места</NavLink>
      <NavLink to="/routes">Маршруты</NavLink>
      <NavLink to="/trips">Мои поездки</NavLink>
    </>
  )
  const account = (
    <>
      <Link to="/profile">Личный кабинет</Link>
      {user?.role === 'guide' && (
        <>
          <Link to="/guide">Профиль гида</Link>
          <Link to="/my-routes">Мои маршруты</Link>
          <Link to="/edit/new">Создать маршрут</Link>
        </>
      )}
      {user && (
        <button className="link" onClick={logout}>
          Выйти
        </button>
      )}
    </>
  )
  return (
    <>
      <header className="wrap">
        <div className="bar">
          {!auth && (
            <>
              <button
                className="icon mobile"
                aria-label="Меню"
                onClick={() => toggle(menu ? '' : 'nav')}
              >
                {menu ? <X /> : <Menu />}
              </button>
              <nav
                className={(home && !user ? 'home-links ' : '') + (menu === 'nav' ? 'open' : '')}
                onClick={() => toggle('')}
              >
                {links}
                <div className="mobile">{account}</div>
              </nav>
            </>
          )}
          <Link className="brand" to="/">
            <Compass size={34} />
            <span>
              Travel Planner<small>МАРШРУТЫ ВАШИХ ИСТОРИЙ</small>
            </span>
          </Link>
          {!auth && (
            <div className="account">
              {home ? (
                <button
                  className="btn"
                  onClick={() => document.querySelector<HTMLSelectElement>('.searchbox select')?.focus()}
                >
                  Спланировать
                </button>
              ) : (
                <Link className="btn" to="/">
                  Спланировать
                </Link>
              )}
              {user ? (
                <>
                  <button
                    className="avatar"
                    aria-label="Профиль"
                    onClick={() => toggle(menu === 'profile' ? '' : 'profile')}
                  >
                    {initials(user.name)}
                  </button>
                  {menu === 'profile' && (
                    <div className="drop" onClick={() => toggle('')}>
                      {account}
                    </div>
                  )}
                </>
              ) : (
                <Link
                  to={pathname.startsWith('/trips') ? '/login?next=' + enc(pathname + search) : '/login'}
                >
                  Войти
                </Link>
              )}
            </div>
          )}
        </div>
      </header>
      <main className={auth ? 'auth-bg' : 'wrap'}>
        <Suspense fallback={<p role="status">Загружаем…</p>}>
          <Routes key={pathname}>
            <Route path="/" element={<Home />} />
            <Route path="/city/:city" element={<PlanPage key={search} />} />
            <Route path="/places" element={<Places />} />
            <Route path="/places/:id" element={<PlaceDetail />} />
            <Route path="/routes" element={<Catalog />} />
            <Route path="/routes/:id" element={<RouteDetail />} />
            <Route path="/templates/:id" element={<RouteDetail template />} />
            <Route path="/trips" element={<TripList />} />
            <Route path="/trips/:id" element={<TripEditor />} />
            <Route
              path="/profile"
              element={
                <Guard>
                  <Profile logout={logout} />
                </Guard>
              }
            />
            <Route path="/author/:id" element={<Author />} />
            <Route
              path="/guide"
              element={
                <Guard guide>
                  <GuideEdit />
                </Guard>
              }
            />
            <Route
              path="/my-routes"
              element={
                <Guard guide>
                  <MyRoutes />
                </Guard>
              }
            />
            <Route
              path="/edit/:id"
              element={
                <Guard guide>
                  <Editor />
                </Guard>
              }
            />
            <Route path="/login" element={<Auth />} />
            <Route path="/register" element={<Auth register />} />
            <Route path="/recover" element={<Recovery />} />
            <Route path="/recover/code" element={<Recovery code />} />
            <Route path="/states" element={<States />} />
            <Route path="/states/author" element={<States author />} />
            <Route
              path="*"
              element={
                <Empty title="Страница не найдена">
                  <Link to="/">На главную</Link>
                </Empty>
              }
            />
          </Routes>
        </Suspense>
      </main>
      <footer>
        <div className="wrap">
          <Link to="/">Travel Planner</Link>
          <small>Путешествуйте по-своему</small>
          {!auth && !home && <nav>{links}</nav>}
          <button className="link" onClick={() => show(true)}>
            Помощь
          </button>
        </div>
      </footer>
      {help && (
        <Modal title="Как спланировать поездку" close={() => show(false)}>
          <p>
            Выберите направление, даты и интересы на главной странице. Составьте программу и сохраните её
            в разделе «Мои поездки».
          </p>
          <p>
            Поездки гостя привязаны к этому браузеру. Войдите для переноса в аккаунт. Для создания
            авторских маршрутов включите роль гида в личном кабинете.
          </p>
          <div className="actions" onClick={() => show(false)}>
            {links}
          </div>
        </Modal>
      )}
    </>
  )
}
