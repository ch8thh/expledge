import { useEffect, useSyncExternalStore } from 'react';
import { apply, defaults } from './domain.js';

const empty = () => ({ transactions: [], rules: [], settings: defaults });
const storageKey = id => 'ledger-account-v1:' + id;
function restore(id) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(id)));
    if (saved?.data && Array.isArray(saved.queue)) return saved;
  } catch { /* A purged or damaged cache starts fresh. */ }
  return { data: empty(), queue: [] };
}

let account = null;
let state = { data: empty(), queue: [] };
let checking = true;
let statementAiAvailable = false;
let status = '';
let snapshot;
let running = false;
let rerun = false;
let signingOut = false;
let generation = 0;
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
function publish(save = false) {
  if (save && account) {
    try { localStorage.setItem(storageKey(account.id), JSON.stringify(state)); }
    catch { status = 'Device storage is full or unavailable. Keep Expledge open until changes sync.'; }
  }
  snapshot = { account, checking, statementAiAvailable, syncing: running,
    data: state.queue.reduce(apply, state.data), pending: state.queue.length, status };
  listeners.forEach(listener => listener());
}
publish();

function setAccount(next) {
  if (next?.id === account?.id) { account = next; return; }
  generation++;
  account = next;
  state = next ? restore(next.id) : { data: empty(), queue: [] };
}

async function fetchWithTimeout(url, options, millis) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), millis);
  try { return await fetch(url, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

async function request(action, operation, accountId) {
  const response = await fetchWithTimeout('/api/ledger', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, operation, accountId })
  }, 45000);
  const result = await response.json();
  if (response.status === 401 || response.status === 409) {
    setAccount(null);
    throw new Error('Your session changed. Sign in again to sync.');
  }
  if (!result.ok) throw new Error(result.error || 'Could not sync Expledge.');
  return result.data;
}

export async function sync() {
  if (signingOut) return;
  if (running) { rerun = true; return; }
  if (navigator.onLine === false) {
    checking = false;
    status = account ? 'Offline · changes stay on this device until synced' : 'Connect to the internet to sign in.';
    publish();
    return;
  }
  running = true;
  publish();
  const startingGeneration = generation;
  try {
    const response = await fetchWithTimeout('/api/auth/session', { cache: 'no-store' }, 15000);
    if (!response.ok) throw new Error('Could not check your Expledge session.');
    const auth = await response.json();
    if (startingGeneration !== generation || signingOut) return;
    setAccount(auth.account);
    statementAiAvailable = auth.statementAiAvailable === true;
    checking = false;
    status = '';
    publish();
    if (!account) return;
    const active = generation;
    const accountId = account.id;
    while (state.queue.length) {
      const data = await request('mutate', state.queue[0], accountId);
      if (generation !== active || signingOut) return;
      state = { data, queue: state.queue.slice(1) };
      publish(true);
    }
    const data = await request('read', undefined, accountId);
    if (generation !== active || signingOut) return;
    state = { ...state, data };
    publish(true);
  } catch (error) {
    if (signingOut) return;
    checking = false;
    status = ['SyntaxError','AbortError','TimeoutError','TypeError'].includes(error.name)
      ? 'Expledge is unavailable. Try again when you’re online.' : error.message;
    publish();
  } finally {
    running = false;
    publish();
    if (rerun) { rerun = false; void sync(); }
  }
}

export async function signOut() {
  if (signingOut) return;
  signingOut = true;
  try {
    const response = await fetchWithTimeout('/api/auth/session', { method: 'POST' }, 15000);
    if (!response.ok) throw new Error('Could not sign out.');
    setAccount(null);
    status = '';
    publish();
  } catch {
    status = 'Could not sign out. Try again when you’re online.';
    publish();
  } finally {
    signingOut = false;
  }
}

export async function deleteAccount(password) {
  if (!account || signingOut) throw new Error('Log in to Expledge first.');
  const accountId = account.id;
  signingOut = true;
  try {
    const response = await fetchWithTimeout('/api/auth/account', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId, password })
    }, 15000);
    const result = await response.json();
    if (!result.ok) throw new Error(result.error || 'Could not delete your account.');
    try { localStorage.removeItem(storageKey(accountId)); } catch {}
    setAccount(null);
    status = 'Account deleted.';
    publish();
  } finally {
    signingOut = false;
  }
}

export function commit(operation) {
  if (!account || signingOut) return;
  state = { ...state, queue: [...state.queue, operation] };
  publish(true);
  void sync();
}
export function useLedger() {
  const result = useSyncExternalStore(subscribe, () => snapshot);
  useEffect(() => {
    const foreground = () => { if (document.visibilityState === 'visible') void sync(); };
    const online = () => void sync();
    const periodic = setInterval(foreground, 60000);
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', foreground);
    foreground();
    return () => {
      clearInterval(periodic);
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', foreground);
    };
  }, []);
  return result;
}
