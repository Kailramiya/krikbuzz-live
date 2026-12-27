import { tabStore, deviceStore } from './storage'
import { useEffect, useRef, useState } from 'react'
import { Bell, BellRing, X } from 'lucide-react'
import { api, path, type Live } from './live'

const storageKey = 'krikbuzz-alerts'
const supported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export function Alerts({ live, login }: { live: Live; login: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [active, setActive] = useState(() => deviceStore.getItem(storageKey))
  const [inTab, setInTab] = useState(() => tabStore.getItem('kb-in-tab'))
  const [wicket, setWicket] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const cycle = live.snapshot?.game.cycle
  const enabled = !!cycle && active === String(cycle)
  const local = !!cycle && inTab === String(cycle)
  const latest = live.snapshot?.balls.at(-1)
  useEffect(() => {
    if (!supported()) return
    function received(e: MessageEvent) {
      if (e.data?.type === 'wicket-alert' && e.data.cycle === cycle) setWicket(e.data.body)
    }
    navigator.serviceWorker.addEventListener('message', received)
    return () => navigator.serviceWorker.removeEventListener('message', received)
  }, [cycle])
  const previous = useRef(latest?.seq)
  useEffect(() => {
    const old = previous.current
    previous.current = latest?.seq
    if (!local || live.status !== 'Live' || !latest?.isWicket || old === latest.seq || !old) return
    setWicket(latest.bowler + ' bowls ' + latest.batter + ' for ' + latest.batterRuns)
  }, [latest?.seq, local, live.status])
  useEffect(() => {
    if (!wicket) return
    const id = setTimeout(() => setWicket(''), 3700)
    return () => clearTimeout(id)
  }, [wicket])
  function setForeground(on: boolean) {
    if (on) tabStore.setItem('kb-in-tab', String(cycle))
    else tabStore.removeItem('kb-in-tab')
    setInTab(on ? String(cycle) : null)
  }
  const [key, setKey] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  function open() {
    dialog.current!.showModal()
    setError('')
    if (!supported()) return
    setChecking(true)
    api<{ publicKey: string | null }>(path + '/alerts')
      .then((r) => setKey(r.publicKey))
      .catch(() => setError('Reconnect and try again.'))
      .finally(() => setChecking(false))
  }
  useEffect(() => {
    if (cycle && active && Number(active) < cycle) {
      deviceStore.removeItem(storageKey)
      setActive(null)
    }
  }, [cycle, active])
  async function toggle() {
    if (!live.user) {
      dialog.current?.close()
      login()
      return
    }
    setError('')
    setBusy(true)
    try {
      if (!enabled && (await Notification.requestPermission()) !== 'granted') {
        setError('Allow notifications in browser settings to receive wickets.')
        return
      }
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error('Notifications are not ready. Reload and try again.')),
            5000,
          ),
        ),
      ])
      const existing = await reg.pushManager.getSubscription()
      if (enabled) {
        if (existing) {
          await api(path + '/alerts', { action: 'disable', endpoint: existing.endpoint })
          await existing.unsubscribe()
        }
        deviceStore.removeItem(storageKey)
        setActive(null)
      } else {
        const sub =
          existing ||
          (await Promise.race([
            reg.pushManager.subscribe({ applicationServerKey: key!, userVisibleOnly: true }),
            new Promise<never>((_, reject) =>
              setTimeout(
                () => reject(new Error('Push provider unavailable. Try in-tab alerts instead.')),
                30000,
              ),
            ),
          ]))
        await api(path + '/alerts', { action: 'enable', cycle, subscription: sub.toJSON() })
        setForeground(false)
        deviceStore.setItem(storageKey, String(cycle))
        setActive(String(cycle))
      }
    } catch (e) {
      setError(
        e instanceof DOMException
          ? 'Push service unavailable. Check your browser notification settings.'
          : (e as Error).message,
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        onClick={open}
        className={'bell ' + (enabled || local ? 'active' : '')}
        aria-label="Wicket alerts"
        title="Wicket alerts"
      >
        {enabled || local ? <BellRing size={19} /> : <Bell size={19} />}
      </button>
      {wicket && (
        <div className="toast wicket-msg" role="status">
          <strong>Wicket!</strong> {wicket}
        </div>
      )}
      <dialog
        ref={dialog}
        className="alert-dialog"
        aria-labelledby="alert-title"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close()
        }}
      >
        <div className="dialog-content">
          <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </button>
          <div className="bubbles">
            <BellRing />
          </div>
          <h2 id="alert-title">Wicket alerts</h2>
          <p role="status">
            {enabled
              ? 'Alerts are on for this match. They stop at the final ball.'
              : 'Get a notification when a batter is out, even with this tab closed. Alerts stop when this match ends.'}
          </p>
          {!supported() ? (
            <p className="error">
              Push is unavailable in this browser. On iPhone, add the app to your Home Screen and
              open it there.
            </p>
          ) : (
            <button
              className="primary"
              disabled={busy || checking || live.status !== 'Live' || (!key && !enabled)}
              onClick={toggle}
            >
              {checking
                ? 'Checking browser…'
                : busy
                  ? 'Updating…'
                  : !live.user
                    ? 'Sign in for alerts'
                    : enabled
                      ? 'Turn off alerts'
                      : 'Notify me for this match'}
            </button>
          )}
          {supported() && !checking && !key && !error && (
            <p>Push notifications are unavailable on this server.</p>
          )}
          {!enabled && (
            <button
              className="link"
              disabled={busy || !cycle}
              onClick={() => setForeground(!local)}
            >
              {local ? 'Turn off in-tab alerts' : 'Only alert me in this tab'}
            </button>
          )}
          {local && <p role="status">In-tab alerts are on for this match. Keep this page open.</p>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
      </dialog>
    </>
  )
}
