import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Info, X, CalendarDays } from 'lucide-react'
import { usePlanner } from '../store'
import { Failure } from '../client'
import { date, initials, safeUrl } from '../model'
import { CityArt } from './CityArt'
export function Avatar({ name, url, big = true }: { name: string; url?: string | null; big?: boolean }) {
  const [failed, set] = useState('')
  const className = big ? 'avatar big' : 'avatar'
  return safeUrl(url) && failed !== url ? (
    <img
      className={className}
      src={safeUrl(url)}
      referrerPolicy="no-referrer"
      alt={name}
      onError={() => set(url!)}
    />
  ) : (
    <span className={className}>{initials(name)}</span>
  )
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-inner">
        <div className="row">
          <h2>{title}</h2>
          <button type="button" className="icon" aria-label="Закрыть" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Confirm({
  title,
  children,
  action,
  label = 'Удалить',
  className = 'outline',
}: {
  title: string
  children: ReactNode
  action: () => void
  label?: string
  className?: string
}) {
  const [open, set] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => set(true)}>
        {label}
      </button>
      {open && (
        <Modal title={title} close={() => set(false)}>
          <p>{children}</p>
          <div className="actions">
            <button className="outline" onClick={() => set(false)}>
              Отмена
            </button>
            <button
              onClick={() => {
                set(false)
                action()
              }}
            >
              {label}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
export function Heading({
  lead,
  accent,
  sub,
  back = '/',
  parent = 'Travel Planner',
  crumb,
  children,
}: {
  lead: string
  accent?: string
  sub?: ReactNode
  back?: string
  parent?: string
  crumb?: string
  children?: ReactNode
}) {
  return (
    <>
      <div className="crumb">
        <Link to={back}>{parent}</Link> / {crumb || [lead, accent].join(' ')}
      </div>
      <div className="heading row">
        <div>
          <h1>
            {lead} {accent && <em>{accent}</em>}
          </h1>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {children}
      </div>
    </>
  )
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice">
      <Info size={20} />
      {children}
    </div>
  )
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="empty panel">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
export function ErrorBox({ error, retry }: { error?: Error; retry?: () => void }) {
  if (!error) return null
  return (
    <div role="alert" className="error">
      {error.message}{' '}
      {error instanceof Failure && error.status === 409 && (
        <button className="link" onClick={() => location.reload()}>
          Загрузить с сервера
        </button>
      )}{' '}
      {retry && (
        <button className="link" onClick={retry}>
          Повторить
        </button>
      )}
    </div>
  )
}
export function Loading({ state }: { state: { error?: Error; retry: () => void } }) {
  return state.error ? (
    <ErrorBox {...state} />
  ) : (
    <p role="status" className="loading">
      Загружаем…
    </p>
  )
}
export function CitySelect({
  value,
  change,
  placeholder = false,
  disabled = false,
}: {
  value: string
  change: (s: string) => void
  placeholder?: boolean
  disabled?: boolean
}) {
  const { cities } = usePlanner()
  return (
    <select
      disabled={disabled}
      aria-label="Город"
      value={value}
      required
      onChange={(e) => change(e.target.value)}
    >
      {placeholder && (
        <option disabled value="">
          Куда поедем?
        </option>
      )}
      {cities.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
}
export function DateField({
  value,
  set,
  label,
  min,
}: {
  value: string
  set: (s: string) => void
  label: string
  min?: string
}) {
  return (
    <label className="date">
      {value ? date(value) : label}
      <CalendarDays size={19} />
      <input
        aria-label={label}
        type="date"
        value={value}
        min={min}
        required
        onClick={(e) => {
          try {
            e.currentTarget.showPicker()
          } catch {
            /* native picker */
          }
        }}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function Cover({
  url,
  i = 0,
  hero = false,
}: {
  url?: string | null
  i?: number
  hero?: boolean
}) {
  const [failed, bad] = useState('')
  const src = safeUrl(url)
  return (
    <div className={'cover theme' + (i % 3)}>
      {src && failed !== src ? (
        <img src={src} referrerPolicy="no-referrer" alt="" onError={() => bad(src)} />
      ) : (
        <CityArt theme={[0, 2, 0][i % 3]} hero={hero} />
      )}
    </div>
  )
}
export function Multi({
  label,
  items,
  values,
  change,
}: {
  label: string
  items: { id: string; name: string }[]
  values: string[]
  change: (v: string[]) => void
}) {
  const [open, show] = useState(false),
    [q, set] = useState('')
  return (
    <div className="field">
      {label}
      <button
        type="button"
        className="select"
        onClick={() => {
          set('')
          show(true)
        }}
      >
        {items
          .filter((i) => values.includes(i.id))
          .map((i) => i.name)
          .join(', ') || 'Выберите'}
      </button>
      {open && (
        <Modal title={label} close={() => show(false)}>
          <input
            type="search"
            aria-label="Поиск"
            placeholder="Поиск"
            value={q}
            onChange={(e) => set(e.target.value)}
          />
          <div className="choices">
            {items
              .filter((i) => i.name.toLowerCase().includes(q.toLowerCase()))
              .map((i) => (
                <label key={i.id}>
                  <input
                    type="checkbox"
                    checked={values.includes(i.id)}
                    onChange={() =>
                      change(
                        values.includes(i.id) ? values.filter((id) => id !== i.id) : [...values, i.id],
                      )
                    }
                  />
                  {i.name}
                </label>
              ))}
          </div>
          <button type="button" onClick={() => show(false)}>
            Готово
          </button>
        </Modal>
      )}
    </div>
  )
}
