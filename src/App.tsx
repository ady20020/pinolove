import { useMemo, useState } from 'react'
import {
  DEFAULT_LOOK_MESSAGE,
  hidesterBrowseUrl,
} from './config/hidesterUrls'
import {
  DEFAULT_MESSAGE_INTERVAL_MS,
  generateInterestLoopFromBrowseCurl,
  generateMessageLoopFromBrowseCurl,
} from './utils/proxyBrowseScripts'
import './App.css'

const INTEREST_DELAY_MS = 200

function parseSkipPositions(raw: string): number[] {
  return raw
    .split(/[\s,]+/)
    .map(s => parseInt(s, 10))
    .filter(n => !isNaN(n) && n >= 1)
}

export default function App() {
  const [browseCurl, setBrowseCurl] = useState('')
  const [skipInput, setSkipInput] = useState('')
  const [skipContacted, setSkipContacted] = useState(true)
  const [skipPremium, setSkipPremium] = useState(true)

  const skipPositions = useMemo(() => parseSkipPositions(skipInput), [skipInput])

  const interestR = useMemo(
    () =>
      browseCurl.trim()
        ? generateInterestLoopFromBrowseCurl(browseCurl, INTEREST_DELAY_MS, skipPositions, skipContacted, skipPremium)
        : null,
    [browseCurl, skipPositions, skipContacted, skipPremium],
  )
  const messageR = useMemo(
    () =>
      browseCurl.trim()
        ? generateMessageLoopFromBrowseCurl(
            browseCurl,
            DEFAULT_MESSAGE_INTERVAL_MS,
            skipPositions,
            skipContacted,
            skipPremium,
          )
        : null,
    [browseCurl, skipPositions, skipContacted, skipPremium],
  )

  const interestScript = interestR?.ok ? interestR.script : ''
  const interestErr = interestR && !interestR.ok ? interestR.error : null
  const messageScript = messageR?.ok ? messageR.script : ''
  const messageErr = messageR && !messageR.ok ? messageR.error : null

  async function copy(s: string) {
    if (!s) return
    try {
      await navigator.clipboard.writeText(s)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="app app-minimal">
      <header className="header">
        <h1 className="title">Hidester — from one browse curl</h1>
        <p className="subtitle">
          Paste your <strong>Copy as cURL</strong> for{' '}
          <code>https://proxy.hidester.one/browse.php?…</code> (GET). The app
          only generates <strong>Console</strong> snippets: open a tab on the{' '}
          <a href={hidesterBrowseUrl()} target="_blank" rel="noreferrer">
            same proxy
          </a>
          &nbsp;while logged in, DevTools → Console, paste, Enter. Default DM
          copy is in <code>src/config/hidesterUrls.ts</code> (
          <code>DEFAULT_LOOK_MESSAGE</code>).
        </p>
        <pre className="message-preview" aria-label="Default message text">
          {DEFAULT_LOOK_MESSAGE}
        </pre>
      </header>

      <section className="panel">
        <label className="label" htmlFor="browse-curl">
          Your browse GET curl
        </label>
        <textarea
          id="browse-curl"
          className="textarea textarea-tall"
          spellCheck={false}
          placeholder={'curl \'https://proxy.hidester.one/browse.php?…\' \\\n  -H \'accept: …\' \\\n  -b \'…\' …'}
          value={browseCurl}
          onChange={(e) => setBrowseCurl(e.target.value)}
          rows={12}
        />
        <p className="hint">
          Nothing runs on <code>localhost</code> — only scripts you copy, run
          on <code>proxy.hidester.one</code>.
        </p>
      </section>

      <section className="panel">
        <label className="label" htmlFor="skip-positions">
          Skip positions (optional)
        </label>
        <input
          id="skip-positions"
          type="text"
          className="text-input"
          placeholder="e.g. 1 2 6"
          value={skipInput}
          onChange={(e) => setSkipInput(e.target.value)}
        />
        <p className="hint">
          Space or comma separated 1-based position numbers. Those positions in the
          browse results will be skipped in both the interest loop and message loop.
          {skipPositions.length > 0 && (
            <> &mdash; currently skipping: <strong>{skipPositions.join(', ')}</strong></>
          )}
        </p>
      </section>

      <section className="panel">
        <h2 className="h2">Profile pre-checks</h2>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={skipContacted}
            onChange={(e) => setSkipContacted(e.target.checked)}
          />
          Skip already-contacted profiles (has existing conversation)
        </label>
        <br />
        <label className="inline-check" style={{ marginTop: '0.5rem' }}>
          <input
            type="checkbox"
            checked={skipPremium}
            onChange={(e) => setSkipPremium(e.target.checked)}
          />
          Skip premium / popular profiles (can't send free messages)
        </label>
        <p className="hint">
          When checked, each profile is fetched via <code>ajaxy: true</code> before
          sending — adds one extra request per profile.
        </p>
      </section>

      <section className="panel">
        <h2 className="h2">1 — Interest (look) · 200 ms between each user</h2>
        <p className="hint">
          Fetches browse once, reads <code>thumbdata</code>, sends{' '}
          <code>type=interest</code> to every row (skips placeholder row if
          userid is 1000000/999999, plus any positions set above).
        </p>
        {interestErr ? <p className="err">{interestErr}</p> : null}
        <div className="row">
          <button
            type="button"
            className="btn small"
            disabled={!interestScript}
            onClick={() => void copy(interestScript)}
          >
            Copy
          </button>
        </div>
        <textarea
          className="textarea console-out"
          readOnly
          spellCheck={false}
          rows={20}
          value={interestScript}
          placeholder="Paste a valid browse GET curl…"
        />
      </section>

      <section className="panel">
        <h2 className="h2">
          2 — Message · {DEFAULT_MESSAGE_INTERVAL_MS} ms between rounds (10
          min + 2 s)
        </h2>
        <p className="hint">
          Loops: each round GETs browse again, takes <code>var hased</code> →{' '}
          <code>ufmcode=</code>, picks first username not in skip positions →{' '}
          <code>to=</code>, then waits. Stop:{' '}
          <code>window.__stopMsgAutoLoop = true</code>.
        </p>
        {messageErr ? <p className="err">{messageErr}</p> : null}
        <div className="row">
          <button
            type="button"
            className="btn small"
            disabled={!messageScript}
            onClick={() => void copy(messageScript)}
          >
            Copy
          </button>
        </div>
        <textarea
          className="textarea console-out"
          readOnly
          spellCheck={false}
          rows={22}
          value={messageScript}
          placeholder="Same browse curl…"
        />
      </section>
    </div>
  )
}
