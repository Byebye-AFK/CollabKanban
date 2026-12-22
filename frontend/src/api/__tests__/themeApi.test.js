import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { THEME_KEY, getTheme, setTheme, subscribeToTheme } from '../themeApi'

const initScript = readFileSync('public/theme-init.js', 'utf8')
const runInit = () => new Function(initScript)()

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

describe('themeApi', () => {
  test('is light until told otherwise', () => {
    expect(getTheme()).toBe('light')
  })

  test('sets the page attribute, remembers it and notifies', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeToTheme(listener)
    setTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    setTheme('light')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  test('still switches when storage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    setTheme('dark')
    expect(getTheme()).toBe('dark')
  })

  test('follows a change made in another tab, and ignores other keys', () => {
    const unsubscribe = subscribeToTheme(() => {})
    window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: 'dark' }))
    expect(getTheme()).toBe('light')
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: 'dark' }))
    expect(getTheme()).toBe('dark')
    unsubscribe()
  })
})

describe('theme-init.js', () => {
  test('restores a theme saved by themeApi', () => {
    setTheme('dark')
    delete document.documentElement.dataset.theme
    runInit()
    expect(getTheme()).toBe('dark')
  })

  test('stays light with nothing saved, or when storage throws', () => {
    runInit()
    expect(getTheme()).toBe('light')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(runInit).not.toThrow()
    expect(getTheme()).toBe('light')
  })
})
