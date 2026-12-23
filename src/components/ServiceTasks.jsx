import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { PARIS_STORE_ID, DONER_STORE_ID } from "../lib/stores.js";
import { supabase } from "../lib/supabase.js";
import FormPencere, { altlikStil } from "./FormPencere.jsx";
import Ikon from "./Ikon.jsx";
import "./serviceTasks.css";

const TaskContext = createContext({ count: 0, disabled: true });
export const useServiceTasks = () => useContext(TaskContext);
const units = [PARIS_STORE_ID, DONER_STORE_ID].filter(Boolean);
const unitName = id => id === DONER_STORE_ID ? "Mutfak" : "Paris";
const columns = "id,store_id,title,description,assigned_to,done,done_by,done_at,created_at,updated_at";
const stamp = new Intl.DateTimeFormat("tr-TR",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Istanbul"});
const localDay = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul"});
// Use the service date in Istanbul even on a phone set to another time zone.
const day = instant => localDay.format(new Date(instant).getTime() - 3 * 3600000);
const access = (person, store) => person?.is_active && person.role !== "viewer" &&
  (person.store_ids?.includes(store) || (store === DONER_STORE_ID && person.store_ids?.includes(PARIS_STORE_ID)));

function visible(tasks, user, admin) {
  const rank = t => !t.assigned_to?.length ? 2 : t.assigned_to.length === 1 ? 0 : 1;
  if (admin) return tasks;
  return tasks.filter(t=>!t.assigned_to?.length || t.assigned_to.includes(user.id)).sort((a,b)=>rank(a)-rank(b));
}

// Page even an all-time history. A default PostgREST row cap must not silently
// turn a lifetime total into the last 1,000 completions.
async function listTasks(done, actor) {
  const rows = [];
  for (let offset=0; ; offset+=500) {
    let q = supabase.from("tasks").select(columns).in("store_id",units).eq("done",done);
    if (actor) q = q.eq("done_by",actor);
    const { data, error } = await q.order(done?"done_at":"created_at",{ascending:false})
      .order("id").range(offset,offset+499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

export function ServiceTaskProvider({ children, canManage }) {
  const { staffUser, isAdmin } = useAuth();
  if (!staffUser || !units.some(id=>access(staffUser,id))) return children;
  return <LiveTasks key={staffUser.id + ":" + staffUser.role} user={staffUser} admin={!!(canManage && isAdmin)}>{children}</LiveTasks>;
}

function LiveTasks({ children, user, admin }) {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [last, setLast] = useState(null);
  const [version, setVersion] = useState(0);
  const lock = useRef(false), sequence = useRef(0);
  useEffect(()=>{
    if (!last) return;
    const timer = setTimeout(()=>setLast(null), 15000);
    return ()=>clearTimeout(timer);
  },[last]);
  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const next = visible(await listTasks(false),user,admin);
      if (seq !== sequence.current) return;
      setLast(prev=>prev && next.some(t=>t.id===prev.id) ? null : prev);
      setRows(prev => prev && prev.length === next.length && prev.every((t,i)=>
        t.id === next[i].id && t.updated_at === next[i].updated_at) ? prev : next);
      setFailed(false);
    } catch {
      if (seq === sequence.current) setFailed(true);
    }
  }, [user, admin]);
  useEffect(()=>{
    refresh();
    let timer;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(()=>{ refresh(); setVersion(v=>v+1); },250);
    };
    const wake = () => { if (document.visibilityState === "visible") update(); };
    const channel = supabase.channel("service-tasks-" + user.id)
      .on("postgres_changes",{event:"*", schema:"public",table:"tasks"},update).subscribe();
    window.addEventListener("focus",wake);
    document.addEventListener("visibilitychange",wake);
    // Reconcile a missed event after sleep or a completion by another worker.
    const poll = setInterval(()=>{ if (document.visibilityState === "visible") refresh(); },15000);
    return () => {
      ++sequence.current;
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener("focus",wake);
      document.removeEventListener("visibilitychange",wake);
      supabase.removeChannel(channel);
    };
  },[refresh,user.id]);

  async function write(key, request, success) {
    if (lock.current) return;
    lock.current = true;
    setBusy(key);
    setNotice("");
    try {
      const { data, error } = await request();
      if (error) throw error;
      if (!data) {
        setNotice("Görev başka bir cihazda güncellendi. Liste yenilendi.");
        setLast(null);
        return;
      }
      ++sequence.current;
      success(data);
      setVersion(v=>v+1);
      return true;
    } catch {
      setNotice("İşlem doğrulanamadı. Bağlantıyı ve görev listesini kontrol et.");
    } finally {
      lock.current = false;
      setBusy("");
      refresh();
    }
  }
  // Match the version the user actually saw. A second device cannot take
  // credit, undo someone else's newer completion or delete an updated job.
  function change(t, remove = false) {
    if (remove && !admin) return;
    if (!admin && (t.done ? t.done_by !== user.id : !visible([t],user,false).length)) return;
    return write(t.id,()=>{
      const query = remove ? supabase.from("tasks").delete() : supabase.from("tasks").update({done:!t.done});
      let match = query.eq("id",t.id).eq("done",t.done);
      if (t.updated_at) match = match.eq("updated_at",t.updated_at);
      return match.select(columns).maybeSingle();
    }, saved=>{
      setRows(prev=>visible([...(remove || saved.done ? [] : [saved]), ...(prev || []).filter(r=>r.id !== saved.id)],user,admin));
      setLast(remove || !saved.done ? null : saved);
    });
  }
  function add(draft) {
    if (!admin || !draft.title.trim()) return;
    return write("create",()=>supabase.from("tasks").insert({
      ...draft, title:draft.title.trim(), description:draft.description.trim() || null, created_by:user.id,
    }).select(columns).single(), saved=>{
      setRows(prev=>[saved,...(prev || []).filter(r=>r.id !== saved.id)]);
      setLast(null);
    });
  }
  const value = {count:rows?.length || 0,rows,admin,user,failed,notice,busy,last,version,refresh,change,add,
    dismiss:()=>setNotice("")};
  return <TaskContext.Provider value={value}>{children}</TaskContext.Provider>;
}

