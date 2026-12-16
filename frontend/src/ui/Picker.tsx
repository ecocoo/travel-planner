import { useEffect, useState } from 'react'
import { query, useLoad, type S, type Place } from '../client'
import { Modal, Loading } from './Common'
export function useSearch(q: string) {
  const [value, set] = useState(q)
  useEffect(() => {
    const t = setTimeout(() => set(q), 250)
    return () => clearTimeout(t)
  }, [q])
  return value
}
export function Picker({
  city,
  choose,
  close,
  replace = false,
}: {
  city: string
  choose: (p: Place) => void
  close: () => void
  replace?: boolean
}) {
  const [q, set] = useState(''),
    [page, go] = useState(0)
  const state = useLoad<S['PlacePage']>(
    '/places' + query({ city_id: city, q: useSearch(q), limit: 25, offset: page * 25 }),
  )
  return (
    <Modal title={replace ? 'Заменить место' : 'Выберите место'} close={close}>
      {replace && <p>Длительность и заметка сохранятся. Описание и рекомендации гида будут удалены.</p>}
      <input
        type="search"
        autoFocus
        aria-label="Поиск места"
        placeholder="Поиск места"
        value={q}
        onChange={(e) => {
          set(e.target.value)
          go(0)
        }}
      />
      {!state.data ? (
        <Loading state={state} />
      ) : (
        <>
          <div className="choices" key={page}>
            {state.data.items.map((p) => (
              <button type="button" key={p.id} onClick={() => choose(p)}>
                {p.name}
              </button>
            ))}
            {!state.data.total && <p>Пока ничего не найдено</p>}
          </div>
          <div className="row">
            <button className="link" disabled={!page} onClick={() => go(page - 1)}>
              Назад
            </button>
            <button
              className="link"
              disabled={(page + 1) * 25 >= state.data.total}
              onClick={() => go(page + 1)}
            >
              Далее
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
