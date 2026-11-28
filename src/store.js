import { useEffect, useSyncExternalStore } from 'react';
import { apply, defaults } from './domain.js';

const storageKey = 'ledger-data-v1';
const empty = { transactions: [], rules: [], settings: defaults };
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.data && Array.isArray(saved.queue)) return saved;
  } catch { /* A purged or damaged cache starts fresh. */ }
  return { data: empty, queue: [], key: '' };
}

let state = restore();
let status = '';
let snapshot;
let running = false;
let rerun = false;
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
function publish(save = false) {
  if (save) {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch { status = 'Device storage is full or unavailable. Keep this app open until changes sync.'; }
  }
  snapshot = { key: state.key, data: state.queue.reduce(apply, state.data), pending: state.queue.length, status };
  listeners.forEach(listener => listener());
}
publish();

async function request(action, operation) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const result = await fetch('/api/ledger', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, operation, key: state.key }), signal: controller.signal
    });
    const response = await result.json();
    if (!response.ok) throw new Error(response.error);
    return response.data;
  } finally { clearTimeout(timeout); }
}
export async function sync() {
  if (!state.key) return;
  if (running) { rerun = true; return; }
  if (navigator.onLine === false) { status = 'Offline · changes stay on this device until synced'; publish(); return; }
  running = true;
  try {
    while (state.queue.length) {
      const [operation] = state.queue;
      const data = await request('mutate', operation);
      state = { ...state, data, queue: state.queue.slice(1) };
      status = '';
      publish(true);
    }
    const data = await request('read');
    state = { ...state, data };
    status = '';
    publish(true);
  } catch (error) {
    status = ['SyntaxError','AbortError','TypeError'].includes(error.name)
      ? 'Cloud sync unavailable. Check the connection and deployment.' : error.message;
    publish();
  } finally {
    running = false;
    if (rerun) { rerun = false; void sync(); }
  }
}
export function connect(key) {
  if (running) return false;
  state = { ...state, key: key.trim() };
  status = '';
  publish(true);
  void sync();
  return true;
}
export function commit(operation) {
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