function Trouble() {
  const {failed,refresh,notice,dismiss} = useServiceTasks();
  return failed || notice ? <div className="st-alert" role="alert">
    {failed ? "Görevler güncellenemedi." : notice}
    <button onClick={()=>{dismiss();refresh();}}>Yenile</button>
  </div> : null;
}

function Remove({task}) {
  const { busy, change } = useServiceTasks();
  const [armed,setArmed] = useState(false);
  useEffect(()=>{
    if (armed) {
      const timer = setTimeout(()=>setArmed(false),4000);
      return ()=>clearTimeout(timer);
    }
  },[armed]);
  return <button className="st-delete" aria-label={(armed?"Silmeyi onayla · ":"Görevi sil · ") + task.title}
    disabled={!!busy} onClick={()=>{if (armed) change(task,true);setArmed(!armed);}}>
    {armed ? "Sil?" : <Ikon ad="cop" boy={16}/>}
  </button>;
}

function Pending({ members, store, compact=false, showAll }) {
  const { rows, user, admin, last, change, busy, failed } = useServiceTasks();
  if (!rows) return failed ? null : <p>Görevler yükleniyor…</p>;
  const jobs = rows.filter(t=>!store || t.store_id === store);
  const recent = last && (!store || last.store_id === store) && !jobs.some(t=>t.id === last.id);
  return <div className="st-card">
    {(compact ? jobs.slice(0,2) : jobs).map(t=>{
      const mine = t.assigned_to?.length === 1 && t.assigned_to[0] === user.id;
      const audience = mine ? "Sana atandı" : !t.assigned_to?.length ? "Herkes" :
        t.assigned_to.map(id=>members.find(p=>p.id === id)?.name).filter(Boolean).join(", ") ||
        (admin ? "Kişiye özel" : "Sana ve ekibe");
      return <div className="st-line" key={t.id}>
        <button className="st-task" onClick={e=>{if(e.detail<=1) change(t);}} disabled={!!busy}
          aria-label={"Görevi tamamla · "+t.title+" · "+unitName(t.store_id)+" · "+audience}>
          <span className="st-circle" aria-hidden="true">{busy===t.id?"…":""}</span>
          <span className="st-copy"><b>{t.title}</b>
            {t.description && <small>{t.description}</small>}
            <small>{unitName(t.store_id)} · <span className={mine?"st-mark":""}>{audience}</span></small>
          </span>
        </button>
        {!compact && admin && <Remove task={t}/>}
      </div>;
    })}
    {!jobs.length && !recent && <p role="status">Bekleyen görev yok</p>}
    {compact && jobs.length>2 && <button className="st-more" onClick={showAll}>{jobs.length-2} görev daha ›</button>}
    {recent && <div className="st-line st-info" role="status">
      <span className="st-copy"><span className="st-mark">{jobs.length?"Tamamladın":"Tüm görevler tamamlandı"}</span>
        <small>{last.title}</small></span>
      <button disabled={!!busy} onClick={()=>change(last)}>Geri al</button>
    </div>}
  </div>;
}

