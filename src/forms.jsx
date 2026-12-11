import { useEffect, useId, useRef, useState } from 'react';
import { X, Trash2, Cloud, UploadCloud, Eye, EyeOff, ArrowDownLeft, Moon, ArrowRight, Check, CalendarDays } from 'lucide-react';
import { categories, categoryNames, cleanCategoryName, resolveCategory, validCategoryName, CATEGORY_NAME_LIMIT, categorize, fingerprint, indiaTime, normalize, round, today, transactionTime, balancePinHash, bankReference, validBalancePin, validBalancePinSetting } from './domain.js';
import { inr } from './finance.js';
import { detect, mergeStatement, prepareImport, readStatement } from './importer.js';
import { commit, deleteAccount, signOut, sync } from './store.js';

export function Field({ name, children }) {
  return <label className="field"><span>{name}</span>{children}</label>;
}
export function Category({ value, onChange, options, disabled, onCreate }) {
  let createValue = '__create_category__';
  while (options.includes(createValue)) createValue += '_';
  return <select value={value} disabled={disabled} onChange={e => e.target.value === createValue ? onCreate?.() : onChange(e.target.value)}>
    {options.map(name => <option key={name}>{name}</option>)}
    {onCreate && <option value={createValue}>+ Add category</option>}
  </select>;
}
export function Dialog({ title, close, children, initialFocus }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    ref.current.showModal();
    initialFocus?.current?.focus();
  }, [initialFocus]);
  return <dialog aria-labelledby={titleId} ref={ref} onCancel={e => { e.preventDefault(); close(); }}>
    <div className="dialog-inner"><div className="spread dialog-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" aria-label="Close" onClick={close}><X size={20}/></button></div>{children}</div>
  </dialog>;
}
export function AccountForm({ onSignedIn }) {
  const [signup, setSignup] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: signup ? 'signup' : 'login', username: fields.get('username'), password: fields.get('password') })
      });
      const result = await response.json();
      if (!result.ok) throw new Error(result.error);
      await onSignedIn();
    } catch (error) {
      setError(error instanceof SyntaxError || error instanceof TypeError ? 'Unable to reach Expledge. Try again.' : error.message);
    } finally {
      setBusy(false);
    }
  }
  return <form key={String(signup)} className="stack account-form" onSubmit={submit}>
    <h1>{signup ? 'Create your account' : 'Log in to Expledge'}</h1>
    <Field name="Username">
      <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
        minLength={3} maxLength={30} pattern={'[A-Za-z0-9][A-Za-z0-9_.\\-]{2,29}'} required/>
    </Field>
    <Field name="Password">
      <div className="password-field">
        <input name="password" type={showPassword ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'}
          minLength={signup ? 12 : undefined} maxLength={128} required/>
        <button type="button" className="password-visibility" aria-label={showPassword ? 'Hide password' : 'Show password'}
          aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
          {showPassword ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}
        </button>
      </div>
    </Field>
    {signup && <p className="muted">Use at least 12 characters for your password. Read our <a href="#privacy">privacy information</a> before creating an account.</p>}
    {error && <p role="alert" className="danger">{error}</p>}
    <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : 'Log in'}<ArrowRight size={18} aria-hidden="true"/></button>
    <button type="button" className="text-button" disabled={busy} onClick={() => { setError(''); setShowPassword(false); setSignup(value => !value); }}>
      {signup ? <>Already have an account? <strong>Log in</strong></> : <>New to Expledge? <strong>Create an account</strong></>}
    </button>
  </form>;
}

function RestoreLedger({ accountId }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function restore(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    try {
      const response = await fetch('/api/auth/restore', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, code: new FormData(form).get('code') })
      });
      const result = await response.json();
      setMessage(result.ok ? 'Previous data restored.' : result.error);
      if (result.ok) { form.reset(); await sync(); }
    } catch {
      setMessage('Restore is unavailable. Try again shortly.');
    } finally {
      setBusy(false);
    }
  }
  return <form className="card stack" onSubmit={restore}>
    <h2>Restore previous data</h2>
    <Field name="Restore code"><input name="code" type="password" maxLength={64} required autoComplete="off"/></Field>
    <button className="button subtle" disabled={busy}>Restore data</button>
    {message && <p role="status">{message}</p>}
  </form>;
}

export function TransactionEditor({ row, close, ...props }) {
  return <Dialog title={row ? 'Edit transaction' : 'New transaction'} close={close}>
    <TransactionForm {...props} row={row} onSaved={close} onDeleted={close}/>
  </Dialog>;
}

