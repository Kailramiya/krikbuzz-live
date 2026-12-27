import { useEffect, useRef, useState } from 'react'
import { Headphones, Volume2 } from 'lucide-react'
import type { Ball } from '../shared/cricket'

function call(b: Ball) {
  const name = b.batter.split(' ').at(-1)
  if (b.isWicket) return name + ' out for ' + b.batterRuns + '!'
  if (b.outcome === 'Wd') return 'Wide ball.'
  if (b.outcome === 'Nb') return 'No ball. Free hit.'
  if (b.overEnd) return b.score.runs + ' for ' + b.score.wickets
  return (
    name + ', ' + ['dot ball', 'one run', 'two runs', 'three runs', 'four!', '', 'six!'][b.runs]
  )
}
export function AudioFeed({ ball, live }: { ball?: Ball; live: boolean }) {
  const [on, setOn] = useState(false)
  const [error, setError] = useState(false)
  const played = useRef(0)
  const ownsSpeech = useRef(false)
  function stop() {
    setOn(false)
    if (ownsSpeech.current) window.speechSynthesis?.cancel()
    ownsSpeech.current = false
  }
  useEffect(() => {
    window.addEventListener('kb-stop-audio', stop)
    return () => {
      window.removeEventListener('kb-stop-audio', stop)
      if (ownsSpeech.current) window.speechSynthesis?.cancel()
    }
  }, [])
  function announce(b: Ball) {
    played.current = b.seq
    speechSynthesis.cancel()
    const line = new SpeechSynthesisUtterance(call(b))
    line.lang = 'en-IN'
    line.rate = 1.15
    line.onerror = (e) => {
      if (!['interrupted', 'canceled'].includes(e.error)) {
        setError(true)
        setOn(false)
      }
    }
    ownsSpeech.current = true
    speechSynthesis.speak(line)
  }
  useEffect(() => {
    if (on && live && ball && ball.seq !== played.current) announce(ball)
  }, [on, live, ball?.seq])
  if (!('speechSynthesis' in window)) return null
  const title = on ? 'Stop audio commentary' : 'Listen to live deliveries'
  return (
    <>
      <button
        className="listen"
        title={title}
        aria-label={title}
        aria-pressed={on}
        disabled={!live || !ball}
        onClick={() => {
          if (on) {
            stop()
            return
          }
          if (ball) {
            setError(false)
            setOn(true)
            announce(ball)
          }
        }}
      >
        {on ? <Volume2 size={17} /> : <Headphones size={17} />}
        <span>{on ? 'Listening' : 'Listen'}</span>
      </button>
      {error && (
        <div className="toast" role="alert" onClick={() => setError(false)}>
          Audio unavailable on this device.{' '}
          <button aria-label="Dismiss audio message">Dismiss</button>
        </div>
      )}
    </>
  )
}
