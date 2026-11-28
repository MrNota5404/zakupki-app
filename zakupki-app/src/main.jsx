import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import './style.css';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const STATUSES = ['Заказано', 'В пути', 'Частично доставлено', 'Доставлено', 'Отменено'];
const emptyForm = { product: '', supplier: '', quantity: 1, received: 0, status: 'Заказано', order_date: '', delivery_date: '', object_name: '', comment: '' };

function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthLoading(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || !supabase) { setItems([]); return; }
    let alive = true;
    const load = async () => {
      setLoading(true); setError('');
      const { data, error } = await supabase.from('purchases').select('*').order('created_at', { ascending: false });
      if (!alive) return;
      if (error) setError(error.message); else setItems(data || []);
      setLoading(false);
    };
    load();
    const channel = supabase.channel('purchases-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'purchases' }, load)
      .subscribe();
    return () => { alive = false; supabase.removeChannel(channel); };
  }, [session]);

  const filtered = useMemo(() => items.filter(x =>
    (!filter || x.status === filter) &&
    `${x.product} ${x.supplier} ${x.object_name || ''} ${x.comment || ''}`.toLowerCase().includes(search.toLowerCase())
  ), [items, filter, search]);

  const count = status => items.filter(x => x.status === status).length;
  const setField = (key, value) => setForm(old => ({ ...old, [key]: value }));

  async function authSubmit(e) {
    e.preventDefault(); setError(''); setAuthLoading(true);
    const result = authMode === 'login'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    setAuthLoading(false);
    if (result.error) setError(result.error.message);
    else if (authMode === 'signup' && !result.data.session) setError('Проверьте почту и подтвердите регистрацию, затем войдите.');
  }

  async function signOut() { await supabase.auth.signOut(); }
  function openNew() { setEditing(null); setForm(emptyForm); setError(''); setModal(true); }
  function openEdit(item) {
    setEditing(item.id);
    setForm({ ...emptyForm, ...item });
    setError(''); setModal(true);
  }

  async function save(e) {
    e.preventDefault(); setError('');
    const quantity = Number(form.quantity), received = Number(form.received);
    if (!form.product.trim() || !form.supplier.trim()) return setError('Укажите товар и поставщика.');
    if (quantity < 1 || received < 0 || received > quantity) return setError('Проверьте количество: доставлено не может быть больше заказанного.');
    let status = form.status;
    if (status !== 'Отменено' && received === quantity) status = 'Доставлено';
    else if (status !== 'Отменено' && received > 0) status = 'Частично доставлено';
    const payload = { ...form, quantity, received, status, product: form.product.trim(), supplier: form.supplier.trim() };
    delete payload.id; delete payload.created_at; delete payload.updated_at; delete payload.created_by;
    const result = editing
      ? await supabase.from('purchases').update(payload).eq('id', editing)
      : await supabase.from('purchases').insert({ ...payload, created_by: session.user.id });
    if (result.error) setError(result.error.message);
    else setModal(false);
  }

  async function remove(item) {
    if (!confirm(`Удалить закупку «${item.product}»?`)) return;
    const { error } = await supabase.from('purchases').delete().eq('id', item.id);
    if (error) setError(error.message);
  }

  function exportCsv() {
    const rows = [['Товар','Поставщик','Количество','Доставлено','Статус','Дата заказа','Ожидаемая доставка','Объект','Комментарий'],
      ...filtered.map(x => [x.product,x.supplier,x.quantity,x.received,x.status,x.order_date,x.delivery_date,x.object_name,x.comment])];
    const csv = '\\ufeff' + rows.map(row => row.map(v => `"${String(v ?? '').replaceAll('"','""')}"`).join(';')).join('\\r\\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'zakupki.csv'; a.click(); URL.revokeObjectURL(url);
  }

  if (!supabase) return <main className="setup"><h1>Нужно подключить Supabase</h1><p>Создайте файл <code>.env</code> по образцу <code>.env.example</code>, добавьте URL проекта и публичный ключ Supabase, затем перезапустите приложение.</p></main>;
  if (authLoading) return <main className="setup">Загрузка…</main>;
  if (!session) return <main className="auth-wrap"><form className="auth card" onSubmit={authSubmit}>
    <div className="brand-icon">З</div><h1>Закупки</h1><p className="muted">Общий контроль заказов и поставок</p>
    <label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@company.com"/></label>
    <label>Пароль<input type="password" minLength="6" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Минимум 6 символов"/></label>
    {error && <div className="alert">{error}</div>}
    <button className="btn primary" disabled={authLoading}>{authMode === 'login' ? 'Войти' : 'Создать аккаунт'}</button>
    <button type="button" className="link-btn" onClick={()=>{setAuthMode(authMode==='login'?'signup':'login');setError('')}}>{authMode==='login'?'Первый вход? Создать аккаунт':'Уже есть аккаунт? Войти'}</button>
  </form></main>;

  return <div className="app">
    <header className="topbar"><div className="brand"><div className="brand-icon">З</div><div><b>Закупки</b><small>Контроль поставок</small></div></div><div className="user"><span>{session.user.email}</span><button className="btn light" onClick={signOut}>Выйти</button></div></header>
    <main className="container">
      <div className="heading"><div><h1>Реестр закупок</h1><p className="muted">Изменения синхронизируются у всех сотрудников</p></div><button className="btn primary" onClick={openNew}>＋ Добавить закупку</button></div>
      <section className="stats">
        <div className="stat card"><span>Всего позиций</span><b>{items.length}</b></div>
        <div className="stat card"><span>Заказано</span><b>{count('Заказано')}</b></div>
        <div className="stat card"><span>В пути</span><b>{count('В пути')}</b></div>
        <div className="stat card"><span>Доставлено</span><b>{count('Доставлено')}</b></div>
      </section>
      {error && <div className="alert global-alert">{error}</div>}
      <section className="card register">
        <div className="toolbar"><h2>Закупки <small>{filtered.length} позиций</small></h2><button className="btn light" onClick={exportCsv}>⇩ Excel / CSV</button></div>
        <div className="filters"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Поиск по товару, поставщику, объекту…"/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Все статусы</option>{STATUSES.map(s=><option key={s}>{s}</option>)}</select></div>
        {loading ? <p className="muted">Загрузка закупок…</p> : filtered.length === 0 ? <div className="empty">Пока нет закупок. Нажмите «Добавить закупку».</div> :
        <div className="table-scroll"><table><thead><tr><th>Товар / объект</th><th>Поставщик</th><th>Количество</th><th>Статус</th><th>Доставка</th><th></th></tr></thead><tbody>
          {filtered.map(x=><tr key={x.id}><td><b>{x.product}</b><small>{x.object_name || 'Объект не указан'}</small>{x.comment && <small>{x.comment}</small>}</td><td>{x.supplier}</td><td>{x.received} / {x.quantity}</td><td><span className={`badge ${statusClass(x.status)}`}>{x.status}</span></td><td><div className="dates">{x.delivery_date ? `Ожидается: ${x.delivery_date}` : 'Дата не указана'}<div className="progress"><i style={{width:`${Math.min(100, x.quantity ? x.received/x.quantity*100 : 0)}%`}}/></div></div></td><td><div className="row-actions"><button className="icon-btn" title="Изменить" onClick={()=>openEdit(x)}>✎</button><button className="icon-btn danger" title="Удалить" onClick={()=>remove(x)}>×</button></div></td></tr>)}
        </tbody></table></div>}
      </section>
      <p className="footnote">Общая база данных · Обновление в реальном времени · Доступ по учётной записи</p>
    </main>
    {modal && <div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(false)}}><form className="modal card" onSubmit={save}>
      <div className="modal-head"><h2>{editing?'Изменить закупку':'Новая закупка'}</h2><button type="button" className="icon-btn" onClick={()=>setModal(false)}>×</button></div>
      <div className="form-grid">
        <label className="wide">Название товара<input required value={form.product} onChange={e=>setField('product',e.target.value)} placeholder="Например, Кабель ВВГ 3×2.5"/></label>
        <label className="wide">Поставщик<input required value={form.supplier} onChange={e=>setField('supplier',e.target.value)} placeholder="Название компании"/></label>
        <label>Количество заказано<input type="number" min="1" required value={form.quantity} onChange={e=>setField('quantity',e.target.value)}/></label>
        <label>Количество доставлено<input type="number" min="0" required value={form.received} onChange={e=>setField('received',e.target.value)}/></label>
        <label>Статус<select value={form.status} onChange={e=>setField('status',e.target.value)}>{STATUSES.map(s=><option key={s}>{s}</option>)}</select></label>
        <label>Объект<input value={form.object_name||''} onChange={e=>setField('object_name',e.target.value)} placeholder="Название объекта"/></label>
        <label>Дата заказа<input type="date" value={form.order_date||''} onChange={e=>setField('order_date',e.target.value)}/></label>
        <label>Ожидаемая доставка<input type="date" value={form.delivery_date||''} onChange={e=>setField('delivery_date',e.target.value)}/></label>
        <label className="wide">Комментарий<textarea rows="3" value={form.comment||''} onChange={e=>setField('comment',e.target.value)} placeholder="Дополнительная информация"/></label>
      </div>
      {error && <div className="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="btn light" onClick={()=>setModal(false)}>Отмена</button><button className="btn primary">Сохранить</button></div>
    </form></div>}
  </div>;
}
function statusClass(s){return ({'Заказано':'gray','В пути':'blue','Частично доставлено':'amber','Доставлено':'green','Отменено':'red'})[s]||'gray'}
createRoot(document.getElementById('root')).render(<App/>);
