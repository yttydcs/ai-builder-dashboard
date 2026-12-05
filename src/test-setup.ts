import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

if (typeof window !== 'undefined' && typeof window.localStorage?.getItem !== 'function') {
  const store = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      get length() { return store.size },
      clear() { store.clear() },
      getItem(key: string) { return store.get(String(key)) ?? null },
      key(index: number) { return [...store.keys()][index] ?? null },
      removeItem(key: string) { store.delete(String(key)) },
      setItem(key: string, value: string) { store.set(String(key), String(value)) },
    },
  })
}

afterEach(cleanup)