export function TransactionForm({ row, initialType, rules, settings, onSaved, onDeleted, inline = false }) {
  const dateInput = useRef(null);
  const dateId = useId();
  const [type, setType] = useState(row?.type || initialType || 'debit');
  const [merchant, setMerchant] = useState(row?.merchant || '');
  const [category, setCategory] = useState(row?.category || '');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [newCategoryError, setNewCategoryError] = useState('');
  const [split, setSplit] = useState(row?.myShareAmount != null);
  const [outlier, setOutlier] = useState(row?.isOutlier || false);
  const [pending, setPending] = useState(row?.isPendingSplit ?? true);
  const [learn, setLearn] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const classified = categorize(merchant, rules, settings);
  const selected = resolveCategory(settings, category) || classified.category;
  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const now = new Date();
    const date = fields.get('date');
    const time = fields.get('time') || (!row && date === today(now) ? indiaTime(now) : null);
    const amount = round(Number(fields.get('amount')));
    const myShareAmount = type === 'debit' && split ? round(Number(fields.get('share'))) : null;
    if (myShareAmount != null && myShareAmount > amount) { setError('Your share must be at most the full amount.'); return; }
    const result = {
      id: row?.id || crypto.randomUUID(), timestamp: row?.timestamp || now.toISOString(), source: row?.source || 'manual',
      date, time, type, amount, myShareAmount, category: selected, merchant: merchant.trim() || classified.merchant,
      rawNarration: row?.source === 'statement' ? row.rawNarration : String(fields.get('note')).trim() || merchant.trim(),
      isOutlier: type === 'debit' && outlier, isPendingSplit: myShareAmount != null && pending && amount > myShareAmount
    };
    result.hash = row?.source === 'statement' ? row.hash : fingerprint(result);
    const rule = learn && selected !== 'Uncategorized' && normalize(result.merchant)
      ? { keyword: result.merchant, category: selected, cleanMerchantName: result.merchant } : undefined;
    commit({ rows: [result], rule, newCredits: !row && type === 'credit' ? [result] : [] });
    onSaved();
  }
  const extraFields = <>
    <div className="field-grid">
      <div className="field"><label className="date-label" htmlFor={dateId}>Date</label><div className="date-picker">
        <input id={dateId} ref={dateInput} name="date" type="date" max={today()} required defaultValue={row?.date || today()}/>
        <button className="button subtle date-picker-button" type="button" aria-label="Choose date" onClick={() => {
          const input = dateInput.current;
          try { if (typeof input?.showPicker === 'function') input.showPicker(); else input?.focus(); }
          catch { input?.focus(); }
        }}><CalendarDays size={19} aria-hidden="true"/></button>
      </div></div>
      <Field name="Time (optional)"><input name="time" type="time" defaultValue={row ? transactionTime(row) : ''}/></Field>
    </div>
    <Field name={row?.source === 'statement' ? 'Bank narration' : 'Note'}><input name="note" defaultValue={row?.rawNarration} readOnly={row?.source === 'statement'} maxLength={600}/></Field>
  </>;
  const expenseOptions = type === 'debit' && <>
    <label className="check"><input type="checkbox" checked={outlier} onChange={e => setOutlier(e.target.checked)}/>One-off expense · exclude from recurring run rate</label>
    <label className="check"><input type="checkbox" checked={split} onChange={e => setSplit(e.target.checked)}/>Split expense</label>
    {split && <>
      <Field name="My actual share (₹)"><input name="share" inputMode="decimal" type="number" min="0" step=".01" required defaultValue={row?.myShareAmount}/></Field>
      <label className="check"><input type="checkbox" checked={pending} onChange={e => setPending(e.target.checked)}/>Pending settlement</label>
    </>}
  </>;
  return confirmDelete ? <div className="stack">
      <p>Delete {row.merchant} ({inr(row.amount)})? This removes it from your transactions and updates your totals.</p>
      <div className="actions">
        <button type="button" className="button subtle" onClick={() => setConfirmDelete(false)}>Keep transaction</button>
        <button type="button" className="button delete-expense" onClick={() => {
          commit({ deleteTransaction: row.id });
          onDeleted();
        }}>Delete transaction</button>
      </div>
    </div> : <form className="stack" onSubmit={submit} onInvalid={event => {
      const details = event.target.closest('details');
      if (details) details.open = true;
    }}>
      <div className="field-grid">
        <Field name="Amount (₹)"><input name="amount" inputMode="decimal" type="number" min=".01" step=".01" required defaultValue={row?.amount} placeholder={inline ? '0.00' : undefined}/></Field>
        <Field name="Type"><select value={type} onChange={e => setType(e.target.value)}><option value="debit">Expense</option><option value="credit">Credit</option><option value="self_transfer">Self-transfer</option></select></Field>
        <Field name="Merchant or payee"><input value={merchant} onChange={e => setMerchant(e.target.value)} placeholder="e.g. Zomato" maxLength={180}/></Field>
        <Field name="Category"><Category options={categoryNames(settings)} value={selected} onChange={setCategory} onCreate={() => { setCreatingCategory(true); setNewCategoryError(''); }}/></Field>
      </div>
      {creatingCategory && <div className="stack">
        <Field name="New category name"><input value={newCategory} maxLength={CATEGORY_NAME_LIMIT} autoFocus aria-invalid={Boolean(newCategoryError)} onChange={event => { setNewCategory(event.target.value); setNewCategoryError(''); }}/></Field>
        {newCategoryError && <p role="alert" className="danger">{newCategoryError}</p>}
        <div className="actions"><button className="button subtle" type="button" onClick={() => {
          const name = cleanCategoryName(newCategory);
          if (!validCategoryName(name)) { setNewCategoryError('Enter a name with at least one letter or number.'); return; }
          if (resolveCategory(settings, name)) { setNewCategoryError('A category with that name already exists.'); return; }
          const canonical = categories.find(item => normalize(item) === normalize(name)) || name;
          commit({ addCategory: canonical }); setCategory(canonical); setNewCategory(''); setCreatingCategory(false);
        }}>Create category</button><button className="button subtle" type="button" onClick={() => { setCreatingCategory(false); setNewCategoryError(''); }}>Cancel</button></div>
      </div>}
      {inline ? <details className="transaction-details">
        <summary>More details</summary>
        <div className="stack">{extraFields}{expenseOptions}</div>
      </details> : <>{extraFields}{expenseOptions}</>}
      {normalize(merchant) && selected !== 'Uncategorized' && <label className="check"><input type="checkbox" checked={learn} onChange={e => setLearn(e.target.checked)}/>Always categorize {merchant} as {selected}</label>}
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="actions">
        <button className={'button ' + (inline ? 'entry-save' : 'primary')}>Save transaction</button>
        {row && <button type="button" className="button delete-expense" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={16} aria-hidden="true"/> Delete transaction
        </button>}
      </div>
    </form>;
}
function Calibrate({ balance, close }) {
  return <Dialog title="Recalibrate balance" close={close}>
    <form className="stack" onSubmit={event => {
      event.preventDefault();
      const now = new Date();
      commit({ settings: { baseBalance: round(Number(new FormData(event.currentTarget).get('balance'))), lastCalibratedDate: today(now) + '|' + now.toISOString() } });
      close();
    }}>
      <p className="muted">Enter your actual bank balance now. Later entries will adjust this balance.</p>
      <Field name="Actual balance (₹)"><input name="balance" type="number" inputMode="decimal" step=".01" required defaultValue={balance}/></Field>
      <button className="button primary">Set balance</button>
    </form>
  </Dialog>;
}

