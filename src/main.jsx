import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarDays, Cloud, House, List, Repeat, Settings2, ReceiptText, Wallet, Users, ArrowLeft, ArrowRight } from 'lucide-react';
import { inr, metrics, monthName, monthEnd } from './finance.js';
import { sync, useLedger } from './store.js';
import { CashflowSummary, MonthlyBudget, RecentActivity, Transactions } from './views.jsx';
import { AccountForm, BalanceSettings, BudgetForm, RecurringBills, Settings, TransactionEditor, TransactionForm } from './forms.jsx';
import './style.css';

const Analytics = lazy(() => import('./analytics.jsx'));

const tabs = [
  ['home', 'Home', 'New transaction', House, 'Home'],
  ['transactions', 'Transactions', 'Transactions', List, 'Activity'],
  ['budget', 'Monthly budget', 'Monthly budget', CalendarDays, 'Budget'],
  ['bills', 'Recurring bills', 'Recurring monthly bills', Repeat, 'Bills'],
  ['settings', 'Settings', 'Settings & Rules', Settings2, 'Settings']
];

const sampleWeeks = [1450, 2160, 1820, 2990];
const sampleTotal = sampleWeeks.reduce((total, amount) => total + amount, 0);

function Brand() {
  return <div className="brand"><img className="brand-mark" src="/ledger-statement-mark.svg" width="34" height="34" alt=""/>Ledger</div>;
}

function SpendingPreview() {
  return <figure className="welcome-statement" aria-labelledby="statement-title">
    <figcaption>
      <div><span id="statement-title">Spending this month</span><strong>{inr(sampleTotal)}</strong></div>
      <small>Sample data</small>
    </figcaption>
    <div className="statement-chart">
      <div className="statement-axis" aria-hidden="true"><span>₹3k</span><span>₹2k</span><span>₹1k</span><span>₹0</span></div>
      <ol className="statement-weeks" aria-label="Weekly spending">
        {sampleWeeks.map((amount, index) => <li key={amount}>
          <span className="sr-only">Week {index + 1}, {inr(amount)}</span>
          <div className="statement-column" aria-hidden="true">
            <span className="statement-fill" style={{ height: (amount / 3000) * 100 + '%', '--week': index }}/>
          </div>
          <span aria-hidden="true">Week {index + 1}</span>
        </li>)}
      </ol>
    </div>
    <dl className="statement-categories">
      <div><dt>Food & groceries</dt><dd>₹3,750</dd></div>
      <div><dt>Transport</dt><dd>₹2,860</dd></div>
      <div><dt>Shopping</dt><dd>₹1,810</dd></div>
    </dl>
  </figure>;
}

function SignedOut({ ledger }) {
  const [accountPage, setAccountPage] = useState(() => location.hash === '#account');
  const heading = useRef(null);
  const navigated = useRef(false);
  useEffect(() => {
    function onHashChange() {
      navigated.current = true;
      setAccountPage(location.hash === '#account');
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => {
    if (navigated.current) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [accountPage]);

  if (accountPage) return <main className="welcome-account" id="account" ref={heading} tabIndex={-1} aria-label="Ledger account">
    <div className="account-atmosphere" aria-hidden="true"/>
    <header className="welcome-header">
      <Brand/>
      <a className="account-back" href="#welcome"><ArrowLeft size={16} aria-hidden="true"/>Back to welcome</a>
    </header>
    <div className="welcome-account-inner">
      {ledger.checking ? <p role="status">Checking your session…</p> : <>
        {ledger.status && <p role="status" className="account-status muted">{ledger.status}</p>}
        <AccountForm onSignedIn={sync}/>
      </>}
    </div>
  </main>;

  return <main className="welcome" id="welcome" ref={heading} tabIndex={-1} aria-labelledby="welcome-title">
    <div className="welcome-inner">
      <header className="welcome-header"><Brand/></header>
      <div className="welcome-hero">
        <section className="welcome-intro" aria-labelledby="welcome-title">
          <h1 id="welcome-title">Make sense of your spending.</h1>
          <p>Your personal expense tracker in rupees.</p>
          <a className="button welcome-start" href="#account">Get started<ArrowRight size={19} aria-hidden="true"/></a>
        </section>
        <SpendingPreview/>
      </div>
      <ul className="welcome-features">
        <li><ReceiptText aria-hidden="true"/><span>Log expenses and match bank statements</span></li>
        <li><Wallet aria-hidden="true"/><span>Set budgets and see your daily allowance</span></li>
        <li><Users aria-hidden="true"/><span>Track who owes you for split expenses</span></li>
      </ul>
    </div>
  </main>;
}

function App() {
  const ledger = useLedger();
  return ledger.account ? <Ledger key={ledger.account.id} ledger={ledger}/> : <SignedOut ledger={ledger}/>;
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
      <Brand/>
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
      {tabs.map(([id, label, , Icon, shortLabel]) => <button key={id}
        aria-label={id === 'transactions' && uncategorized ? `${label}, ${uncategorized} uncategorized` : label} aria-current={id === tab ? 'page' : undefined} onClick={() => navigate(id)}>
        <span className="nav-icon" aria-hidden="true"><Icon size={20}/>{id === 'transactions' && uncategorized > 0 && <b>{uncategorized > 99 ? '99+' : uncategorized}</b>}</span><span className="nav-label"><span>{shortLabel}</span><span>{label}</span></span>
      </button>)}
    </div></nav>
    {editor && <TransactionEditor {...editor} rules={data.rules} settings={data.settings} close={() => setEditor(null)}/>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(console.error));
}
