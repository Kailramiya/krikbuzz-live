import { tabStore } from './storage'
import type { MatchReply } from '../shared/cricket'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  Flame,
  HandHeart,
  ThumbsUp,
  Volume2,
  Square,
  PlayCircle,
  LockKeyhole,
  MessageCircle,
  Mic,
  SendHorizontal,
  Sparkles,
  Target,
  X,
} from 'lucide-react'
import {
  buckets,
  reactionNames,
  type Reaction,
  current,
  eligible,
  type User,
  type Bucket,
  type Prediction,
} from '../shared/cricket'
import { api, path, getToken, type Live } from './live'

export function Auth({ close, done }: { close: () => void; done: (user: User) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [create, setCreate] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = Object.fromEntries(new FormData(e.currentTarget))
      const res = await api<{ user: User; token: string }>(
        '/api/auth/' + (create ? 'signup' : 'login'),
        data,
      )
      if (!dialog.current?.open) {
        void fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + res.token },
        }).catch(() => {})
        return
      }
      tabStore.setItem('kb-token', res.token)
      done(res.user)
      close()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      aria-labelledby="auth-title"
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <form onSubmit={submit}>
        <button type="button" className="close" onClick={close} aria-label="Close">
          <X />
        </button>
        <img src="/mark.svg" width="44" alt="" />
        <h2 id="auth-title">{create ? 'Create your account' : 'Sign in to Krikbuzz'}</h2>
        <p>Join the chat and score points with predictions.</p>
        {create && (
          <label>
            Your name
            <input required name="name" autoComplete="name" maxLength={45} />
          </label>
        )}
        <label>
          Email
          <input type="email" required name="email" autoComplete="email" />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            name="password"
            autoComplete={create ? 'new-password' : 'current-password'}
            minLength={6}
            placeholder="At least 6 characters"
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : create ? 'Create account' : 'Sign in'}
        </button>
        <button
          className="link"
          disabled={busy}
          type="button"
          onClick={() => {
            setCreate(!create)
            setError('')
          }}
        >
          {create ? 'Already a fan? Sign in' : 'New here? Create an account'}
        </button>
      </form>
    </dialog>
  )
}
type Props = { live: Live; login: () => void }
export function Predict({ live, login }: Props) {
  const { predictions, snapshot, user, status } = live,
    g = snapshot!.game,
    i = current(g),
    n = eligible(g)
  const remaining = i.done || i.legalBalls === i.totals.length * 6 ? 0 : 6 - (i.legalBalls % 6)
  const poll = snapshot!.poll
  const counts =
    n && poll && poll.over === n.over && poll.cycle === n.cycle && poll.innings === n.innings
      ? poll.counts
      : [0, 0, 0]
  const votes = counts.reduce((a, b) => a + b, 0)
  const selected = predictions.find(
    (p) => n && p.cycle === n.cycle && p.innings === n.innings && p.over === n.over,
  )
  const locked = predictions.find(
    (p) =>
      p.cycle === g.cycle &&
      p.status === 'pending' &&
      p.over === i.totals.length &&
      p.innings === g.innings.length,
  )
  const settled = predictions.find((p) => p.status === 'settled' && p.cycle === g.cycle)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  useEffect(() => {
    setError('')
  }, [n?.over, n?.cycle, n?.innings])
  async function predict(bucket: Bucket) {
    if (!user) return login()
    const token = getToken()
    setBusy(true)
    setError('')
    try {
      const res = await api<{ prediction: Prediction }>(path + '/predictions', { ...n, bucket })
      if (token !== getToken()) return
      live.setPredictions((old) =>
        old.some((p) => p.cycle === n?.cycle && p.innings === n.innings && p.over === n.over)
          ? old
          : [res.prediction, ...old],
      )
      live.refreshPredictions()
    } catch (e) {
      setError((e as Error).message)
      live.refreshPredictions()
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel predict" id="predict">
      <div className="flex items-center justify-between">
        <h2>
          <Target />
          Predict the next over
        </h2>
        {selected && <CheckCircle2 className="green" size={20} />}
      </div>
      {n ? (
        <>
          <p className="pick-info">
            <span>
              How many runs in{' '}
              <strong>
                {n.cycle !== g.cycle
                  ? 'the next match, '
                  : n.innings !== g.innings.length
                    ? 'innings 2, '
                    : ''}
                over {n.over}
              </strong>
              ?
            </span>
            {!selected && status === 'Live' && (
              <span
                className={'lock-time ' + (remaining < 2 ? 'soon' : '')}
                title="Picks close when the next over starts"
              >
                <LockKeyhole size={12} />
                {remaining === 0
                  ? 'Next ball'
                  : remaining === 1
                    ? '1 ball left'
                    : remaining + ' balls left'}
              </span>
            )}
          </p>
          <div className="options">
            {buckets.map((bucket, index) => (
              <button
                key={bucket}
                onClick={() => predict(bucket)}
                disabled={busy || !!selected || status !== 'Live'}
                aria-pressed={selected?.bucket === bucket}
                className={selected?.bucket === bucket ? 'picked' : ''}
              >
                {bucket.replace('-', '–')}
                {votes > 0 && <small>{Math.round((counts[index] * 100) / votes)}%</small>}
              </button>
            ))}
          </div>
          {votes > 0 && (
            <div className="consensus">
              {votes} fan {votes === 1 ? 'pick' : 'picks'} · Live split
            </div>
          )}
        </>
      ) : (
        <p>Final over in progress. Predictions reopen next match.</p>
      )}
      <div className="points" role="status">
        {selected ? (
          <>
            <LockKeyhole size={14} />
            Prediction saved · {selected.bucket} runs
          </>
        ) : locked ? (
          <>
            <LockKeyhole size={14} />
            Over {locked.over} locked · {locked.bucket} runs
          </>
        ) : (
          <>
            <span>
              <b>+10</b> correct
            </span>
            <i />
            <span>
              <b>+3</b> adjacent bucket
            </span>
          </>
        )}
      </div>
      {settled && (
        <div className="earned">
          <span>
            Over {settled.over} · Picked {settled.bucket}
            {settled.actual != null ? ' · Scored ' + settled.actual : ''}
          </span>
          <strong>+{settled.points} pts</strong>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
type Recognition = {
  lang: string
  start: () => void
  abort: () => void
  onresult: (e: { results: { transcript: string }[][] }) => void
  onerror: () => void
  onend: () => void
}
type VoiceWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}
const Speech =
  (window as VoiceWindow).SpeechRecognition || (window as VoiceWindow).webkitSpeechRecognition
export function Fans({
  live,
  login,
  ask,
  switchTab,
  replay,
}: Props & { ask: boolean; switchTab: (ask: boolean) => void; replay: (seq: number) => void }) {
  const { messages, user, status } = live
  const [chat, setChat] = useState(''),
    [question, setQuestion] = useState(''),
    [error, setError] = useState('')
  const [speaking, speak] = useState<number | null>(null)
  const [language, setLanguage] = useState('en-IN')
  const [qa, setQa] = useState<(MatchReply & { question: string })[]>([])
  const [busy, setBusy] = useState(false),
    [listening, setListening] = useState(false)
  const [unread, setUnread] = useState(0)
  const voice = useRef<Recognition | null>(null),
    box = useRef<HTMLDivElement>(null),
    follow = useRef(true)
  const lastMessage = useRef(messages.at(-1)?.id)
  const text = ask ? question : chat,
    setText = ask ? setQuestion : setChat
  useEffect(() => {
    setError('')
    follow.current = true
    setUnread(0)
    return () => voice.current?.abort()
  }, [ask])
  useEffect(() => {
    const el = box.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
    else if (!ask && lastMessage.current !== messages.at(-1)?.id) setUnread((n) => n + 1)
    lastMessage.current = messages.at(-1)?.id
  }, [messages.at(-1)?.id, qa, ask, busy])
  function readAnswer(text: string, id: number) {
    window.dispatchEvent(new Event('kb-stop-audio'))
    speechSynthesis.cancel()
    if (speaking === id) {
      speak(null)
      return
    }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-IN'
    utterance.onend = () => speak((old) => (old === id ? null : old))
    utterance.onerror = (event) => {
      if (!['interrupted', 'canceled'].includes(event.error))
        setError('Audio playback is unavailable on this device.')
      speak((old) => (old === id ? null : old))
    }
    speak(id)
    speechSynthesis.speak(utterance)
  }
  useEffect(() => {
    if (!ask) {
      window.speechSynthesis?.cancel()
      speak(null)
    }
  }, [ask])
  function mic() {
    if (listening) {
      voice.current?.abort()
      return
    }
    if (!Speech) return
    window.dispatchEvent(new Event('kb-stop-audio'))
    window.speechSynthesis?.cancel()
    setError('')
    const r = (voice.current = new Speech())
    r.lang = language
    r.onresult = (e) => setQuestion(e.results[0][0].transcript)
    r.onerror = () =>
      setError('Voice input unavailable. Check microphone access or type your question.')
    r.onend = () => setListening(false)
    setListening(true)
    try {
      r.start()
    } catch {
      setError('Microphone unavailable. Type your question instead.')
      setListening(false)
    }
  }
  async function react(reaction: Reaction) {
    if (!user) return login()
    setError('')
    try {
      await api(path + '/reactions', { reaction, cycle: live.snapshot!.game.cycle })
    } catch (e) {
      setError((e as Error).message)
    }
  }
  async function send(value: string) {
    if (busy) return
    if (!ask && !user) return login()
    if (!value.trim() || busy) return
    setError('')
    setBusy(true)
    follow.current = true
    try {
      if (ask) {
        const previous = qa.findLast((p) => p.kind !== 'message')
        const context = previous
          ? { asOf: previous.replaySeq ?? previous.asOf, player: previous.player }
          : undefined
        const res = await api<MatchReply>(path + '/ask', { question: value, context })
        setQa((old) => [...old.slice(-9), { ...res, question: value }])
        setQuestion('')
      } else {
        await api(path + '/chat', { text: value })
        setChat('')
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel fans" id="fans">
      <div className="fan-tabs">
        <button
          aria-pressed={!ask}
          className={!ask ? 'chosen' : ''}
          disabled={busy}
          onClick={() => switchTab(false)}
        >
          <MessageCircle />
          Fan chat
        </button>
        <button
          aria-pressed={ask}
          className={ask ? 'chosen' : ''}
          disabled={busy}
          onClick={() => switchTab(true)}
        >
          <Sparkles />
          Ask the match
        </button>
      </div>
      <div
        className="messages"
        tabIndex={0}
        ref={box}
        role="log"
        aria-label={ask ? 'Match questions' : 'Fan chat'}
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 50
          if (follow.current) setUnread(0)
        }}
      >
        {ask ? (
          <>
            {!qa.length && (
              <div className="prompts">
                <Sparkles />
                <h3>Ask about this match</h3>
                {[
                  'Who is the top scorer?',
                  live.snapshot!.game.innings.length === 2
                    ? 'How many runs are needed?'
                    : 'What is the run rate?',
                  live.snapshot!.balls.some((b) => b.isWicket)
                    ? 'Who took the last wicket?'
                    : 'How many sixes so far?',
                ].map((q) => (
                  <button key={q} disabled={busy || status !== 'Live'} onClick={() => send(q)}>
                    {q}
                  </button>
                ))}
              </div>
            )}
            {qa.map((p, k) => (
              <article key={k} className="qa">
                <strong>{p.question}</strong>
                <p>{p.answer}</p>
                <div className="answer-controls">
                  {p.kind !== 'message' && (
                    <button className="link" onClick={() => replay(p.replaySeq ?? p.asOf)}>
                      <PlayCircle size={16} />
                      Match {p.cycle} · {p.replaySeq ? 'Replay' : 'Through'} ball #
                      {p.replaySeq ?? p.asOf}
                    </button>
                  )}
                  {'speechSynthesis' in window && (
                    <button
                      aria-label={speaking === k ? 'Stop playback' : 'Read answer aloud'}
                      onClick={() => readAnswer(p.answer, k)}
                    >
                      {speaking === k ? <Square size={16} /> : <Volume2 size={17} />}
                    </button>
                  )}
                </div>
              </article>
            ))}
            {busy && <p>Checking the scorecard…</p>}
          </>
        ) : messages.length ? (
          messages.map((m) => (
            <article key={m.id} className="msg">
              <span className={'avatar a' + (m.name.charCodeAt(0) % 4)}>
                {m.name[0]?.toUpperCase()}
              </span>
              <div>
                <strong>{m.name}</strong>
                <time>
                  {new Date(m.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
                <p>{m.text}</p>
              </div>
            </article>
          ))
        ) : (
          <div className="empty">
            <div className="bubbles">
              <MessageCircle />
              <MessageCircle />
            </div>
            <h3>Start the conversation</h3>
            <p>Be the first to cheer on your team.</p>
          </div>
        )}
      </div>
      {!ask && (
        <div className="reactions" aria-label="Match reactions" role="group">
          {reactionNames.map((r, j) => {
            const Icon = [HandHeart, Flame, ThumbsUp][j]
            const n = live.snapshot!.cheers?.[r] || 0
            return (
              <button key={r} disabled={status !== 'Live'} onClick={() => react(r)}>
                <Icon size={17} />
                {r}
                <strong key={n}>{n}</strong>
              </button>
            )
          })}
        </div>
      )}
      {unread > 0 && !ask && (
        <button
          className="link"
          onClick={() => {
            box.current!.scrollTop = box.current!.scrollHeight
            setUnread(0)
          }}
        >
          {unread} new messages ↓
        </button>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {ask && Speech && (
        <div className="voice-lang">
          <label>
            Voice input{' '}
            <select
              aria-label="Voice input language"
              disabled={listening}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              <option value="en-IN">English</option>
              <option value="hi-IN">हिन्दी</option>
            </select>
          </label>
          <span>Answers in English</span>
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          void send(text)
        }}
      >
        <input
          value={text}
          maxLength={300}
          readOnly={busy}
          disabled={status !== 'Live'}
          onChange={(e) => setText(e.target.value)}
          aria-label={ask ? 'Match question' : 'Chat message'}
          placeholder={
            listening
              ? 'Listening…'
              : busy
                ? 'Sending…'
                : ask
                  ? 'Ask a question…'
                  : !user
                    ? 'Sign in to chat…'
                    : 'Write a message…'
          }
        />
        {ask && Speech && (
          <button
            type="button"
            disabled={busy || status !== 'Live'}
            aria-label="Voice question"
            aria-pressed={listening}
            className={listening ? 'listening' : ''}
            onClick={mic}
          >
            <Mic size={19} />
          </button>
        )}
        <button
          aria-label={ask ? 'Ask question' : 'Send message'}
          className="primary"
          disabled={busy || status !== 'Live' || ((ask || !!user) && !text.trim())}
        >
          <SendHorizontal size={18} />
        </button>
      </form>
    </section>
  )
}
