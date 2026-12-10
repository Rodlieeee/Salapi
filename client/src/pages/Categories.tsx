import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useApi } from '../hooks';
import type { Category, TxType } from '../types';
import { useToast } from '../components/Toast';

export default function Categories() {
  const toast = useToast();
  const { data, reload } = useApi<Category[]>('/categories');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TxType>('expense');
  const [color, setColor] = useState('#5e81ac');

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post('/categories', { name, kind, color });
      setName('');
      reload();
    } catch (err) { toast((err as Error).message, 'error'); }
  }
  async function recolor(c: Category, newColor: string) {
    await api.put(`/categories/${c.id}`, { name: c.name, color: newColor });
    reload();
  }
  async function rename(c: Category) {
    const n = prompt('Rename category', c.name);
    if (!n || n === c.name) return;
    try { await api.put(`/categories/${c.id}`, { name: n, color: c.color }); reload(); }
    catch (err) { toast((err as Error).message, 'error'); }
  }
  async function remove(c: Category) {
    if (!confirm(`Delete “${c.name}”? Its transactions will become Uncategorized.`)) return;
    await api.del(`/categories/${c.id}`);
    reload();
  }

  const group = (k: TxType) => (data ?? []).filter((c) => c.kind === k);

  return (
    <>
      <header className="page-head"><h1>Categories</h1></header>
      <form className="card inline-form" onSubmit={add}>
        <input placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} required />
        <select value={kind} onChange={(e) => setKind(e.target.value as TxType)}>
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color" />
        <button className="btn primary">Add</button>
      </form>
      <div className="grid2">
        {(['expense', 'income'] as const).map((k) => (
          <section className="card" key={k}>
            <h3>{k === 'expense' ? 'Expense categories' : 'Income categories'}</h3>
            <ul className="cat-admin">
              {group(k).map((c) => (
                <li key={c.id}>
                  <input type="color" value={c.color} onChange={(e) => recolor(c, e.target.value)} aria-label={`Color for ${c.name}`} />
                  <span>{c.name}</span>
                  <button className="link-btn" onClick={() => rename(c)}>Rename</button>
                  <button className="link-btn danger" onClick={() => remove(c)}>Delete</button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
