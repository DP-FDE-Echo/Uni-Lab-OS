import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { tick } from './runtime'
import { seed } from './seed'
import type { AppState } from './types'

export { nowText, uid } from './lib'

const KEY = 'leap-lab-state-v4'

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return structuredClone(seed)
    const parsed = JSON.parse(raw) as AppState
    return { ...structuredClone(seed), ...parsed, session: parsed.session ?? null }
  } catch {
    return structuredClone(seed)
  }
}

type Store = {
  state: AppState
  setState: (updater: (prev: AppState) => AppState) => void
  reset: () => void
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setStateRaw] = useState<AppState>(load)
  const ref = useRef(state)

  const value = useMemo<Store>(() => {
    const write = (next: AppState) => {
      if (next === ref.current) return
      ref.current = next
      localStorage.setItem(KEY, JSON.stringify(next))
      setStateRaw(next)
    }
    return {
      state,
      setState: (updater) => write(updater(ref.current)),
      reset: () => write(structuredClone(seed)),
    }
  }, [state])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = tick(ref.current)
      if (next === ref.current) return
      ref.current = next
      localStorage.setItem(KEY, JSON.stringify(next))
      setStateRaw(next)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('store missing')
  return ctx
}
