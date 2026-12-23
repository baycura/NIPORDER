import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { supabase } from "../../lib/supabase.js";
import { PARIS_STORE_ID } from "../../lib/stores.js";
import { fmtTL } from "../../lib/cashCount.js";
import { mapWeek, shiftFor, collectionTotals } from "../../lib/serviceWeek.js";
import ServiceTasks from "../../components/ServiceTasks.jsx";
import Ikon from "../../components/Ikon.jsx";
import "./serviceToday.css";

const dbRow = r => {
  if (r.error || !r.data?.[0]) throw r.error || new Error("Kasa bilgisi yok");
  return r.data[0];
};

function useCounter(store) {
  const [state,set] = useState(null);
  const [revision,reload] = useState(0);
  useEffect(() => {
    let alive = true, loading = false;
    async function refresh(){
      if (!alive || loading || document.hidden || !store) return;
      loading = true;
      try {
        const [a,b,ready] = await Promise.all([
          supabase.rpc("kasa_gun_ozeti", {p_store_id:store}),
          supabase.rpc("nip_kasa_durumu", {p_store_id:store}),
          supabase.from("orders").select("id,order_items!inner(kitchen_status)").eq("origin_store_id",store).in("status",["open","sent","preparing","ready"]).eq("order_items.kitchen_status","ready")
        ]);
        const row = dbRow(a), status = dbRow(b);
        if (status.isletme_gunu !== row.isletme_gunu || !row.isletme_gunu) throw Error();
        const amounts = collectionTotals(row);
        if (alive) set({store,row,status,amounts,ready:ready.error ? null : ready.data?.length || 0});
      } catch {
        if (alive) set({store,failed:true});
      } finally { loading=false; }
    }
    refresh();
    const timer = setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return () => {alive=false; clearInterval(timer); window.removeEventListener("focus",refresh); document.removeEventListener("visibilitychange",refresh);};
  },[store,revision]);
  return [state?.store === store ? state : null, () => {set(null); reload(n=>n+1)}];
}

function Roster({slot,serviceWeek}){
  if (!slot) return null;
  return <details className="nip-roster">
    <summary><b>Vardiya</b><span>{slot.am} → {slot.pm}{slot.extra && <small> · {slot.extra} ~21.00</small>}</span><Ikon ad="asagi" boy={15}/></summary>
    <div>
      <div className="nip-week"><strong>Gün</strong><strong>Sabah</strong><strong>Akşam</strong></div>
      {serviceWeek.map(s=><div className="nip-week" key={s.day} aria-current={slot===s ? "date":undefined}>
        <span>{s.day}</span><span>{s.am}</span><span>{s.pm}</span>
        {(s.extra || s.off) && <small>{[s.extra && (s.extra+" · 21.00 civarı"),s.off && ("İzinli · "+s.off.join(", "))].filter(Boolean).join("  /  ")}</small>}
      </div>)}
      <Link to="/myshift">Vardiyam <Ikon ad="sag" boy={16}/></Link>
    </div>
  </details>;
}

function CashRow({to,icon,title,info}) {
  return <Link to={to} className="nip-cash-link"><span><Ikon ad={icon} boy={18}/></span><div><b>{title}</b><small>{info}</small></div><Ikon ad="sag" boy={16}/></Link>;
}

