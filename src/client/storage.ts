// Fans can still watch and sign in when browser storage is restricted.
// Keep the fallback in this tab only, and never put a token in local storage.
function safeStore(area: 'localStorage' | 'sessionStorage') {
  const fallback = new Map<string, string | null>()
  function write(key: string, value: string | null) {
    try {
      if (value === null) window[area].removeItem(key)
      else window[area].setItem(key, value)
      fallback.delete(key)
    } catch {
      fallback.set(key, value)
    }
  }
  return {
    getItem(key: string) {
      if (fallback.has(key)) return fallback.get(key) ?? null
      try {
        return window[area].getItem(key)
      } catch {
        return null
      }
    },
    setItem: (key: string, value: string) => write(key, value),
    removeItem: (key: string) => write(key, null),
  }
}
export const tabStore = safeStore('sessionStorage')
export const deviceStore = safeStore('localStorage')