function PinField({ label, name, inputRef, onChange, invalid }) {
  return <Field name={label}>
    <input ref={inputRef} name={name} type="password" inputMode="numeric" autoComplete="off"
      pattern="[0-9]{4}" maxLength={4} required aria-invalid={invalid} onChange={onChange}/>
  </Field>;
}

export function BalanceSettings({ balance, addCredit, balancePin }) {
  const lock = validBalancePinSetting(balancePin) ? balancePin : null;
  const [revealedHash, setRevealedHash] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [pinError, setPinError] = useState('');
  const [busy, setBusy] = useState(false);
  const pinInput = useRef(null);
  const revealed = Boolean(lock && revealedHash === lock.hash);
  const creating = dialog === 'setup';
  const changing = dialog === 'change';
  const editing = creating || changing;
  function openPin(next) {
    setPinError('');
    setDialog(next);
  }
  function closePin() {
    if (!busy) setDialog(null);
  }
  async function submitPin(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const current = fields.get('current');
    const next = fields.get('pin');
    setBusy(true);
    setPinError('');
    try {
      if (!creating && (!lock || !validBalancePin(current) || await balancePinHash(current, lock.salt) !== lock.hash)) {
        setPinError('Incorrect PIN. Try again.');
        pinInput.current?.select();
        return;
      }
      if (editing) {
        if (!validBalancePin(next) || next !== fields.get('confirm')) {
          setPinError('Enter the same four-digit PIN twice.');
          return;
        }
        const salt = crypto.randomUUID();
        commit({ settings: { balancePin: { salt, hash: await balancePinHash(next, salt) } } });
        setRevealedHash(null);
      } else {
        setRevealedHash(lock.hash);
      }
      setDialog(null);
    } catch {
      setPinError('Could not check your PIN. Try again.');
    } finally {
      setBusy(false);
    }
  }
  const VisibilityIcon = revealed ? EyeOff : Eye;
  return <section className="card stack" aria-labelledby="available-balance-title">
    <h2 id="available-balance-title">Total available balance</h2>
    <div className="balance-controls">
      <strong className="balance" aria-live="polite">
        {revealed ? inr(balance) : <span aria-label="Balance hidden">****</span>}
      </strong>
      <button className="icon-button" type="button" aria-label={revealed ? 'Hide balance' : lock ? 'Reveal balance' : 'Set balance PIN'}
        onClick={() => revealed ? setRevealedHash(null) : openPin(lock ? 'reveal' : 'setup')}>
        <VisibilityIcon size={20} aria-hidden="true"/>
      </button>
    </div>
    <div className="actions">
      <button className="button primary" type="button" onClick={addCredit}><ArrowDownLeft size={16}/> Credit</button>
      <button className="button subtle" type="button" onClick={() => setDialog('calibrate')}>Recalibrate balance</button>
      <button className="button subtle" type="button" onClick={() => openPin(lock ? 'change' : 'setup')}>
        {lock ? 'Change balance PIN' : 'Set balance PIN'}
      </button>
    </div>
    {(editing || dialog === 'reveal') && <Dialog title={creating ? 'Set balance PIN' : changing ? 'Change balance PIN' : 'Reveal balance'}
      initialFocus={pinInput} close={closePin}>
      <form className="stack" onSubmit={submitPin}>
        <fieldset className="stack" disabled={busy}>
          {!creating && <PinField label={changing ? 'Current PIN' : 'Four-digit PIN'} name="current" inputRef={pinInput}
            invalid={Boolean(pinError)} onChange={() => setPinError('')}/>}
          {editing && <>
            <PinField label="New four-digit PIN" name="pin" inputRef={creating ? pinInput : undefined}
              onChange={() => setPinError('')}/>
            <PinField label="Confirm new PIN" name="confirm" onChange={() => setPinError('')}/>
          </>}
          {pinError && <p role="alert" className="danger">{pinError}</p>}
          <button className="button primary">{editing ? 'Save PIN' : 'Reveal balance'}</button>
        </fieldset>
      </form>
    </Dialog>}
    {dialog === 'calibrate' && <Calibrate balance={revealed ? balance : undefined} close={() => setDialog(null)}/>}
  </section>;
}

