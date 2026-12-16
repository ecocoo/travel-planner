import { createContext, useContext } from 'react'
import type { User, S } from './client'
type Store = {
  cities: S['CitySummary'][]
  categories: S['Category'][]
  user: User | null
  update: (value: User | null) => void
  notify: (text: string) => void
}
export const Context = createContext<Store | null>(null)
export const usePlanner = () => useContext(Context)!
export function useNames() {
  const { cities, categories } = usePlanner()
  return {
    city: (id: string) => cities.find((x) => x.id === id)?.name ?? id,
    category: (id: string) => categories.find((x) => x.id === id)?.name ?? id,
  }
}
