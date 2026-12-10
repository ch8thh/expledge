import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { inr } from './finance.js';
import { categoryColor, Empty, TransactionList } from './views.jsx';

const axis = { fill: 'var(--muted)', fontSize: 10 };
const tooltip = { background: 'var(--surface)', border: '1px solid var(--field-border)', borderRadius: '12px', color: 'var(--ink)' };
const currencyAxis = n => n >= 1000 ? '₹' + Math.round(n / 1000) + 'k' : '₹' + n;

export default function Analytics({ m, historical, edit }) {
  const [category, setCategory] = useState('');
  const toggle = name => setCategory(current => current === name ? '' : name);
  return <div className="analytics-grid">
    <section className="card stack"><h3>Spend by category</h3>
      {m.breakdown.length ? <>
        <div className="donut" aria-label="Category breakdown">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={m.breakdown} nameKey="name" dataKey="value" innerRadius={62} outerRadius={83} paddingAngle={3} onClick={entry => toggle(entry.name)} isAnimationActive={false}>
              {m.breakdown.map(item => <Cell key={item.name} fill={categoryColor(item.name)} stroke="none" opacity={category && category !== item.name ? .32 : 1}/>)}
            </Pie></PieChart>
          </ResponsiveContainer>
          <div className="donut-value"><strong>{inr(m.spent)}</strong><span>Monthly spend</span></div>
        </div>
        <div className="stack tight">{m.breakdown.map(item => <button className="legend spread" key={item.name} aria-pressed={category === item.name} onClick={() => toggle(item.name)}>
          <span><i style={{ background: categoryColor(item.name) }}/>{item.name}</span>
          <span>{Math.round(100 * item.value / m.spent)}% · {inr(item.value)}</span>
        </button>)}</div>
      </> : <Empty>No spending recorded this month.</Empty>}
    </section>
    {category && <section className="stack"><div className="spread"><h3>{category}</h3><button className="text-button" onClick={() => setCategory('')}>Clear filter</button></div>
      <TransactionList rows={m.rows.filter(row => row.category === category && row.type === 'debit')} edit={edit}/>
    </section>}
    <Chart title="Daily spend" caption="Amber line shows average daily spend to date">
      <BarChart data={m.timeline}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="day" tick={axis} interval={4}/><YAxis width={45} tick={axis} tickFormatter={currencyAxis}/>
        <Tooltip contentStyle={tooltip} labelStyle={{ color: 'var(--ink)' }} formatter={inr} labelFormatter={n => 'Day ' + n}/><ReferenceLine y={m.spent / m.day} stroke="var(--warning)" strokeDasharray="4 4"/>
        <Bar dataKey="spend" name="Spend" fill="var(--chart-actual)" radius={[3,3,0,0]} isAnimationActive={false}/></BarChart>
    </Chart>
    <Chart title="Cumulative spend" caption={historical ? undefined : "Solid blue actual · dashed blue forecast · grey budget pace"}>
      <LineChart data={m.timeline}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="day" tick={axis} interval={4}/><YAxis width={45} tick={axis} tickFormatter={currencyAxis}/>
        <Tooltip contentStyle={tooltip} labelStyle={{ color: 'var(--ink)' }} formatter={inr} labelFormatter={n => 'Day ' + n}/>
        {!historical && <Line dataKey="pace" name="Ideal budget pace" stroke="var(--muted)" dot={false} isAnimationActive={false}/>}
        <Line dataKey="actual" name="Actual" stroke="var(--chart-actual)" strokeWidth={2} dot={false} isAnimationActive={false}/>
        {!historical && <Line dataKey="projected" name="Forecast" stroke="var(--chart-forecast)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false}/>}
      </LineChart>
    </Chart>
    <section className="card stack"><h3>Average daily spend</h3><div className="budget-detail average-detail">
      <div><span>Weekday</span><strong>{inr(m.weekday)}</strong></div><div><span>Weekend</span><strong>{inr(m.weekend)}</strong></div>
    </div></section>
    <section className="card stack"><h3>Top merchants</h3>{m.merchants.length ? m.merchants.map(([name, value]) => <div key={name} className="spread"><span>{name}</span><strong>{inr(value)}</strong></div>) : <p className="muted">No merchants for this month.</p>}</section>
    <Chart title="Six-month cashflow" caption="Green credits · red debits">
      <BarChart data={m.cashflow}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="month" tick={axis}/><YAxis width={45} tick={axis} tickFormatter={currencyAxis}/>
        <Tooltip contentStyle={tooltip} labelStyle={{ color: 'var(--ink)' }} formatter={inr}/><Bar dataKey="credits" name="Credits" fill="var(--chart-credit)" radius={[3,3,0,0]} isAnimationActive={false}/>
        <Bar dataKey="debits" name="Debits" fill="var(--chart-debit)" radius={[3,3,0,0]} isAnimationActive={false}/>
      </BarChart>
    </Chart>
  </div>;
}
function Chart({ title, caption, children }) {
  return <section className="card stack"><h3>{title}</h3>{caption && <p className="muted">{caption}</p>}
    <div className="chart"><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
  </section>;
}