export function BudgetForm({ settings }) {
  const options = categoryNames(settings);
  return <form id="spending-limits" key={JSON.stringify([settings.monthlyBudget,settings.categoryBudgets])} className="card stack" onSubmit={e => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      commit({ settings: { monthlyBudget: round(Number(fields.get('monthlyBudget'))), categoryBudgets: Object.fromEntries(options.map(name => [name, round(Number(fields.get('budget:' + name)))]).filter(([,value]) => value > 0)) } });
    }}>
      <h2>Set spending limits</h2>
      <Field name="Overall spend limit (₹)"><input name="monthlyBudget" inputMode="decimal" type="number" min="0" step=".01" defaultValue={settings.monthlyBudget || ''}/></Field>
      <div className="field-grid">{options.map(name => <Field name={name + ' (₹)'} key={name}><input name={'budget:' + name} inputMode="decimal" type="number" min="0" step=".01" defaultValue={Object.hasOwn(settings.categoryBudgets, name) ? settings.categoryBudgets[name] : ''}/></Field>)}</div>
      <button className="button primary">Save budgets</button>
    </form>;
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm(event) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    setBusy(true);
    setError('');
    try { await deleteAccount(password); }
    catch (error) { setError(error instanceof TypeError ? 'Could not reach Expledge. Try again online.' : error.message); }
    finally { setBusy(false); }
  }
  return <>
    <button className="button delete-expense" type="button" onClick={() => { setError(''); setOpen(true); }}>Delete account</button>
    {open && <Dialog title="Delete your account" close={() => { if (!busy) setOpen(false); }}>
      <form className="stack" onSubmit={confirm}>
        <p>This permanently deletes your Expledge account, its transactions, budgets and rules, and disconnects your Back Tap Shortcuts.</p>
        <Field name="Account password"><input name="password" type="password" autoComplete="current-password" required disabled={busy}/></Field>
        {error && <p role="alert" className="danger">{error}</p>}
        <div className="actions">
          <button className="button subtle" type="button" onClick={() => setOpen(false)} disabled={busy}>Keep account</button>
          <button className="button delete-expense" disabled={busy}>{busy ? 'Deleting…' : 'Permanently delete account'}</button>
        </div>
      </form>
    </Dialog>}
  </>;
}

export function RecurringBills({ settings }) {
  return <div className="stack">
    <section className="card stack">
      <h2>Monthly schedule</h2>
      {!settings.recurringTemplates.length && <p className="muted">No recurring bills yet.</p>}
      {settings.recurringTemplates.map(item => <div key={item.id} className="spread"><span>{item.name} <small className="muted">· Day {item.day}</small></span><strong>{inr(item.amount)}</strong>
        <button type="button" className="icon-button" aria-label={'Remove ' + item.name} onClick={() => commit({ settings: { recurringTemplates: settings.recurringTemplates.filter(other => other.id !== item.id) } })}><Trash2 size={16}/></button></div>)}
      <form className="stack" onSubmit={e => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const name = String(fields.get('name')).trim();
        if (!name) return;
        commit({ settings: { recurringTemplates: [...settings.recurringTemplates, { id: crypto.randomUUID(), name, day: Number(fields.get('day')), amount: round(Number(fields.get('amount'))) }] } });
        e.currentTarget.reset();
      }}>
        <Field name="Merchant name"><input name="name" required placeholder="e.g. Spotify"/></Field>
        <div className="field-grid">
          <Field name="Amount (₹)"><input name="amount" inputMode="decimal" type="number" min=".01" step=".01" required/></Field>
          <Field name="Day of month"><input name="day" inputMode="numeric" type="number" min="1" max="31" required/></Field>
        </div>
        <button className="button subtle">Add monthly bill</button>
      </form>
    </section>
  </div>;
}

