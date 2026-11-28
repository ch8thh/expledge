import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, ChevronRight, Wallet, Plus, Users, TrendingUp } from 'lucide-react';
import { categories } from './domain.js';
import { inr } from './finance.js';

const colors = ['#79c9ae','#94a8e1','#e3af72','#ba9fda','#81b9cd','#d896a5','#a8bb7c','#71717a'];
export const categoryColor = name => colors[categories.indexOf(name)] || colors[7];
const tone = ratio => ratio >= .9 ? 'danger' : ratio >= .75 ? 'warn' : 'good';

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}
export function Progress({ value, total, name }) {
  const ratio = total > 0 ? value / total : 0;
  return <div className={'track ' + tone(ratio)} role="progressbar" aria-label={name} aria-valuenow={Math.round(Math.min(1, ratio) * 100)}>
    <span style={{ width: Math.min(100, ratio * 100) + '%' }} />
  </div>;
}
export function Dashboard({ m, settings, addCredit, calibrate, openSettings, openSplits, rows, edit, addExpense, openTransactions }) {
  const utilization = m.budget ? m.spent / m.budget : 0;
  const delta = m.budget - m.forecast;
  const previous = m.previousSpend ? Math.round((m.forecast / m.previousSpend - 1) * 100) : null;
  const recent = [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp)).slice(0, 5);
  return <div className="dispatch">
    <section className="allowance" aria-labelledby="allowance-title">
      <h2 id="allowance-title">Safe daily spending</h2>
      <strong className="allowance-value">{m.budget ? inr(m.safe) : 'Set a budget'}</strong>
      {m.budget ? <div className="allowance-scale">
        <Progress value={m.spent} total={m.budget} name="Monthly budget used"/>
        <div className="spread"><span>{inr(m.spent)} spent</span><span>{inr(m.budget)} monthly limit</span></div>
      </div> : <p>Set a monthly budget to calculate your daily allowance.</p>}
      {!m.budget && <button className="button allowance-action" onClick={openSettings}>Set monthly budget</button>}
    </section>
    <section className="hero">
      <div className="hero-label"><span className="icon-box"><Wallet size={17}/></span>Total available balance</div>
      <div className="balance">{inr(m.balance)}</div>
      <div className="actions">
        <button className="button primary" onClick={addCredit}><ArrowDownLeft size={16}/> Credit</button>
        <button className="button subtle" onClick={calibrate}>Recalibrate balance</button>
      </div>
    </section>
    <div className="summary">
      <div className="card"><span>Spent</span><strong className="danger">{inr(m.spent)}</strong></div>
      <div className="card"><span>Credited</span><strong className="good">{inr(m.credited)}</strong></div>
      <div className="card"><span>Net cashflow</span><strong>{inr(m.credited - m.debits)}</strong></div>
    </div>
    <section className="activity" aria-labelledby="activity-title">
      <div className="spread"><h2 id="activity-title">Recent activity</h2><button className="text-button" onClick={openTransactions}>View all <ChevronRight size={15}/></button></div>
      {recent.length ? <TransactionList rows={recent} edit={edit}/> : <div className="activity-empty">
        <h3>No transactions yet</h3>
        <p>Log a purchase or import a bank statement to see it here.</p>
        <button className="button subtle" onClick={addExpense}><Plus size={16}/> Add transaction</button>
      </div>}
    </section>
    <div className="dispatch-detail stack">
      <section className="card stack">
        <div className="spread"><h2>Monthly budget</h2><button className="text-button" onClick={openSettings}>{m.budget ? 'Edit' : 'Set budget'}</button></div>
        {m.budget ? <>
          <div className="spread muted"><span><strong className="bright">{inr(m.spent)}</strong> of {inr(m.budget)}</span><strong className={tone(utilization)}>{Math.round(utilization * 100)}%</strong></div>
          <div className="budget-detail"><div><span>{m.remaining < 0 ? 'Over budget' : 'Remaining'}</span><strong>{inr(Math.abs(m.remaining))}</strong></div></div>
        </> : <p className="muted">Set a monthly limit to see your remaining budget and daily allowance.</p>}
        {Object.entries(settings.categoryBudgets).filter(([, limit]) => limit > 0).map(([name, limit]) => {
          const actual = m.breakdown.find(item => item.name === name)?.value || 0;
          return <div className="stack tight" key={name}><div className="spread muted"><span>{name}</span><span>{inr(actual)} / {inr(limit)}</span></div><Progress value={actual} total={limit} name={name}/></div>;
        })}
      </section>
      <section className="card stack">
        <div className="spread"><h2>End-of-month forecast</h2><TrendingUp size={18} className="muted"/></div>
        <strong className="big">{inr(m.forecast)}</strong>
        {m.budget > 0 && <span className={'chip ' + (delta >= 0 ? 'good' : 'danger')}>{delta >= 0 ? 'On track to finish ' + inr(delta) + ' under budget' : 'Projected to exceed budget by ' + inr(-delta)}</span>}
        {previous != null && <span className="muted">{previous > 0 ? '+' : ''}{previous}% vs. last month’s spend</span>}
        <p className="muted">{inr(m.burn)}/day run rate · {inr(m.outliers)} one-offs · {inr(m.fixed)} upcoming bills</p>
      </section>
      <button className="card spread split-link" onClick={openSplits}><span><Users size={17}/> Pending split settlements</span><strong>{inr(m.pending)}</strong><ChevronRight size={15}/></button>
    </div>
  </div>;
}

export function TransactionList({ rows, edit }) {
  if (!rows.length) return <Empty>No transactions here yet.</Empty>;
  return <ul className="transaction-list">
    {[...rows].sort((a,b) => b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp)).map(row => {
      const Icon = row.type === 'credit' ? ArrowDownLeft : row.type === 'debit' ? ArrowUpRight : ArrowLeftRight;
      return <li key={row.id}><button onClick={() => edit(row)} className="transaction">
        <span className="icon-box"><Icon size={18}/></span>
        <span className="transaction-copy"><strong>{row.merchant}</strong><small>{row.category} · {row.date.slice(8)}/{row.date.slice(5,7)}{row.isPendingSplit ? ' · Split pending' : ''}{row.isOutlier ? ' · One-off' : ''}</small></span>
        <span className={'transaction-amount ' + (row.type === 'credit' ? 'good' : row.type === 'debit' ? 'danger' : 'muted')}>{row.type === 'credit' ? '+' : row.type === 'debit' ? '−' : ''}{inr(row.amount)}
          {row.myShareAmount != null && <small>{inr(row.myShareAmount)} mine</small>}</span>
        <ChevronRight size={14} className="muted"/>
      </button></li>;
    })}
  </ul>;
}

export function Transactions({ data, filter, setFilter, edit }) {
  const [query, setQuery] = useState('');
  const rows = data.transactions.filter(row => (filter === 'all' || (filter === 'pending' ? row.isPendingSplit : row.category === filter))
    && (row.merchant + ' ' + row.rawNarration).toLowerCase().includes(query.toLowerCase()));
  return <div className="stack">
    <input type="search" aria-label="Search transactions" placeholder="Search merchant or note" value={query} onChange={e => setQuery(e.target.value)}/>
    <div className="filter-list" aria-label="Transaction filters">
      {[['all','All'],['Uncategorized','Uncategorized triage'],['pending','Pending splits']].map(([id, label]) =>
        <button className={'button subtle ' + (filter === id ? 'selected' : '')} key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
    </div>
    <TransactionList rows={rows} edit={edit}/>
  </div>;
}
