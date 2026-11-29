import { lazy, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarDays, Cloud, House, List, Settings2, Upload } from 'lucide-react';
import { metrics, monthName, monthEnd } from './finance.js';
import { sync, useLedger } from './store.js';
import { CashflowSummary, MonthlyBudget, RecentActivity, Transactions } from './views.jsx';
import { BudgetForm, Import, Settings, TransactionEditor, TransactionForm } from './forms.jsx';
import './style.css';

const Analytics = lazy(() => import('./analytics.jsx'));

const tabs = [
  ['home', 'Home', 'New transaction', House],
  ['transactions', 'Transactions', 'Transactions', List],
  ['budget', 'Monthly budget', 'Monthly budget', CalendarDays],
  ['import', 'Import', 'Import statement', Upload],
  ['settings', 'Settings', 'Settings & Rules', Settings2]
];

function App() {
  const ledger = useLedger();
  if (!ledger.account) {
    const params = new URLSearchParams(location.search);
    const errors = new Map([
      ['session', 'Your browser lost the sign-in session. Start again from this tab and allow cookies for Ledger.'],
      ['google', 'Google did not authorize sign-in. Try again with an account that has access to Ledger.'],
      ['configuration', 'Ledger could not connect to Google sign-in.'],
      ['exchange', 'Google could not verify this sign-in attempt. Start again from Ledger.'],
      ['redirect', 'Google rejected Ledger’s callback address.'],
      ['verification', 'Google rejected Ledger’s sign-in verification code.'],
      ['used', 'Google says this sign-in was already used. Select Continue with Google to start a fresh attempt.'],
      ['expired', 'The sign-in expired. Select Continue with Google to start a fresh attempt.'],
      ['code', 'Google rejected the code it returned to Ledger.'],
      ['request', 'Google rejected Ledger’s sign-in request.'],
      ['provider', 'Ledger could not get a response from Google sign-in. Try again shortly.'],
      ['profile', 'Ledger could not verify your Google email address.'],
      ['storage', 'Google verified your account, but Ledger could not open it. Try again shortly.']
    ]);
    const error = params.get('sign_in') === 'failed'
      ? errors.get(params.get('reason')) || 'Google sign-in didn’t finish. Try again.'
      : '';
    return <main className="layout sign-in">
      <section className="card stack">
        <div className="brand"><img className="brand-mark" src="/ledger-mark.svg" width="34" height="34" alt=""/>Ledger</div>
        <h1>Sign in to Ledger</h1>
        {ledger.checking ? <p role="status">Checking your session…</p> : <>
          {error && <p role="alert" className="danger">{error}</p>}
          {ledger.status && <p role="status" className="muted">{ledger.status}</p>}
          {ledger.signInAvailable
            ? <a className="button primary" href={ledger.signInOrigin + '/api/auth/login'}>Continue with Google</a>
            : <><p className="muted">Google sign-in is unavailable.</p><button className="button subtle" onClick={() => sync()}>Try again</button></>}
        </>}
      </section>
    </main>;
  }
  return <Ledger key={ledger.account.id} ledger={ledger}/>;
}

function Ledger({ ledger }) {
  const [tab, setTab] = useState('home');
  const [darkMode, setDarkMode] = useState(() => document.documentElement.dataset.theme === 'dark');
  const [filter, setFilter] = useState('all');
  const [editor, setEditor] = useState(null);
  const [savedCount, setSavedCount] = useState(0);
  const [spendMonth, setSpendMonth] = useState('');
  const { data, account, pending, status } = ledger;
  const m = metrics(data);
  const months = [...new Set([m.month, ...data.transactions.map(row => row.date.slice(0, 7))
    .filter(month => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) && month < m.month)])].sort().reverse();
  const historical = Boolean(spendMonth && spendMonth !== m.month && months.includes(spendMonth));
  const analytics = historical && tab === 'home' ? metrics(data, monthEnd(spendMonth)) : m;
  const uncategorized = data.transactions.filter(row => row.category === 'Uncategorized').length;
  function changeTheme(next) {
    setDarkMode(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = next ? '#101725' : '#f0f3f8';
    try { localStorage.setItem('ledger-theme', next ? 'dark' : 'light'); } catch {}
  }
  function navigate(next) {
    setTab(next);
    window.scrollTo(0, 0);
  }
  return <>
    <header className="header"><div className="header-inner">
      <div className="brand"><img className="brand-mark" src="/ledger-mark.svg" width="34" height="34" alt=""/>Ledger</div>
      <button className={'sync-status ' + (status ? 'warn' : '')} onClick={() => navigate('settings')}>
        <Cloud size={15}/>{pending ? pending + ' pending' : status ? 'Sync issue' : 'Sync connected'}
      </button>
    </div></header>
    <main className="layout" id="main">
      {tab !== 'home' && <div className="page-title">
        <h1>{tabs.find(([id]) => id === tab)[2]}</h1>
        {tab === 'budget' && <p>{monthName(m.month)}</p>}
      </div>}
      {tab === 'home' && <div className="home">
        <section className="entry-panel" aria-labelledby="new-transaction-title">
          <h1 id="new-transaction-title">New transaction</h1>
          <TransactionForm key={savedCount} inline rules={data.rules} settings={data.settings}
            onSaved={() => setSavedCount(count => count + 1)}/>
          <p role="status" className="entry-status">{savedCount > 0 && <span key={savedCount}>Transaction saved.</span>}</p>
        </section>
        <section className="home-analytics stack" aria-labelledby="home-analytics-title">
          <div className="spread analytics-heading">
            <h2 id="home-analytics-title">Analytics</h2>
            <label className="field"><span>Spending month</span>
              <select value={analytics.month} onChange={event => setSpendMonth(event.target.value === m.month ? '' : event.target.value)}>
                {months.map(month => <option key={month} value={month}>{monthName(month)}</option>)}
              </select>
            </label>
          </div>
          <CashflowSummary m={analytics}/>
          <Suspense fallback={<p role="status" className="muted">Loading charts…</p>}>
            <Analytics key={analytics.month} m={analytics} historical={historical} edit={row => setEditor({ row })}/>
          </Suspense>
        </section>
        <RecentActivity rows={data.transactions} edit={row => setEditor({ row })}
          openTransactions={() => { setFilter('all'); navigate('transactions'); }}/>
      </div>}
      {tab === 'transactions' && <Transactions data={data} filter={filter} setFilter={setFilter} edit={row => setEditor({ row })}/>}
      {tab === 'budget' && <div className="monthly-budget">
        <MonthlyBudget m={m} settings={data.settings} openSplits={() => { setFilter('pending'); navigate('transactions'); }}/>
        <BudgetForm settings={data.settings}/>
      </div>}
      {tab === 'import' && <Import data={data}/>}
      {tab === 'settings' && <Settings darkMode={darkMode} changeTheme={changeTheme} balance={m.balance} addCredit={() => setEditor({ initialType: 'credit' })} data={data} account={account} pending={pending} status={status}/>}
    </main>
    <nav className="nav" aria-label="Main navigation"><div>
      {tabs.map(([id, label, , Icon]) => <button key={id} aria-current={id === tab ? 'page' : undefined} onClick={() => navigate(id)}>
        <span><Icon size={20}/>{id === 'transactions' && uncategorized > 0 && <b aria-label={uncategorized + ' uncategorized'}>{uncategorized > 99 ? '99+' : uncategorized}</b>}</span>{label}
      </button>)}
    </div></nav>
    {editor && <TransactionEditor {...editor} rules={data.rules} settings={data.settings} close={() => setEditor(null)}/>}
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(console.error));
}