function ShortcutSettings({ accountId }) {
  const [connection, setConnection] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [refresh, setRefresh] = useState(0);
  const state = connection?.state;

  useEffect(() => {
    let stopped = false;
    let timer;
    let inFlight = false;
    let lastState = state;
    const controller = new AbortController();
    async function check() {
      if (document.hidden || stopped || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch('/api/auth/shortcut', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'status', accountId }), signal: controller.signal
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to check Shortcut status.');
        if (stopped) return;
        lastState = result.state;
        setConnection(result);
        setMessage('');
        if (result.state !== 'pending') setCode('');
        if (result.state === 'pending') timer = setTimeout(check, 5000);
      } catch (error) {
        if (!stopped && error.name !== 'AbortError') {
          setMessage(error.message || 'Unable to check Shortcut status.');
          if (!lastState || lastState === 'pending') timer = setTimeout(check, 15000);
        }
      } finally { inFlight = false; }
    }
    function visibility() {
      clearTimeout(timer);
      if (!document.hidden) check();
    }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', visibility);
    check();
    return () => { stopped = true; clearTimeout(timer); controller.abort(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('focus', visibility); };
  }, [accountId, refresh]);

  useEffect(() => {
    if (state !== 'pending') return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state]);
  useEffect(() => {
    if (state === 'pending' && connection.expiresAt * 1000 <= clock) {
      setCode('');
      setConnection(null);
      setRefresh(value => value + 1);
    }
  }, [state, connection, clock]);

  async function manage(action) {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/auth/shortcut', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, accountId })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Shortcut pairing is unavailable.');
      if (action === 'create') {
        setCode(result.code);
        setClock(Date.now());
        setConnection({ state: 'pending', expiresAt: result.expiresAt });
      } else {
        setCode('');
        setConnection({ state: 'disconnected' });
        setConfirmDisconnect(false);
        setMessage(action === 'cancel' ? 'Pairing code cancelled.' : 'Shortcut disconnected. Previously synced expenses remain in your account.');
      }
    } catch (error) {
      setMessage(error.message || 'Shortcut pairing is unavailable.');
    } finally {
      setBusy(false);
      setRefresh(value => value + 1);
    }
  }
  const remaining = Math.max(0, Math.ceil(((connection?.expiresAt || 0) * 1000 - clock) / 1000));
  return <section className="card stack" aria-labelledby="shortcut-title">
    <h2 id="shortcut-title">Back Tap Shortcut</h2>
    <p className={state === 'connected' ? 'shortcut-connected' : 'muted'} role="status">
      {state === 'connected' ? <><Check size={17} aria-hidden="true"/> Connected</> : state === 'pending' ? 'Awaiting connection' : state === 'disconnected' ? 'Not connected' : 'Checking connection…'}
    </p>
    {state === 'connected' && <p>Your iPhone Shortcut is connected to your Expledge account.</p>}
    {connection?.connections > 1 && <p className="muted">This account has {connection.connections} existing Shortcut connections. They will continue to work. To return to one connection, sync all offline expenses, disconnect all Shortcuts, then pair one again.</p>}
    <div className="actions">
      <a className="button subtle" href="https://www.icloud.com/shortcuts/846b2c10201747c7864b82a1ae60cc74" target="_blank" rel="noopener noreferrer">Install iPhone Shortcut</a>
      {state === 'disconnected' && <button className="button subtle" type="button" disabled={busy} onClick={() => manage('create')}>Create pairing code</button>}
      {state === 'pending' && <button className="button subtle" type="button" disabled={busy} onClick={() => manage('cancel')}>Cancel pairing code</button>}
      {state === 'connected' && <button className="button subtle" type="button" disabled={busy} onClick={() => setConfirmDisconnect(true)}>Disconnect Shortcut</button>}
    </div>
    {state === 'pending' && <>
      {code ? <><Field name="Pairing code"><input readOnly value={code} onFocus={event => event.target.select()}/></Field>
        <button className="button subtle" type="button" onClick={async () => { try { await navigator.clipboard.writeText(code); setMessage('Pairing code copied.'); } catch { setMessage('Select and copy the pairing code above.'); } }}>Copy code</button></> :
        <p className="muted">A code is active but cannot be shown again. Cancel it to create a new one.</p>}
      <p className="muted">Run the installed Shortcut and enter this code.</p><p className="muted">Code expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}.</p>
    </>}
    {message && <p role="status">{message}</p>}
    {state === 'connected' && <p>You can now log expenses without opening Expledge.</p>}
    <details className="shortcut-guide"><summary>Shortcut setup guide</summary><div className="stack">
      <p>Install and pair the Shortcut before logging expenses with it.</p>
      <ol className="shortcut-steps">
        <li>Tap Install iPhone Shortcut and follow the Apple Shortcuts setup.</li>
        <li><strong>When asked for a storage location, select On My iPhone.</strong> Do not select iCloud Drive or an existing Expledge folder. The Shortcut creates its own folder.</li>
        <li>Finish adding the Shortcut. Return here, create and copy a pairing code.</li>
        <li>Run Expledge - Log Expense in Shortcuts, enter the code and allow the requested permissions.</li>
        <li>Return here and confirm the status says Connected.</li>
      </ol>
    <p>For Back Tap, open iPhone Settings → Accessibility → Touch → Back Tap, choose Double Tap or Triple Tap, and assign Expledge - Log Expense. Triple Tap can reduce accidental activations.</p>
    <p>On supported iPhones, open Settings → Action Button → Shortcut → Choose a Shortcut → Expledge - Log Expense. Both controls can use the same Shortcut.</p>
    <p className="muted">Pairing requires internet. Later expenses are saved before upload; if offline, iOS may show a network error and the next logging attempt retries pending expenses. Avoid running multiple instances at once.</p>
    </div></details>
    <details><summary>Reset and re-pair</summary><p className="muted">First sync all pending expenses, especially before switching accounts. Disconnect here, then open Files → On My iPhone → Expledge (or the Expledge folder inside your chosen location). Delete expledge-pairing.json and expledge-categories.json; keep expledge-outbox.txt intact. Generate a new pairing code and run the Shortcut again. Never upload one account’s pending expenses to another. Reinstalling the Shortcut does not remove its files.</p></details>
    {confirmDisconnect && <Dialog title="Disconnect Shortcut?" close={() => { if (!busy) setConfirmDisconnect(false); }}>
      <div className="stack"><p>Disconnect your iPhone Shortcut? It will no longer be able to sync expenses with your Expledge account. Make sure any offline expenses have been synced before disconnecting.</p>
        <div className="actions"><button className="button subtle" type="button" disabled={busy} onClick={() => setConfirmDisconnect(false)}>Cancel</button><button className="button delete-expense" type="button" disabled={busy} onClick={() => manage('revoke')}>Disconnect Shortcut</button></div>
      </div>
    </Dialog>}
  </section>;
}

