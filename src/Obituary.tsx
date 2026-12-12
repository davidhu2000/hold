import { useState } from 'react'
import { Check, Copy, Share2 } from 'lucide-react'
import type { Obituary } from '../shared'

const causes = {
  release: 'Everyone let go.',
  timeout: 'The last finger ran out of time.',
  disconnect: 'The last holder lost connection.',
}

export function lifetime(ms: number) {
  if (ms < 1000) return ms + ' ms'
  const seconds = Math.floor(ms / 1000)
  const amounts = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
  return amounts.map((n, i) => n ? n + ['d', 'h', 'm', 's'][i] : '').filter(Boolean).join(' ')
}

function Grave() {
  return <svg className="grave" viewBox="0 0 40 30" aria-hidden="true" shapeRendering="crispEdges">
    <path fill="#26252c" d="M14 1h10v2h4v3h2v18h3v3h5v2H2v-2h6v-3h2V6h2V3h2z"/>
    <path fill="#83828d" d="M15 3h8v2h4v2h1v17H12V7h1V5h2zM10 26h21v1H10z"/>
    <path fill="#cdcbd0" d="M15 3h7v2h2v2h2v17H12V7h1V5h2z"/>
    <path fill="#fff" d="M15 3h7v1h-7zM13 5h2v2h-2zM12 7h1v15h-1z"/>
    <path fill="#393841" fillRule="evenodd" d="M14 10h3v4h-1v1h1v2h-1v-2h-1v2h-1zm1 1v2h1v-2zM18 10h2v1h-.5v5h.5v1h-2v-1h.5v-5H18zM21 10h3v4h-2v3h-1zm1 1v2h1v-2z"/>
    <path fill="#676773" d="M15 19h8v1h-8zm2 2h4v1h-4z"/>
    <path fill="#479659" d="M30 27v-6h1v3h2v-2h2v3h-3v2zm-3-5h2v2h-2zM5 24h2v3H5zm-2-2h2v2H3z"/>
    <path fill="#f5422e" d="M29 16h3v2h2v2h-2v2h-3v-2h-2v-2h2z"/>
    <path fill="#ffda72" d="M30 18h1v2h-1z"/>
  </svg>
}

export function Memorial({ streak }: { streak: Obituary }) {
  const [copied, setCopied] = useState(false)
  const { id, duration, ended, people, countries, saves, cause, yours } = streak
  const url = location.origin + location.pathname + '#rip-' + id
  const title = 'RIP Streak #' + id
  const text = [
    '🪦 ' + title + ' · ' + lifetime(duration),
    people && people + (people === 1 ? ' person' : ' people') +
      (countries && countries > 1 ? ' across ' + countries + ' countries' : '') + ' kept it alive.',
    saves ? saves + (saves === 1 ? ' last-second save.' : ' last-second saves.') : '',
    cause && causes[cause],
    'Can we beat it?',
  ].filter(Boolean).join('\n')

  async function copy() {
    const message = text + '\n' + url
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy obituary', message)
    }
  }

  async function share() {
    try {
      await navigator.share({ title, text, url })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy()
    }
  }

  return <div className="memorial">
    <Grave />
    <div className="epitaph">In loving memory</div>
    <h2 id="title">Streak #{id}</h2>
    <time dateTime={new Date(ended).toISOString()}>{new Date(ended).toLocaleString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
    })}</time>
    <div className="lifespan">{lifetime(duration)}</div>
    {people !== null && <div className="ledger">
      <div>Contributors <b>{people.toLocaleString()}</b></div>
      {countries !== null && <div>Countries <b>{countries.toLocaleString()}</b></div>}
      <div>Last-second saves <b>{saves}</b></div>
      {yours !== null && <div className="yours">You held for <b>{lifetime(yours)}</b></div>}
    </div>}
    {cause ? <p><em>{causes[cause]}</em></p> : <p className="note">Only the duration was recorded for this streak.</p>}
    <div className="memorial-actions">
      <button onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy obituary'}</button>
      {typeof navigator.share === 'function' && <button onClick={share}><Share2 />Share</button>}
    </div>
  </div>
}
