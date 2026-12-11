import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics as WebAnalytics } from '@vercel/analytics/react';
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
  return <div className="brand"><img className="brand-mark" src="/expledge-statement-mark.svg" width="34" height="34" alt=""/>Expledge</div>;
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
  const [page, setPage] = useState(() => location.hash.slice(1));
  const accountPage = page === 'account';
  const heading = useRef(null);
  const navigated = useRef(false);
  useEffect(() => {
    function onHashChange() {
      navigated.current = true;
      setPage(location.hash.slice(1));
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => {
    if (navigated.current) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [page]);

  if (page === 'privacy' || page === 'about' || page === 'contact') return <main className="welcome-account info-page" ref={heading} tabIndex={-1}>
    <header className="welcome-header"><Brand/><a className="account-back" href={ledger.account ? "#settings" : "#welcome"}><ArrowLeft size={16} aria-hidden="true"/>{ledger.account ? "Back to settings" : "Back to welcome"}</a></header>
    <article className="info-content">
      {page === 'about' ? <>
        <header className="info-intro">
          <p className="info-label">About Expledge</p>
          <h1>A clearer view of your money.</h1>
          <p>Expledge brings your everyday spending, budgets and bank statements together in one place. Built for tracking in Indian rupees, it helps you see where your money goes and plan what comes next.</p>
        </header>
        <div className="info-body">
          <section><h2>Know where it goes</h2><p>Record expenses, income and transfers as they happen. Use categories and rules to keep transactions organized, and track what others owe you from shared expenses.</p></section>
          <section><h2>Make room for what matters</h2><p>Set monthly and category budgets, keep recurring bills in view, and see a daily spending allowance and month-end forecast. Spending trends, merchant summaries and cash-flow history help you understand the bigger picture.</p></section>
          <section><h2>Make sense of statements</h2><p>Import a CSV or XLSX bank statement and review possible duplicates and matches before adding transactions. When available, optional AI suggestions can help categorize unfamiliar merchants.</p></section>
          <section><h2>Keep up on the go</h2><p>Install Expledge on your phone and sync your account across devices. While a verified session is open, offline changes wait on your device until they can sync. On a compatible iPhone, a Shortcut lets you log an expense with Back Tap or the Action Button.</p></section>
        </div>
        <footer className="info-end"><p>Want to know how your information is handled?</p><a href="#privacy">Read the privacy notice <ArrowRight size={16} aria-hidden="true"/></a></footer>
      </> : page === 'contact' ? <>
        <header className="info-intro"><p className="info-label">Get in touch</p><h1>Contact</h1><p>Questions, feedback or need a hand? Get in touch by email.</p></header>
        <div className="info-body"><section className="contact-details"><h2>Chaithanya K N</h2><p><a href="mailto:chaithanyakn1122@gmail.com">chaithanyakn1122@gmail.com</a></p></section></div>
      </> : <>
        <header className="info-intro">
          <p className="info-label">Privacy notice</p>
          <h1>Your data, explained.</h1>
          <p>This notice explains what Expledge stores, how your information is used, and what happens when you delete your account.</p>
        </header>
        <div className="info-body">
          <section><h2>Information you provide</h2><p>Your account contains a username and a salted password hash; your password is not stored as readable text. Expledge also stores the transactions, balances, budgets, categories, rules and settings you enter or import.</p></section>
          <section><h2>How your information is used</h2><p>Your account data is used to provide the app: to sign you in, show your spending and budgets, and sync your information across devices. A session cookie keeps you signed in.</p></section>
          <section><h2>Bank statements and AI suggestions</h2><p>CSV and XLSX statement files are read on your device. When you choose to import transactions, their details are synced to your account. If the optional AI feature is available and you request suggestions, cleaned merchant names and category labels are sent to Google Gemini for categorization.</p></section>
          <section><h2>Website analytics</h2><p>When you visit the Vercel-hosted site, Vercel Web Analytics collects website usage information, such as page views, approximate location and device information, to help understand traffic. It does not use third-party analytics cookies. Expledge does not send your username or transaction details as analytics events. <a href="https://vercel.com/docs/analytics/privacy-policy" target="_blank" rel="noopener noreferrer">Learn about Vercel Web Analytics privacy</a>.</p></section>
          <section><h2>Where information is stored</h2><p>Account data is stored in Cloudflare D1. When you use the Vercel-hosted site, Vercel serves the app and forwards account requests to Cloudflare. A local copy of your data and pending edits is also kept in your browser for offline use. Signing out leaves the local copy on that device so pending edits can resume after you sign in again. Someone with access to your device or browser storage may be able to read it.</p></section>
          <section><h2>Deleting your account</h2><p>In Settings, choose Delete account to remove your account data and disconnect Shortcuts. The local copy on the device used for deletion is also cleared. Copies on other devices are not automatically removed; clear the site data on each of those devices.</p></section>
          <section><h2>Questions about privacy</h2><p>If you have questions about your information or this notice, please visit the <a href="#contact">contact page</a>.</p></section>
        </div>
        <footer className="info-end"><p>Learn more about the app and what it does.</p><a href="#about">About Expledge <ArrowRight size={16} aria-hidden="true"/></a></footer>
      </>}
    </article>
  </main>;

  if (accountPage) return <main className="welcome-account" id="account" ref={heading} tabIndex={-1} aria-label="Expledge account">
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
      <footer className="welcome-footer"><a href="#about">About</a><a href="#privacy">Privacy</a><a href="#contact">Contact</a></footer>
    </div>
  </main>;
}

function App() {
  const ledger = useLedger();
  const [page, setPage] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const updatePage = () => setPage(location.hash.slice(1));
    window.addEventListener('hashchange', updatePage);
    return () => window.removeEventListener('hashchange', updatePage);
  }, []);
  const informationPage = ['about', 'privacy', 'contact'].includes(page);
  useEffect(() => {
    const landing = !ledger.account && !informationPage;
    if (landing) document.documentElement.dataset.landing = 'true';
    else delete document.documentElement.dataset.landing;
    document.querySelector('meta[name="theme-color"]').content = landing || document.documentElement.dataset.theme === 'dark' ? '#373737' : '#dfe1d8';
  }, [ledger.account, informationPage]);
  if (ledger.checking && !ledger.account) return <main className="startup-screen" role="status" aria-live="polite">
    <div className="startup-content"><img src="/expledge-statement-mark.svg" alt="" width="80" height="80"/><h1>Welcome to Expledge.</h1><p>Your money, in view.</p><span className="startup-indicator" aria-hidden="true"/></div>
  </main>;
  return ledger.account && !informationPage ? <Expledge key={ledger.account.id} ledger={ledger}/> : <SignedOut ledger={ledger}/>;
}

function Expledge({ ledger }) {
  const [tab, setTab] = useState(() => location.hash === '#settings' || new URLSearchParams(location.search).has('restore') ? 'settings' : 'home');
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
    document.querySelector('meta[name="theme-color"]').content = next ? '#373737' : '#dfe1d8';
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
          <div className="analytics-heading"><h2 id="home-analytics-title">Analytics</h2></div>
          <div className="analytics-month">
            <h3 id="spending-month-title">Spending month</h3>
            <select aria-labelledby="spending-month-title" value={analytics.month} onChange={event => setSpendMonth(event.target.value === m.month ? '' : event.target.value)}>
              {months.map(month => <option key={month} value={month}>{monthName(month)}</option>)}
            </select>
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
function sanitizeAnalyticsEvent(event) {
  try {
    const url = new URL(event.url);
    url.search = '';
    url.hash = '';
    return { ...event, url: url.toString() };
  } catch { return null; }
}
createRoot(document.getElementById('root')).render(<><App/><WebAnalytics beforeSend={sanitizeAnalyticsEvent}/></>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }).catch(console.error));
}