export function Settings({ darkMode, changeTheme, data, account, pending, status, statementAiAvailable }) {
  const { settings, rules } = data;
  const [editRule, setEditRule] = useState(null);
  const [categoryError, setCategoryError] = useState('');
  const [categoryToDelete, setCategoryToDelete] = useState(null);
  const options = categoryNames(settings);
  function createCategory(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = cleanCategoryName(new FormData(form).get('category'));
    if (!validCategoryName(name)) {
      setCategoryError('Enter a name with at least one letter or number.');
    } else if (resolveCategory(settings, name)) {
      setCategoryError('A category with that name already exists.');
    } else {
      commit({ addCategory: name });
      setCategoryError('');
      form.reset();
    }
  }
  return <div className="settings-grid">
    <section className="card stack">
      <h2>Manage categories</h2>
      <p className="muted">Delete a category to move its transactions to Uncategorized and remove its budget and rules.</p>
      <ul className="category-management">
        {options.filter(name => name !== 'Uncategorized').map(name => <li key={name}><span>{name}</span><button className="icon-button" type="button" aria-label={'Delete ' + name + ' category'} onClick={() => setCategoryToDelete(name)}><Trash2 size={17} aria-hidden="true"/></button></li>)}
      </ul>
      <form className="stack" onSubmit={createCategory}>
        <Field name="Category name"><input name="category" placeholder="e.g. Healthcare" required maxLength={CATEGORY_NAME_LIMIT}
          aria-invalid={Boolean(categoryError)} onChange={() => setCategoryError('')}/></Field>
        {categoryError && <p role="alert" className="danger">{categoryError}</p>}
        <button className="button subtle">Add category</button>
      </form>
    </section>
    <section className="card stack">
      <h2>Categorization rules</h2>
      {!rules.length && <p className="muted">Built-in keywords are active. Add a rule here or from Uncategorized triage.</p>}
      <button className="text-button" type="button" onClick={() => setEditRule({ keyword: '', category: 'Food', cleanMerchantName: '' })}>Add rule</button>
      {rules.map(rule => <div key={rule.keyword} className="spread">
        <button className="text-button" onClick={() => setEditRule({ ...rule, original: rule.keyword })}>{rule.keyword}</button><span className="muted">{rule.category}</span>
        <button className="icon-button" aria-label={'Remove ' + rule.keyword} onClick={() => commit({ removeRule: rule.keyword })}><Trash2 size={16}/></button>
      </div>)}
    </section>
    <Import data={data} accountId={account.id} aiAvailable={statementAiAvailable}/>
    <ShortcutSettings accountId={account.id}/>
    <section className="card stack" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
      <label className="theme-setting">
        <Moon size={18} aria-hidden="true"/>
        <span>Dark mode</span>
        <input type="checkbox" role="switch" checked={darkMode} onChange={event => changeTheme(event.target.checked)}/>
      </label>
    </section>
    {new URLSearchParams(location.search).has('restore') && <RestoreLedger accountId={account.id}/>}
    <section className="card stack">
      <div className="spread"><h2>Account settings</h2><Cloud size={18} className="muted"/></div>
      <p className="muted account-email">{account.username}</p>
      {pending > 0 && <p className="muted">{pending} pending. Sign in again on this device to resume sync if you sign out now.</p>}
      {status && <p role="status" className="muted">{status}</p>}
      <div className="actions">
        <button className="button subtle" onClick={() => signOut()}>Sign out</button>
        <DeleteAccount/>
      </div>
    </section>
    <nav className="settings-links" aria-label="About Expledge">
      <span>Expledge</span>
      <a href="#about">About</a>
      <a href="#privacy">Privacy</a>
      <a href="#contact">Contact</a>
    </nav>
    {categoryToDelete && <Dialog title="Delete category" close={() => setCategoryToDelete(null)}>
      <div className="stack"><p>Delete {categoryToDelete}? Its transactions will move to Uncategorized, and its budget and categorization rules will be removed.</p>
        <div className="actions"><button type="button" className="button subtle" onClick={() => setCategoryToDelete(null)}>Cancel</button><button type="button" className="button delete-expense" onClick={() => { commit({ deleteCategory: categoryToDelete }); setCategoryToDelete(null); }}>Delete category</button></div>
      </div>
    </Dialog>}
    {editRule && <Dialog title="Categorization rule" close={() => setEditRule(null)}>
      <form className="stack" onSubmit={e => {
        e.preventDefault();
        if (!normalize(editRule.keyword)) return;
        const { original, ...rule } = editRule;
        commit({ rule });
        setEditRule(null);
      }}>
        <Field name="Keyword"><input value={editRule.keyword} onChange={e => setEditRule({ ...editRule, keyword: e.target.value })} readOnly={Boolean(editRule.original)} required/></Field>
        <Field name="Category"><Category options={options} value={editRule.category} onChange={category => setEditRule({ ...editRule, category })}/></Field>
        <Field name="Clean merchant name (optional)"><input value={editRule.cleanMerchantName} onChange={e => setEditRule({ ...editRule, cleanMerchantName: e.target.value })}/></Field>
        <button className="button primary">Save rule</button>
      </form>
    </Dialog>}
  </div>;
}

