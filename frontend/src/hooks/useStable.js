import { useRef, useState } from 'react'

/** The same set of functions on every render, each calling the latest given. */
export function useStable(functions) {
  const latest = useRef(functions)
  latest.current = functions
  const [stable] = useState(() => Object.fromEntries(
    Object.keys(functions).map(name => [name, (...args) => latest.current[name](...args)]),
  ))
  return stable
}