function Assign({ members, initial, close }) {
  const { busy, add, user } = useServiceTasks();
  const stores = units.filter(id=>user.store_ids?.includes(id));
  const [store,setStore] = useState(initial || stores[0]);
  const [picked,setPicked] = useState([]);
  const [title,setTitle] = useState(""), [description,setDescription] = useState("");
  const candidates = members.filter(p=>access(p,store));
  async function submit(e) {
    e.preventDefault();
    if (await add({title,description,store_id:store,assigned_to:picked})) close(store);
  }
  return <form onSubmit={submit} className="st-form">
    <input placeholder="Görev adı" aria-label="Görev adı" value={title} autoFocus maxLength={120}
      onChange={e=>setTitle(e.target.value)} required />
    <textarea placeholder="Açıklama (isteğe bağlı)" aria-label="Açıklama" value={description}
      onChange={e=>setDescription(e.target.value)} rows={2} maxLength={1000}/>
    <b>Bölüm</b>
    <div className="st-options">{stores.map(id=><button type="button" key={id} aria-pressed={id===store}
      onClick={()=>{if(id!==store){setStore(id);setPicked([]);}}}>{unitName(id)}</button>)}</div>
    <b>Kime?</b>
    <div className="st-options">
      <button type="button" aria-pressed={!picked.length} onClick={()=>setPicked([])}>Herkes</button>
      {candidates.map(p=><button type="button" key={p.id} aria-pressed={picked.includes(p.id)}
        onClick={()=>setPicked(prev=>prev.includes(p.id)?prev.filter(id=>id!==p.id):[...prev,p.id])}>{p.name}</button>)}
    </div>
    <small>{picked.length ? "Görevi seçtiğin kişiler görür." : "Görevi tüm ekip görür."} İlk tamamlayan işaretleyince görev kapanır.</small>
    <div className="st-options" style={altlikStil}>
      <button type="button" disabled={!!busy} onClick={()=>close()}>Vazgeç</button>
      <button className="st-primary" disabled={!!busy || !title.trim() || !store} type="submit">
        {busy ? "Kaydediliyor…" : "Görevi ata"}
      </button>
    </div>
  </form>;
}

function periodFor(period, step, today) {
  if (period === 2) return null;
  const start = new Date(today+"T00:00:00Z"), end = new Date(start);
  if (!period) {
    start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7-step*7);
    end.setTime(start.getTime()+6*86400000);
  } else {
    start.setUTCMonth(start.getUTCMonth()-step,1);
    end.setUTCMonth(end.getUTCMonth()+1-step,0);
  }
  const lo = start.toISOString().slice(0,10);
  const hi = step ? end.toISOString().slice(0,10) : today;
  const date = new Intl.DateTimeFormat("tr-TR",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  return {lo,hi,label:date.formatRange ? date.formatRange(start,new Date(hi+"T00:00:00Z")) : lo+" – "+hi};
}