const mapperLabels = { date: 'Transaction date', time: 'Transaction time (optional)', narration: 'Narration', debit: 'Debit / withdrawal', credit: 'Credit / deposit', balance: 'Closing balance' };
function Import({ data, accountId, aiAvailable }) {
  const [sheets, setSheets] = useState([]);
  const [sheet, setSheet] = useState(0);
  const [mapping, setMapping] = useState(null);
  const [newestFirst, setNewestFirst] = useState(false);
  const [monthFirst, setMonthFirst] = useState(false);
  const [categorizing, setCategorizing] = useState(false);
  const [categoryMessage, setCategoryMessage] = useState('');
  const [categoryLimit, setCategoryLimit] = useState(25);
  const [preview, setPreview] = useState(null);
  const [decisions, setDecisions] = useState({});
  const [calibrate, setCalibrate] = useState(true);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const matrix = sheets[sheet]?.rows;
  function configure(rows, line) {
    const inferred = detect(rows, line);
    setMapping({ ...inferred, mapping: { date: -1, time: -1, narration: -1, debit: -1, credit: -1, balance: -1, ...inferred.mapping } });
    setPreview(null);
    setDecisions({});
    setMessage('');
  }
  async function pick(event) {
    const file = event.target.files[0];
    if (!file) return;
    setBusy(true);
    setMonthFirst(false);
    setSheets([]);
    setMapping(null);
    setPreview(null);
    try {
      const result = await readStatement(file);
      if (!result.length || !result[0].rows.length) throw new Error('This statement is empty.');
      setSheets(result);
      setSheet(0);
      configure(result[0].rows);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); event.target.value = ''; }
  }
  const usedIds = Object.values(decisions).filter(value => value !== 'new' && value !== 'skip');
  const date = preview?.latest?.date;
  const datedRows = preview?.rows.slice(0, 5) ?? [];
  const canCalibrate = date && Number.isFinite(preview.latest.closing) && date <= today() && date >= (data.settings.lastCalibratedDate || '');
  async function suggestCategories() {
    setCategorizing(true);
    setCategoryMessage('');
    const merchants = [...new Set(preview.rows.filter(({ row }) => row.category === 'Uncategorized')
      .map(({ row }) => row.merchant.slice(0, 180)))];
    const suggestions = new Map();
    let errorMessage = '';
    try {
      for (let start = 0; start < merchants.length; start += 40) {
        const batch = merchants.slice(start, start + 40);
        const response = await fetch('/api/categorize', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountId, merchants: batch })
        });
        const result = await response.json();
        if (!result.ok) throw Error(result.error);
        batch.forEach((name, index) => suggestions.set(name, result.categories[index]));
      }
    } catch (error) {
      errorMessage = error.message || 'AI suggestions are unavailable.';
    } finally {
      const allowed = categoryNames(data.settings);
      let count = 0;
      const rows = preview.rows.map(item => {
        const category = suggestions.get(item.row.merchant.slice(0, 180));
        if (item.row.category !== 'Uncategorized' || !allowed.includes(category) || category === 'Uncategorized') return item;
        count++;
        return { ...item, row: { ...item.row, category } };
      });
      setPreview({ ...preview, rows });
      setCategoryMessage([count ? count + ' category suggestions applied. Review them before importing.' : '', errorMessage]
        .filter(Boolean).join(' ') || 'No additional categories suggested.');
      setCategorizing(false);
    }
  }
  function reviewStatement() {
    try {
      const next = prepareImport(matrix, mapping.line, mapping.mapping, data, newestFirst, new Date(), {
        monthFirst, date1904: sheets[sheet].date1904, spreadsheet: typeof sheets[sheet].date1904 === 'boolean'
      });
      const matches = new Map();
      for (const { row, candidates } of next.rows) {
        if (!row.bankReference) continue;
        const exact = candidates.filter(candidate => candidate.type === row.type && candidate.amount === row.amount &&
          (candidate.bankReference || bankReference(candidate.rawNarration)) === row.bankReference);
        if (exact.length === 1) matches.set(row.id, exact[0].id);
      }
      const counts = new Map();
      for (const id of matches.values()) counts.set(id, (counts.get(id) || 0) + 1);
      setPreview(next);
      setDecisions(Object.fromEntries([...matches].filter(([, id]) => counts.get(id) === 1)));
      setMessage('');
      setCategoryMessage('');
      setCategoryLimit(25);
    } catch (error) { setMessage(error.message); }
  }
  function save() {
    const byId = new Map(data.transactions.map(row => [row.id, row]));
    const known = new Set(data.transactions.filter(row => row.source === 'statement').map(row => row.hash));
    const rows = preview.rows.flatMap(({ row }) => {
      if (decisions[row.id] === 'skip' || known.has(row.hash)) return [];
      return [mergeStatement(row, byId.get(decisions[row.id]))];
    });
    const checkpoint = calibrate && canCalibrate ? { baseBalance: round(preview.latest.closing), lastCalibratedDate: date } : undefined;
    const newCredits = rows.filter(row => row.type === 'credit' && !byId.has(row.id));
    if (rows.length || checkpoint) commit({ rows, import: true, checkpoint, newCredits });
    setPreview(null);
    setMapping(null);
    setSheets([]);
    setMessage(rows.length ? rows.length + ' transactions queued for sync.' : checkpoint ? 'Closing balance queued for sync.' : 'No new transactions to import.');
  }
  return <div className="stack">
    <section className="card stack">
      <h2>Import bank statement</h2><p className="muted">Choose a CSV or XLSX file up to 10 MB. The file is read on this device; transactions you import are synced to your account.</p>
      <label className="file-drop"><UploadCloud size={24}/><span>{busy ? 'Reading statement…' : 'Choose statement'}</span><input type="file" accept=".xlsx,.csv" onChange={pick} disabled={busy}/></label>
      {message && <p role="status">{message}</p>}
    </section>
    {matrix?.length > 0 && mapping && !preview && <section className="card stack">
      <h2>Map statement columns</h2>
      {sheets.length > 1 && <Field name="Worksheet"><select value={sheet} onChange={e => { const index = Number(e.target.value); setSheet(index); configure(sheets[index].rows); }}>
        {sheets.map((item,index) => <option value={index} key={item.name}>{item.name}</option>)}</select></Field>}
      <Field name="Header row"><select value={mapping.line} onChange={e => configure(matrix, Number(e.target.value))}>
        {matrix.slice(0, 100).map((row, index) => <option value={index} key={index}>{index + 1} · {row.slice(0,3).join(' / ').slice(0,85)}</option>)}</select></Field>
      {mapping.bank && <p className="muted">{mapping.bank} format detected</p>}
      {Object.entries(mapperLabels).map(([key, name]) => <Field key={key} name={name}><select value={mapping.mapping[key]} onChange={e => setMapping({ ...mapping, mapping: { ...mapping.mapping, [key]: Number(e.target.value) } })}>
        <option value={-1}>Unmapped</option>{matrix[mapping.line]?.map((label,index) => <option key={index} value={index}>{String(label || 'Column ' + (index + 1))}</option>)}</select></Field>)}
      <Field name="Numeric date order"><select value={monthFirst ? 'mdy' : 'dmy'} onChange={event => setMonthFirst(event.target.value === 'mdy')}>
        <option value="dmy">Day / month / year (31/01/2026)</option>
        <option value="mdy">Month / day / year (01/31/2026)</option>
      </select></Field>
      <label className="check"><input type="checkbox" checked={newestFirst} onChange={e => setNewestFirst(e.target.checked)}/>Newest transactions appear first in this statement</label>
      <button className="button primary" onClick={reviewStatement}>Review import</button>
    </section>}
    {preview && <section className="card stack">
      <h2>Review import</h2>
      <p className="muted">{preview.rows.length} new · {preview.duplicates} duplicates · {preview.invalid} unreadable rows</p>
      {datedRows.length > 0 && <details open>
        <summary>Check transaction dates{preview.rows.length > datedRows.length ? ' (first ' + datedRows.length + ')' : ''}</summary>
        <ul className="stack tight">{datedRows.map(({ row }) => <li className="spread" key={row.id}>
          <span>{row.merchant}</span><time dateTime={row.time ? row.date + 'T' + row.time : row.date}>{row.date}{row.time ? ' · ' + row.time : ''}</time>
        </li>)}</ul>
      </details>}
      {preview.rows.length > 0 && <details>
        <summary>Review categories</summary>
        <div className="stack">
          {aiAvailable && preview.rows.some(({ row }) => row.category === 'Uncategorized') && <>
            <p className="muted">AI suggestions send cleaned merchant names and your category labels to Gemini.</p>
            <button className="button subtle" type="button" disabled={categorizing} onClick={suggestCategories}>
              {categorizing ? 'Getting suggestions…' : 'Suggest categories with AI'}
            </button>
          </>}
          {categoryMessage && <p role="status">{categoryMessage}</p>}
          {preview.rows.slice(0, categoryLimit).map(({ row }) => <Field key={row.id} name={row.merchant + ' · ' + row.date + ' · ' + inr(row.amount)}>
            <Category value={row.category} options={categoryNames(data.settings)} onChange={category => setPreview(current => ({
              ...current, rows: current.rows.map(item => item.row.id === row.id ? { ...item, row: { ...item.row, category } } : item)
            }))} disabled={categorizing}/>
          </Field>)}
          {preview.rows.length > categoryLimit && <button className="text-button" onClick={() => setCategoryLimit(limit => limit + 25)}>Show more categories</button>}
        </div>
      </details>}
      {canCalibrate && <label className="check"><input type="checkbox" checked={calibrate} onChange={e => setCalibrate(e.target.checked)}/>Set closing balance to {inr(preview.latest.closing)} as of {date}</label>}
      {preview.rows.filter(item => item.candidates.length).map(({ row, candidates }) => <div className="match stack tight" key={row.id}>
        <strong>{row.merchant} · {inr(row.amount)}</strong><span className="muted">{row.date} · Possible duplicate</span>
        <Field name="Reconcile"><select value={decisions[row.id] || ''} onChange={e => setDecisions({ ...decisions, [row.id]: e.target.value })}>
          <option value="">Choose an action</option><option value="new">Keep both</option><option value="skip">Skip statement row</option>
          {candidates.map(candidate => <option disabled={usedIds.includes(candidate.id) && decisions[row.id] !== candidate.id} value={candidate.id} key={candidate.id}>
            Merge with {candidate.merchant} · {inr(candidate.amount)} · {candidate.date}
          </option>)}</select></Field>
      </div>)}
      <div className="actions"><button className="button subtle" onClick={() => setPreview(null)} disabled={categorizing}>Back</button>
        <button className="button primary" onClick={save} disabled={categorizing || preview.rows.some(item => item.candidates.length && !decisions[item.row.id])}>Import statement</button></div>
    </section>}
  </div>;
}
