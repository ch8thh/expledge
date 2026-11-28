import { lazy, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChartNoAxesColumnIncreasing, Plus, Cloud, LayoutDashboard, List, Settings2, Upload, Wallet } from 'lucide-react';
import { metrics, monthName } from './finance.js';
import { useLedger } from './store.js';
import { Dashboard, Transactions } from './views.jsx';
import { Calibrate, Import, Settings, TransactionForm } from './forms.jsx';
import './style.css';

const Analytics = lazy(() => import('./analytics.jsx'));

const tabs = [
  ['dashboard', 'Overview', 'Overview', LayoutDashboard],
  ['transactions', 'Transactions', 'Transactions', List],
  ['analytics', 'Analytics', 'Analytics', ChartNoAxesColumnIncreasing],
  ['import', 'Import', 'Import statement', Upload],
  ['settings', 'Settings', 'Settings & Rules', Settings2]
];

function App() {
  const [tab, setTab] = useState('dashboard');
  const [filter, setFilter] = useState('all');
  const [editor, setEditor] = useState(null);
  const [calibrate, setCalibrate] = useState(false);
  const { data, key, pending, status } = useLedger();
  const m = metrics(data);
  const uncategorized = data.transactions.filter(row => row.category === 'Uncategorized').length;
  function navigate(next) {
    setTab(next);
    window.scrollTo(0, 0);
  }
  return <>
    <header className="header"><div className="header-inner">
      <div className="brand"><span className="brand-mark"><Wallet size={19}/></span>Ledger</div>
      <button className={'sync-status ' + (status ? 'warn' : '')} onClick={() => navigate('settings')}>
        <Cloud size={15}/>{!key ? 'Connect Sheets' : pending ? pending + ' pending' : status ? 'Sync issue' : 'Sheets connected'}
      </button>
    </div></header>
    <main className="layout" id="main">
      <div className="page-title"><div><h1>{tabs.find(([id]) => id === tab)[2]}</h1>{['dashboard','analytics'].includes(tab) && <p>{monthName(m.month)}</p>}</div><button className="button primary add-transaction" aria-label="Add transaction" onClick={() => setEditor({})}><Plus size={19}/> <span>Add<span className="add-detail"> transaction</span></span></button></div>
      {tab === 'dashboard' && <Dashboard rows={data.transactions} edit={row => setEditor({ row })} addExpense={() => setEditor({})} openTransactions={() => { setFilter('all'); navigate('transactions'); }} m={m} settings={data.settings} addCredit={() => setEditor({ initialType: 'credit' })}
        calibrate={() => setCalibrate(true)} openSettings={() => navigate('settings')}
        openSplits={() => { setFilter('pending'); navigate('transactions'); }}/>}
      {tab === 'transactions' && <Transactions data={data} filter={filter} setFilter={setFilter} edit={row => setEditor({ row })}/>}
      {tab === 'analytics' && <Suspense fallback={<p role="status" className="muted">Loading charts…</p>}>
        <Analytics m={m} edit={row => setEditor({ row })}/>
      </Suspense>}
      {tab === 'import' && <Import data={data}/>}
      {tab === 'settings' && <Settings data={data} trackerKey={key} status={status}/>}
    </main>
    <nav className="nav" aria-label="Main navigation"><div>
      {tabs.map(([id, label, , Icon]) => <button key={id} aria-current={id === tab ? 'page' : undefined} onClick={() => navigate(id)}>
        <span><Icon size={20}/>{id === 'transactions' && uncategorized > 0 && <b aria-label={uncategorized + ' uncategorized'}>{uncategorized > 99 ? '99+' : uncategorized}</b>}</span>{label}
      </button>)}
    </div></nav>
    {editor && <TransactionForm {...editor} rules={data.rules} close={() => setEditor(null)}/>}
    {calibrate && <Calibrate balance={m.balance} close={() => setCalibrate(false)}/>}
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(console.error));
}
