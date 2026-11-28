import { afterCalibration, flow, normalize, round, spend, today } from './domain.js';

export const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const inr = value => money.format(value);
export const monthName = month => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-01T00:00:00Z'));
export function monthEnd(month) {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, number, 0);
  return date.toISOString().slice(0, 10);
}
const sum = (rows, value) => round(rows.reduce((total, row) => total + value(row), 0));

export function metrics(data, date = today()) {
  const month = date.slice(0, 7);
  const [year, number, day] = date.split('-').map(Number);
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const rows = data.transactions.filter(row => row.date.slice(0, 7) === month && row.date <= date);
  const { monthlyBudget: budget, recurringTemplates, baseBalance, lastCalibratedDate } = data.settings;
  const spent = sum(rows, spend);
  const debits = sum(rows, row => row.type === 'debit' ? row.amount : 0);
  const credited = sum(rows, row => row.type === 'credit' ? row.amount : 0);
  const outliers = sum(rows.filter(row => row.isOutlier), spend);
  const burn = (spent - outliers) / day;
  const claimed = new Set();
  const upcoming = recurringTemplates.filter(template => {
    const paid = rows.find(row => !claimed.has(row.id) && row.type === 'debit' && round(row.amount) === template.amount
      && normalize(row.merchant) === normalize(template.name));
    if (paid) claimed.add(paid.id);
    return !paid && Math.min(template.day, days) >= day;
  }).map(template => ({ ...template, due: Math.min(template.day, days) }));
  const fixed = sum(upcoming, item => item.amount);
  const forecast = round(burn * days + outliers + fixed);
  const previousMonth = new Date(Date.UTC(year, number - 2, 1)).toISOString().slice(0, 7);
  const previousSpend = sum(data.transactions.filter(row => row.date.startsWith(previousMonth)), spend);
  const byCategory = new Map();
  const byMerchant = new Map();
  const byDay = Array(days).fill(0);
  for (const row of rows) {
    const value = spend(row);
    if (!value) continue;
    byCategory.set(row.category, (byCategory.get(row.category) || 0) + value);
    byMerchant.set(row.merchant, (byMerchant.get(row.merchant) || 0) + value);
    byDay[Number(row.date.slice(-2)) - 1] += value;
  }
  let cumulative = 0;
  let weekdays = 0, weekends = 0, weekdaySpend = 0, weekendSpend = 0;
  const timeline = byDay.map((amount, index) => {
    const n = index + 1;
    if (n <= day) {
      cumulative += amount;
      const weekday = new Date(Date.UTC(year, number - 1, n)).getUTCDay();
      if (weekday === 0 || weekday === 6) { weekends++; weekendSpend += amount; }
      else { weekdays++; weekdaySpend += amount; }
    }
    return {
      day: n, spend: n <= day ? round(amount) : null,
      actual: n <= day ? round(cumulative) : null,
      projected: n < day ? null : n === day && day < days ? spent : round(spent + (n - day) * burn + sum(upcoming.filter(item => item.due <= n), item => item.amount)),
      pace: budget ? round(budget * n / days) : null
    };
  });
  const cashflow = Array.from({ length: 6 }, (_, index) => {
    const key = new Date(Date.UTC(year, number - 6 + index, 1)).toISOString().slice(0, 7);
    const entries = data.transactions.filter(row => row.date.startsWith(key) && row.date <= date);
    return { month: monthName(key).split(' ')[0].slice(0, 3),
      credits: sum(entries.filter(row => row.type === 'credit'), row => row.amount),
      debits: sum(entries.filter(row => row.type === 'debit'), row => row.amount) };
  });
  return {
    month, rows, days, day, budget, spent, debits, credited, forecast, previousSpend, burn, fixed, outliers,
    remaining: round(budget - spent), safe: round(Math.max(0, budget - spent) / (days - day + 1)),
    balance: round(baseBalance + sum(data.transactions.filter(row => row.date <= date && afterCalibration(row, lastCalibratedDate)), flow)),
    pending: sum(data.transactions.filter(row => row.isPendingSplit && row.type === 'debit'), row => row.amount - spend(row)),
    breakdown: [...byCategory].map(([name, value]) => ({ name, value: round(value) })).sort((a,b) => b.value - a.value),
    merchants: [...byMerchant].sort((a,b) => b[1] - a[1]).slice(0, 5),
    weekday: weekdays ? weekdaySpend / weekdays : 0, weekend: weekends ? weekendSpend / weekends : 0,
    timeline, cashflow
  };
}