export default function ServiceToday() {
  const {staffUser,isAdmin} = useAuth();
  const stores=staffUser?.store_ids || [];
  const store=stores.includes(PARIS_STORE_ID) ? PARIS_STORE_ID : stores[0];
  const [data,retry]=useCounter(store);
  const {row,amounts:a,status}=data || {};
  const day=row?.isletme_gunu;
  const [week,setWeek]=useState(null);
  const [weekRetry,setWeekRetry]=useState(0);
  useEffect(()=>{
    if (!store) return;
    let valid=true;
    supabase.from("nip_service_week").select("weekday,am,pm,extra,days_off").eq("store_id",store).order("weekday")
      .then(({data,error})=>{if(valid)setWeek({store,days:mapWeek(data),failed:!!error});});
    return ()=>{valid=false};
  },[store,weekRetry]);
  const serviceWeek=week?.store===store ? week.days : [];
  const slot=day && shiftFor(day,serviceWeek);
  const date=day && new Date(day+"T12:00Z").toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul",day:"numeric",month:"long",weekday:"long"});
  return <div className="nip-day">
    <header><h1>Bugün</h1><span>{date}</span></header>
    <div className="nip-day-grid">
      <div>
        {!store ? <p role="alert">Bu hesaba kasa atanmadı.</p> : data?.failed ?
          <div className="nip-retry" role="alert">Kasa verisi alınamadı.<button onClick={retry}>Tekrar dene</button></div> :
          a ? <section className="nip-day-summary">
            <div><span>Günün cirosu</span>{isAdmin ? <Link to="/reports">Gün özeti <Ikon ad="sag" boy={14}/></Link> : <small>Tahsil edilen</small>}</div>
            <strong>{fmtTL(a.total)}</strong>
            <div className="nip-day-money"><span>Kart <b>{fmtTL(a.card)}</b></span><span>Nakit <b>{fmtTL(a.cash)}</b></span></div>
            {(a.online!==0 || a.bank!==0) && <div className="nip-day-money"><span>Online <b>{fmtTL(a.online)}</b></span><span>Havale <b>{fmtTL(a.bank)}</b></span></div>}
          </section> : <div role="status" className="nip-day-summary">Kasa yükleniyor…</div>}
        <ServiceTasks />
        {row && <details className="nip-ops">
          <summary className="nip-service"><Ikon ad="zil" boy={16}/>Servis ve kasa
            <span>{data.ready===null ? "Kontrol et" : (data.ready + Number(row.acik_eski_adet) + Number(row.eksik_adet) + Number(!status.sayildi)) + " uyarı"}</span>
            <Ikon ad="asagi" boy={14}/>
          </summary>
          <Link to="/tables">Servise hazır <b>{data.ready ?? "Kontrol et"}</b></Link>
          {row.acik_eski_adet>0 && <Link to="/tables">Önceki günden kalan <b>{row.acik_eski_adet}</b></Link>}
          {row.eksik_adet>0 && <Link to="/payment">Eksik tahsilat <b>{row.eksik_adet}</b></Link>}
          <Link to="/cash-count?mode=closing">Kasa kapanışı <b>{status.sayildi?"Kaydedildi":"Bekliyor"}</b></Link>
        </details>}
      </div>
      <div>
        <div className="nip-cash-title"><h2>Kasa</h2>{status && <span>{status.sayildi?"Kapandı":"Açık"}</span>}</div>
        <div className="nip-day-links">
          <CashRow to={"/cash-count?mode=handoff"+(slot ? "&receiver="+encodeURIComponent(slot.pm):"")} icon="nakit" title="Kasa devri" info={slot ? slot.am+" → "+slot.pm : "Vardiya sayımı"}/>
          <CashRow to="/cash-count?mode=closing" icon="saat" title="Kasa kapanışı" info={status?.sayildi ? "Gün sonu kaydı var" : "Gün sonu sayımı"}/>
        </div>
        <Roster slot={slot} serviceWeek={serviceWeek}/>
        {week?.failed && <button className="nip-retry" onClick={()=>setWeekRetry(k=>k+1)}>Vardiya planını yeniden yükle</button>}
        <div className="nip-day-cost"><Link to="/expenses?new=1"><Ikon ad="ekle" boy={17}/>Gider ekle</Link><Link to="/expenses">{isAdmin ? "Ekip giderleri":"Giderlerim"} <Ikon ad="sag" boy={14}/></Link></div>
      </div>
    </div>
  </div>;
}
