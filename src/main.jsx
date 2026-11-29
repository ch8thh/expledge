import { lazy, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarDays, Cloud, House, List, Repeat, Settings2, ReceiptText, Wallet, Users } from 'lucide-react';
import { metrics, monthName, monthEnd } from './finance.js';
import { sync, useLedger } from './store.js';
import { CashflowSummary, MonthlyBudget, RecentActivity, Transactions } from './views.jsx';
import { AccountForm, BalanceSettings, BudgetForm, RecurringBills, Settings, TransactionEditor, TransactionForm } from './forms.jsx';
import './style.css';

const Analytics = lazy(() => import('./analytics.jsx'));

const tabs = [
  ['home', 'Home', 'New transaction', House],
  ['transactions', 'Transactions', 'Transactions', List],
  ['budget', 'Monthly budget', 'Monthly budget', CalendarDays],
  ['bills', 'Recurring bills', 'Recurring monthly bills', Repeat],
  ['settings', 'Settings', 'Settings & Rules', Settings2]
];

function App() {
  const ledger = useLedger();
  if (ledger.account) return <Ledger key={ledger.account.id} ledger={ledger}/>;
  return <main className="welcome">
    <section className="welcome-story" aria-labelledby="welcome-title">
      <div className="brand"><img className="brand-mark" src="/ledger-mark.svg" width="34" height="34" alt=""/>Ledger</div>
      <div className="welcome-intro">
        <h1 id="welcome-title">Know where your<br className="welcome-break"/> money goes.</h1>
        <p>Welcome to Ledger, your personal expense tracker in rupees.</p>
      </div>
      <figure className="welcome-statement">
        <figcaption><span>Spending this month</span><small>Sample statement</small></figcaption>
        <strong>₹8,420</strong>
        <div className="statement-bar" aria-hidden="true"><span/><span/><span/></div>
        <dl>
          <div><dt>Food & groceries</dt><dd>₹3,750</dd></div>
          <div><dt>Transport</dt><dd>₹2,860</dd></div>
          <div><dt>Shopping</dt><dd>₹1,810</dd></div>
        </dl>
      </figure>
      <ul className="welcome-features">
        <li><ReceiptText aria-hidden="true"/>Log expenses and match bank statements</li>
        <li><Wallet aria-hidden="true"/>Set budgets and see your daily allowance</li>
        <li><Users aria-hidden="true"/>Track who owes you for split expenses</li>
      </ul>
    </section>
    <section className="welcome-account" aria-label="Ledger account">
      <div className="welcome-account-inner">
        {ledger.checking ? <p role="status">Checking your session…</p> : <>
          {ledger.status && <p role="status" className="account-status muted">{ledger.status}</p>}
          <AccountForm onSignedIn={sync}/>
        </>}
      </div>
    </section>
  </main>;
}

function Ledger({ ledger }) {
  const [tab, setTab] = useState(() => ['restore', 'gmail'].some(key => new URLSearchParams(location.search).has(key)) ? 'settings' : 'home');
  const [darkMode, setDarkMode] = useState(() => document.documentElement.dataset.theme === 'dark');
  const [filter, setFilter] = useState('all');
  const [editor, setEditor] = useState(null);
  const [savedCount, setSavedCount] = useState(0);
  const [spendMonth, setSpendMonth] = useState('');
  const { data, account, pending, status, syncing, statementAiAvailable } = ledger;
  const m = metrics(data);
  const months = [...new Set([m.month, ...data.transactions.map(row => row.date.slice(0, 7))
    .filter(month => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) && month < m.month)])].sort().reverse();
  const historical = Boolean(spendMonth && spendMonth !== m.month && months.includes(spendMonth));
  const analytics = historical && tab === 'home' ? metrics(data, monthEnd(spendMonth)) : m;
  const uncategorized = data.transactions.filter(row => row.category === 'Uncategorized').length;
  function changeTheme(next) {
    setDarkMode(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = next ? '#1b161a' : '#f2ede6';
    try { localStorage.setItem('ledger-theme', next ? 'dark' : 'light'); } catch {}
  }
  function navigate(next) {
    setTab(next);
    window.scrollTo(0, 0);
  }
  return <div className="ledger-shell">
    <header className="header"><div className="header-inner">
      <div className="brand"><img className="brand-mark" src="/ledger-mark.svg" width="34" height="34" alt=""/>Ledger</div>
      <button className={'sync-status ' + (status ? 'warn' : '')} onClick={() => sync()} disabled={syncing}>
        <Cloud size={15} aria-hidden="true"/>{syncing ? 'Syncing…' : 'Sync now'}
      </button>
      <span className="sr-only" role="status">{status || (pending ? pending + ' changes pending' : '')}</span>
    </div></header>
    <main className={'layout layout-' + tab} id="main">
      {tab !== 'home' && <div className="page-title">
        <h1>{tabs.find(([id]) => id === tab)[2]}</h1>
        {tab === 'budget' && <p>{monthName(m.month)}</p>}
      </div>}
      {tab === 'home' && <div className="home">
        <section className="entry-panel" aria-labelledby="new-transaction-title">
          <div className="entry-heading"><h1 id="new-transaction-title">New transaction</h1><ReceiptText size={24} aria-hidden="true"/></div>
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
        <div className="budget-balance">
          <BalanceSettings balance={m.balance} balancePin={data.settings.balancePin} addCredit={() => setEditor({ initialType: 'credit' })}/>
        </div>
      </div>}
      {tab === 'bills' && <RecurringBills settings={data.settings}/>}
      {tab === 'settings' && <Settings statementAiAvailable={statementAiAvailable} darkMode={darkMode} changeTheme={changeTheme} data={data} account={account} pending={pending} status={status}/>}
    </main>
    <nav className="nav" aria-label="Main navigation"><div>
      {tabs.map(([id, label, , Icon]) => <button key={id} aria-current={id === tab ? 'page' : undefined} onClick={() => navigate(id)}>
        <span><Icon size={20}/>{id === 'transactions' && uncategorized > 0 && <b aria-label={uncategorized + ' uncategorized'}>{uncategorized > 99 ? '99+' : uncategorized}</b>}</span>{label}
      </button>)}
    </div></nav>
    {editor && <TransactionEditor {...editor} rules={data.rules} settings={data.settings} close={() => setEditor(null)}/>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(console.error));
}
