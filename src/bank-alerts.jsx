import { useEffect, useState } from 'react';
import { inr } from './finance.js';
import { categorize, categoryNames } from './domain.js';
import { sync } from './store.js';

export default function BankAlerts({ accountId, data }) {
  const [result, setResult] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    fetch('/api/gmail/alerts').then(response => response.json()).then(data => {
      if (active && data.ok) setResult(data);
      else if (active) setStatus(data.error || 'Unable to load bank alerts.');
    }).catch(() => { if (active) setStatus('Unable to load bank alerts.'); });
    return () => { active = false; };
  }, [accountId]);

  async function action(payload) {
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch('/api/gmail/alerts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, ...payload })
      });
      const next = await response.json();
      if (!next.ok) throw Error(next.error || 'Unable to update bank alerts.');
      if (next.url) { location.assign(next.url); return; }
      const refreshed = await (await fetch('/api/gmail/alerts')).json();
      if (refreshed.ok) setResult(refreshed);
      if (payload.action !== 'disconnect') await sync();
    } catch (error) {
      setStatus(error.message);
    } finally { setBusy(false); }
  }
  const callback = new URLSearchParams(location.search).get('gmail');
  return <section id="gmail-alerts" className="card stack" aria-labelledby="gmail-alerts-title">
    <h2 id="gmail-alerts-title">Gmail bank alerts</h2>
    {callback === 'failed' && <p className="danger">Gmail connection didn’t finish. Try connecting again.</p>}
    {status && <p role="status">{status}</p>}
    {!result && !status && <p role="status">Loading bank alerts…</p>}
    {result && !result.available && <p className="muted">Gmail sync is unavailable on this deployment.</p>}
    {result?.available && <details open={!result.connection}>
      <summary>{result.connection ? 'Change Gmail connection' : 'Connect Gmail'}</summary>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void action({ action: 'connect', senders: String(form.get('senders')).split(','),
          days: Number(form.get('days')), consent: form.has('consent'), aiCategories: form.has('aiCategories') });
      }}>
        <p className="muted">Ledger reads inbox alerts only from the exact senders you enter. It saves transaction details and a duplicate check, while email bodies are processed temporarily and kept out of Gemini. You can disconnect whenever you like. Ledger’s use of Gmail data follows Google’s Limited Use requirements.</p>
        <label className="field"><span>Bank sender addresses, separated by commas</span>
          <input name="senders" defaultValue={result.connection?.senders.join(', ') ?? ''} required maxLength={804} autoCapitalize="none" spellCheck={false}/>
        </label>
        <label className="field"><span>Look back</span><select name="days" defaultValue="90">
          <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option>
        </select></label>
        <label className="check"><input type="checkbox" name="consent" required/>Allow Ledger to read the selected bank alerts now and in future scans.</label>
        {result.aiAvailable && <label className="check">
          <input type="checkbox" name="aiCategories" defaultChecked={result.connection?.aiCategories}/>
          Send cleaned merchant names and category labels to Gemini when my rules can’t categorize an alert.
        </label>}
        <button className="button primary" disabled={busy}>Connect Gmail</button>
      </form>
    </details>}
    {result?.connection && <>
      <p className="muted">{result.connection.status || (result.connection.lastScan ? 'Automatic scans are on.' : 'Waiting for the first scan.')}</p>
      <div className="actions">
        <button className="button subtle" disabled={busy || !result.available} onClick={() => action({ action: 'scan' })}>Scan now</button>
        <button className="button subtle" disabled={busy} onClick={() => action({ action: 'disconnect' })}>Disconnect Gmail</button>
      </div>
    </>}
    {result?.pending.length > 0 && <>
      <h3>Review bank alerts</h3>
      {result.pending.map(({ id, alert, matches }) => <form className="match stack tight" key={id} onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const choice = fields.get('match');
        void action({ action: 'resolve', id, skip: choice === 'skip',
          matchId: choice === 'new' || choice === 'skip' ? undefined : choice,
          category: choice === 'new' ? fields.get('category') : undefined });
      }}>
        <strong>{alert.merchant || 'Unknown merchant'} · {inr(alert.amount)}</strong>
        <span className="muted">{alert.type === 'credit' ? 'Credit' : 'Expense'} · {alert.date}{alert.certainDate ? '' : ' (email date)'}</span>
        <label className="field"><span>Action</span><select name="match" required defaultValue="">
          <option value="">Choose an action</option>
          {matches.map(row => <option value={row.id} key={row.id}>Match {row.merchant} · {row.date}</option>)}
          <option value="new">Add as a new transaction</option><option value="skip">Dismiss alert</option>
        </select></label>
        <label className="field"><span>Category for a new transaction</span>
          <select name="category" defaultValue={categorize(alert.merchant, data.rules).category}>
            {categoryNames(data.settings).map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <button className="button subtle" disabled={busy}>Apply</button>
      </form>)}
    </>}
  </section>;
}
