import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { supabase } from "../../lib/supabase.js";
import { PARIS_STORE_ID, DONER_STORE_ID } from "../../lib/stores.js";
import { fmtTL } from "../../lib/cashCount.js";
import "../staff/serviceToday.css";

const stamp = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul"}).format(new Date(Date.now()-10800000));
const plus = (d,n) => new Date(Date.parse(d+"T12:00Z")+n*86400000).toISOString().slice(0,10);
const short = d => new Date(d+"T12:00Z").toLocaleDateString("tr-TR",{day:"numeric",month:"short",timeZone:"Europe/Istanbul"});
const sum = (rows,k) => rows.reduce((s,r)=>s+Number(r[k]),0);

export default function ServiceReports(){
  const {staffUser,isAdmin}=useAuth();
  const scope=staffUser?.store_ids || [];
  const units=[[PARIS_STORE_ID,"Paris"],[DONER_STORE_ID,"Mutfak"]].filter(([id])=>id && scope.includes(id));
  const [unit,pickUnit]=useState(units[0]?.[0]);
  const [days,pickDays]=useState(1);
  const [tick,refresh]=useState(0);
  const [result,setResult]=useState(null);
  const end=stamp(), start=plus(end,1-days), key=[start,end,unit,tick].join("/");
  useEffect(()=>{
    if (!unit || !isAdmin) return;
    let alive=true;
    const args={p_store_id:unit,p_bas:start,p_bit:end};
    Promise.all([supabase.rpc("nip_gunluk_satis",args),supabase.rpc("nip_urun_satis",args)]).then(([series,items])=>{
      if (!alive) return;
      if (series.error || items.error) throw Error();
      const daily=series.data || [], products=items.data || [];
      if(Math.abs(sum(daily,"ciro")-sum(products,"ciro"))>.011) throw Error();
      setResult({key,daily,products});
    }).catch(()=>{if (alive) setResult({key,error:true})});
    return ()=>{alive=false};
  },[key,isAdmin,start,end,unit]);
  useEffect(()=>{
    const reload=()=>{if(!document.hidden) refresh(i=>i+1)};
    const timer=setInterval(reload,60000);
    window.addEventListener("focus",reload);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",reload)};
  },[]);
  if(!isAdmin) return null;
  if(!unit) return <p role="alert">Rapor için mağaza bulunamadı.</p>;
  const info=result?.key===key ? result : null;
  const unitName=unit===DONER_STORE_ID ? "Mutfak":"Paris";
  const link="/sales?unit="+(unit===DONER_STORE_ID?"mutfak":"paris")+"&days="+days;
  return <div className="nip-reports">
    <h1>Raporlar</h1>
    <div className="nip-r-tabs" aria-label="Bölüm">{units.map(([id,title])=>
      <button key={id} aria-pressed={unit===id} onClick={()=>pickUnit(id)}>{title}</button>)}</div>
    <div className="nip-r-period">{[1,7,14,30].map(n=>
      <button key={n} aria-pressed={days===n} onClick={()=>pickDays(n)}>{n===1?"Bugün":n+" gün"}</button>)}</div>
    {!info ? <p role="status">Satışlar yükleniyor…</p> : info.error ?
      <div className="nip-retry" role="alert">Rapor doğrulanamadı.<button onClick={()=>refresh(v=>v+1)}>Tekrar dene</button></div> :
      <>
        <section className="nip-r-card">
          <div className="nip-r-info">{unitName} · {days===1?short(end):short(start)+" – "+short(end)}</div>
          <strong>{fmtTL(sum(info.daily,"ciro"))}</strong>
          <div className="nip-report-row"><span>Satılan ürün</span><b>{sum(info.daily,"adet").toLocaleString("tr-TR")}</b></div>
          <div className="nip-report-row"><span>Fiş</span><b>{sum(info.daily,"siparis")}</b></div>
        </section>
        <div className="nip-r-info">Kapanan hesaplardaki {unitName} ürünleri. Hesaba yazılanlar satışa dahildir. Tahsilatı Bugün’de görebilirsin.</div>
        <section className="nip-r-card">
          <h2>En çok satılanlar</h2>
          {info.products.slice(0,5).map((p,i)=><div className="nip-report-row" key={i}><span>{p.urun}<small>{p.adet} adet</small></span><b>{fmtTL(p.ciro)}</b></div>)}
          {!info.products.length && <p>Bu dönemde satış yok.</p>}
          <Link to={link} className="nip-report-row">Ürünler ve fişler <span>›</span></Link>
        </section>
      </>}
    <div className="nip-r-card">
      <Link className="nip-report-row" to="/reports/detail">Günlük grafikler ve mutfak hakedişi <span>›</span></Link>
      <Link className="nip-report-row" to="/reports/operations">Servis özeti ve müşteri alışkanlıkları <span>›</span></Link>
      <Link className="nip-report-row" to="/tasks">Görevler ve ekip istatistikleri <span>›</span></Link>
    </div>
  </div>;
}