function ranking(members, done, store) {
  const counts = new Map();
  for (const row of done) counts.set(row.done_by,(counts.get(row.done_by)||0)+1);
  const people = members.filter(p=>counts.has(p.id) || (p.role !== "admin" &&
    (store ? access(p,store) : units.some(id=>access(p,id)))));
  const ranked = people.map(p=>({id:p.id,name:p.name,n:counts.get(p.id)||0}));
  for (const [id,n] of counts) {
    if (!ranked.some(p=>p.id===id)) ranked.push({id,name:"Eski personel",n});
  }
  return ranked.sort((a,b)=>b.n-a.n);
}

function Archive({ members, store }) {
  const { user, admin, busy, version, change } = useServiceTasks();
  const [history,setHistory] = useState(null), [error,setError] = useState(false);
  const [period,setPeriod] = useState(admin?0:2), [step,setStep] = useState(0);
  const [who,setWho] = useState(""), [page,setPage] = useState(0), [retry,setRetry] = useState(0);
  useEffect(()=>{
    let active = true;
    listTasks(true, admin ? null : user.id).then(tasks=>{
      if(active) {setHistory(tasks);setError(false);}
    }).catch(()=>{if(active)setError(true);});
    return ()=>{active=false;};
  },[user.id,admin,version,retry]);
  if(error) return <div role="alert" className="st-alert">Tamamlanan görevler yüklenemedi.
    <button onClick={()=>setRetry(v=>v+1)}>Yenile</button></div>;
  if(!history) return <p>Yükleniyor…</p>;
  const today = day(Date.now()), interval = periodFor(period,step,today);
  const complete = history.filter(t=>!store || t.store_id===store);
  const done = interval ? complete.filter(t=>t.done_at && day(t.done_at)>=interval.lo && day(t.done_at)<=interval.hi) : complete;
  const ranks = admin ? ranking(members,done,store) : [];
  const hits = who==="" ? done : done.filter(t=>t.done_by===who);
  const from = Math.min(page,Math.max(0,Math.ceil(hits.length/8)-1))*8;
  function reset() { setPage(0);setWho(""); }
  return <>
    {admin && <>
      <div className="st-options st-tabs">{["Bu hafta","Bu ay","Tüm zamanlar"].map((label,i)=>
        <button key={label} aria-pressed={i===period} onClick={()=>{setPeriod(i);setStep(0);reset();}}>{label}</button>)}
      </div>
      {interval && <div className="st-head">
        <button aria-label="Önceki dönem" disabled={!complete.some(t=>t.done_at && day(t.done_at)<interval.lo)}
          onClick={()=>{setStep(step+1);reset();}}>‹</button>
        <small>{interval.label}</small>
        <button aria-label="Sonraki dönem" disabled={!step} onClick={()=>{setStep(step-1);reset();}}>›</button>
      </div>}
      <h3>{done.length} görev tamamlandı</h3>
      <div className="st-card">{ranks.map(p=><button key={p.id || "unknown"} className="st-rank" aria-pressed={who===p.id}
        aria-label={p.name+" · "+p.n+" görev"} onClick={()=>{setWho(who===p.id?"":p.id);setPage(0);}}>
        <span>{p.name}</span><i><i style={{width:(p.n/Math.max(1,ranks[0].n))*100+"%"}}/></i><b>{p.n}</b>
      </button>)}</div>
    </>}
    <div className="st-head">
      <b>{who==="" ? (admin ? "Tamamlanan görevler" : "Tamamladıkların") :
        (members.find(p=>p.id===who)?.name || "Eski personel")+" · "+hits.length+" görev"}</b>
      {who!=="" && <button onClick={reset}>Tüm ekip</button>}
    </div>
    <div className="st-card">
      {!hits.length && <p>Bu dönemde tamamlanan görev yok.</p>}
      {hits.slice(from,from+8).map(t=><div key={t.id} className="st-line st-info">
        <span className="st-copy"><b>{t.title}</b>{t.description && <small>{t.description}</small>}
          <small>{unitName(t.store_id)} · {admin ? members.find(p=>p.id===t.done_by)?.name || "Eski personel" : "Sen"}
            {t.done_at && " · "+stamp.format(new Date(t.done_at))}</small>
        </span>
        {(admin || (t.done_by===user.id && t.done_at && day(t.done_at)===today)) &&
          <button aria-label={"Geri al · "+t.title} onClick={()=>change(t)} disabled={!!busy}>Geri al</button>}
        {admin && <Remove task={t}/>}
      </div>)}
    </div>
    {hits.length>8 && <div className="st-head">
      <button disabled={!from} onClick={()=>setPage(from/8-1)}>Önceki</button>
      <small>{from+1}–{Math.min(from+8,hits.length)} / {hits.length}</small>
      <button disabled={from+8>=hits.length} onClick={()=>setPage(from/8+1)}>Sonraki</button>
    </div>}
  </>;
}

function TaskPanel({ close }) {
  const { admin, count, busy, dismiss } = useServiceTasks();
  const [screen,setScreen] = useState("list"), [store,setStore] = useState("");
  const [members,setMembers] = useState([]), [error,setError] = useState(false), [retry,setRetry] = useState(0);
  useEffect(()=>{
    let active = true;
    async function load() {
      try {
        const { data,error } = await supabase.from("staff").select("id,name,is_active,role,store_ids").order("name");
        if (error) throw error;
        if (active) {setMembers(data);setError(false);}
      } catch {if (active) setError(true);}
    }
    load();
    return ()=>{active=false;};
  },[retry]);
  function go(page) {if (!busy) {dismiss();setScreen(page);}}
  const title = screen==="create" ? "Görev ata" : screen==="stats" ?
    (admin ? "Görev istatistikleri" : "Tamamlananlar") : "Görevler";
  const body = <div className="st-box">
    <Trouble/>
    {error && <div className="st-alert" role="alert">Ekip listesi yüklenemedi.
      <button onClick={()=>setRetry(i=>i+1)}>Yenile</button></div>}
    {screen==="create" && admin ? <Assign members={members} initial={store}
      close={id=>{if (id) setStore(id);setScreen("list");}}/> : <>
      {screen==="list" ? <div className="st-head">
        <button onClick={()=>go("stats")}>{admin?"İstatistik":"Tamamlananlar"} ›</button>
        {admin && <button disabled={!members.length} onClick={()=>go("create")}>+ Görev ata</button>}
      </div> : <button onClick={()=>go("list")}>‹ Bekleyen görevlere dön</button>}
      {units.length>1 && <div className="st-options st-tabs">
        {["",...units].map(id=><button key={id} aria-pressed={id===store}
          onClick={()=>setStore(id)}>{id?unitName(id):"Tümü"}</button>)}
      </div>}
      {screen==="list" ? <>
        <h3>Bekleyen görevler {!store && count>0 ? "· "+count : ""}</h3>
        <Pending members={members} store={store}/>
      </> : <Archive key={store} members={members} store={store}/>}
    </>}
  </div>;
  if (close) return createPortal(<FormPencere key={screen} title={title} onClose={()=>{if(!busy)close();}}>{body}</FormPencere>,document.body);
  return <section className="st-page"><h1>{title}</h1>{body}</section>;
}

export default function ServiceTasks({ expanded=false }) {
  const { disabled, count } = useServiceTasks();
  const [open,setOpen] = useState(false);
  if (disabled) return null;
  if (expanded) return <TaskPanel/>;
  return <section className="st-box" aria-label="Bugünün görevleri">
    <div className="st-head"><h3>Bekleyen görevler {count>0 && <span className="st-count">{count}</span>}</h3>
      <button aria-label="Tüm görevler" onClick={()=>setOpen(true)}>Tümü ›</button>
    </div>
    <Trouble/>
    <Pending members={[]} compact showAll={()=>setOpen(true)}/>
    {open && <TaskPanel close={()=>setOpen(false)}/>}
  </section>;
}
