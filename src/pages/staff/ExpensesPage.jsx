import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { onayla } from "../../lib/onayla.js";
import { baslikStil } from "../../theme/panel.js";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { PARIS_STORE_ID } from "../../lib/stores.js";
import { fmtTL } from "../../lib/cashCount.js";
import { GIDER_KATEGORILERI } from "../../lib/gider.js";
import { personelHata } from "../../lib/errorText.js";
import Ikon from "../../components/Ikon.jsx";
import SayiGirisi from "../../components/SayiGirisi.jsx";
import Bildirim from "../../components/Bildirim.jsx";
import FormPencere, { altlikStil } from "../../components/FormPencere.jsx";

const sources = [
  ["kasa", "Kasa nakdi", "Çekmecedeki nakitten düşer."],
  ["kart", "İşletme hesabı", "İnternet, kart veya havale. Kasa nakdi değişmez."],
  ["cepten", "Kendi cebimden", "Sana ödenecek tutar olarak kaydedilir."],
];
const CATS = GIDER_KATEGORILERI;
const catOf = k => CATS.find(c=>c.key===k) || CATS[CATS.length-1];
const sourceName = key => sources.find(s=>s[0]===key)?.[1] || "Diğer";
const storeName = s => s.slug==="paris" ? "Paris" : /d[oö]ner/i.test(s.name || "") ? "Mutfak" : s.name;
const emptyForm = { category:"diger", amount:"", description:"", payment_method:"" };
const dayLabel = d => new Date(d + "T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"long"});
const one = value => Array.isArray(value) ? value[0] : value;
const receipt = row => one(row.expense_reimbursements);
const amountOf = items => items.reduce((s,r)=>s+Math.round(Number(r.amount)*100),0)/100;
const inRange = (day,range) => day>=range.from && day<=range.to;

function periodRange(day,period){
  const d = new Date(day+"T12:00:00Z");
  if(period==="week") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay()+6)%7));
  if(period==="month") d.setUTCDate(1);
  return {from:d.toISOString().slice(0,10),to:day};
}

// Gider alışveriş gününde bir kez yazılır. Çalışana geri ödeme hangi gün
// yapıldıysa yalnızca o günün kasa veya banka hareketine girer.
function costSummary(entries, payouts){
  const outflow = source => amountOf([
    ...entries.filter(r=>r.payment_method===source),
    ...payouts.filter(r=>r.payment_method===source).map(r=>one(r.expenses))
  ]);
  return {
    cash:outflow("kasa"),bank:outflow("kart"),
    due:amountOf(entries.filter(r=>r.payment_method==="cepten" && !receipt(r))),
    total:amountOf(entries)
  };
}

const C = {card:"#1b1e1d",line:"#343837",ink:"#f3f4f2",muted:"#b5bcb9",lime:"#d2fa65",warn:"#f1b17e"};
const flex = {display:"flex",gap:9,alignItems:"center",justifyContent:"space-between"};
const card = {background:C.card,border:"1px solid "+C.line,borderRadius:14,padding:"12px 14px"};
const input = {width:"100%",minWidth:0,boxSizing:"border-box",minHeight:46,padding:"10px 11px",border:"1px solid "+C.line,borderRadius:10,background:"#101212",color:C.ink,fontFamily:"inherit",fontSize:16};
const chip = on => ({minHeight:44,borderRadius:10,padding:"8px 13px",border:"1px solid "+(on?C.lime:C.line),background:on?C.lime:"transparent",color:on?"#152010":C.ink,fontFamily:"inherit",fontWeight:650,fontSize:14,whiteSpace:"nowrap",cursor:"pointer"});
const primary = {...chip(true),width:"100%",minHeight:50,fontSize:16};
const strip = {...flex,justifyContent:"flex-start",overflowX:"auto",padding:"3px 0",gap:6};
const muted = {fontSize:13,lineHeight:1.4,color:C.muted};
const alertStyle = {...muted,color:C.warn,marginTop:8};

export default function ExpensesPage(){
  const { staffUser, isAdmin, isViewer } = useAuth();
  const [params, setParams] = useSearchParams();
  const demo = params.get("demo")==="1";
  const storesForUser = staffUser?.store_ids || [];
  const [stores,setStores] = useState([]);
  const [storeId,setStoreId] = useState(storesForUser.includes(PARIS_STORE_ID)?PARIS_STORE_ID:storesForUser[0]);
  const [period,setPeriod] = useState("today");
  const [mine,setMine] = useState(false);
  const [cat,setCat] = useState("all");
  const [result,setResult] = useState(null);
  const [reload,setReload] = useState(0);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [sheet,setSheet] = useState(false);
  const [payout,setPayout] = useState(null);
  const [form,setForm] = useState(emptyForm);
  const [saving,setSaving] = useState(false);
  const [formError,setFormError] = useState("");
  const [notice,setNotice] = useState(null);
  const requestId = useRef(null);
  const busy = useRef(false);
  const staffId = staffUser?.id;
  const staffName = staffUser?.name || "Ben";
  const own = !isAdmin || mine;
  const pending = period==="pending";
  const refresh = ()=>setReload(n=>n+1);
  const change = patch => { setForm(f=>({...f,...patch})); setFormError(""); };
  const showNotice = text => setNotice({id:Date.now(),text});
  const openEntry = ()=>{ if(!isViewer){setFormError("");setSheet(true);} };
  const [sample,setSample] = useState(()=>demo ? [
    {id:"e1",category:"gida",description:"Süt",amount:120,payment_method:"kasa"},
    {id:"e2",category:"temizlik",description:"Bulaşık deterjanı",amount:60,payment_method:"cepten"},
    {id:"e3",category:"diger",description:"Kargo",amount:90,payment_method:"kart"}
  ].map(r=>({...r,staff_id:staffId,staff:{name:staffName},expense_date:new Date().toISOString().slice(0,10)})):[]);

  useEffect(()=>{
    if(params.get("new")!=="1")return;
    openEntry();
    const next = new URLSearchParams(params);
    next.delete("new");
    setParams(next,{replace:true});
  },[params]);
  useEffect(()=>{
    const onVisible=()=>{if(document.visibilityState==="visible")refresh();};
    document.addEventListener("visibilitychange",onVisible);
    return ()=>document.removeEventListener("visibilitychange",onVisible);
  },[]);
  useEffect(()=>{
    if(!storesForUser.length || demo)return;
    let cancelled=false;
    supabase.from("stores").select("id,name,slug").in("id",storesForUser).then(({data})=>{
      if(!cancelled && data)setStores(data);
    });
    return ()=>{cancelled=true;};
  },[staffId,demo,reload]);

  useEffect(()=>{
    let cancelled=false;
    const load = async ()=>{
      setLoading(true);setError("");setResult(null);
      try{
        if(!staffId || (!storeId && !demo))throw Error("Hesabına bağlı mağaza bulunamadı.");
        const today = demo ? {data:new Date().toISOString().slice(0,10)} : await supabase.rpc("nip_kasa_gunu",{p_store_id:storeId});
        if(today.error || !today.data)throw Error("Kasa günü alınamadı.");
        if(cancelled)return;
        const range=periodRange(today.data,period);
        let entries, payouts;
        if(demo){
          entries=sample.filter(r=>pending ? r.payment_method==="cepten" && !receipt(r) : inRange(r.expense_date,range));
          payouts=sample.filter(r=>receipt(r) && inRange(receipt(r).drawer_day,range)).map(r=>({...receipt(r),expenses:r}));
        }else{
          let costs=supabase.from("expenses")
            .select("id,category,description,amount,payment_method,expense_date,staff_id,staff(name),expense_reimbursements(payment_method,drawer_day)")
            .eq("store_id",storeId);
          if(!isAdmin)costs=costs.eq("staff_id",staffId);
          costs=pending ? costs.eq("payment_method","cepten").is("expense_reimbursements",null)
            : costs.gte("expense_date",range.from).lte("expense_date",range.to);
          const transfers=pending ? {data:[]} : supabase.from("expense_reimbursements")
            .select("payment_method,drawer_day,expenses!inner(store_id,staff_id,category,amount,description,expense_date,staff(name))")
            .eq("expenses.store_id",storeId).gte("drawer_day",range.from).lte("drawer_day",range.to);
          const [e,p]=await Promise.all([costs.order("created_at",{ascending:false}),transfers]);
          if(e.error || p.error)throw Error("Gider kayıtlarına ulaşılamadı.");
          entries=e.data||[];payouts=p.data||[];
        }
        if(!cancelled)setResult({entries,payouts,range});
      }catch(err){
        if(!cancelled)setError(err.message||"Giderler yüklenemedi.");
      }finally{if(!cancelled)setLoading(false);}
    };
    load();
    return ()=>{cancelled=true;};
  },[staffId,isAdmin,storeId,period,reload,demo,sample]);

  const {entries,payouts,summary,byDay}=useMemo(()=>{
    const visible=r=>r && (!own || r.staff_id===staffId) && (cat==="all" || r.category===cat);
    const entries=(result?.entries||[]).filter(visible);
    const payouts=(result?.payouts||[]).filter(r=>visible(one(r.expenses)));
    const group={};
    for(const row of entries)(group[row.expense_date] ||= []).push(row);
    return {entries,payouts,summary:costSummary(entries,payouts),byDay:Object.entries(group).sort((a,b)=>b[0].localeCompare(a[0]))};
  },[result,cat,own,staffId]);

  const ready=!!result && (demo || !!storeId && (storesForUser.length===1 || stores.length===storesForUser.length));
  const locked = ()=>busy.current || isViewer || !ready;
  const startSave = ()=>{busy.current=true;setSaving(true);setFormError("");};
  const finishSave = ()=>{busy.current=false;setSaving(false);};
  async function save(){
    if(locked())return;
    const amount=Number(form.amount);
    if(!sources.some(s=>s[0]===form.payment_method)){setFormError("Ödeme kaynağını seç.");return;}
    if(!Number.isFinite(amount) || amount<=0 || Math.abs(Math.round(amount*100)-amount*100)>0.00001){
      setFormError("Tutarı en fazla iki ondalık basamakla gir.");return;
    }
    if(form.description.trim().length<2){setFormError("Ne aldığını yaz.");return;}
    startSave();
    try{
      requestId.current ||= crypto.randomUUID();
      const row={...form,id:requestId.current,description:form.description.trim(),amount,staff_id:staffId,store_id:storeId,expense_date:result.range.to};
      if(demo)setSample(prev=>[{...row,staff:{name:staffName}},...prev]);
      else{
        const {error}=await supabase.from("expenses").insert(row);
        if(error){
          if(error.code==="23505"){setFormError("Bu işlem kayıtlı olabilir. Listeden kontrol et.");refresh();return;}
          throw error;
        }
      }
      setSheet(false);setForm(emptyForm);requestId.current=null;
      setPeriod("today");setCat("all");refresh();
      showNotice(fmtTL(amount)+" · "+(row.payment_method==="cepten"?"Sana ödenecek":sourceName(row.payment_method)));
    }catch(err){setFormError(personelHata(err));}
    finally{finishSave();}
  }
  async function repay(method){
    if(locked() || !isAdmin || !payout || receipt(payout) || !["kasa","kart"].includes(method))return;
    startSave();
    try{
      const row={expense_id:payout.id,payment_method:method};
      if(demo)setSample(prev=>prev.map(r=>r.id===row.expense_id?{...r,expense_reimbursements:{...row,drawer_day:result.range.to}}:r));
      else{
        const {error}=await supabase.from("expense_reimbursements").insert(row);
        if(error && error.code!=="23505")throw error;
        if(error){showNotice("Bu gider için ödeme zaten kaydedilmiş.");setPayout(null);refresh();return;}
      }
      showNotice("Ödeme kaydı eklendi · "+sourceName(method));
      setPayout(null);refresh();
    }catch(err){setFormError(personelHata(err));}
    finally{finishSave();}
  }
  async function remove(row){
    if(!isAdmin || receipt(row) || locked())return;
    if(!(await onayla(row.description+" · "+fmtTL(row.amount)+" silinsin mi?",{evet:"Sil",tehlike:true})))return;
    if(demo){setSample(prev=>prev.filter(r=>r.id!==row.id));return;}
    const {error,data}=await supabase.from("expenses").delete().eq("id",row.id).select("id");
    if(error||!data?.length){showNotice(error?personelHata(error):"Gider silinemedi.");return;}
    refresh();
  }

  const closeSheet=()=>{if(!saving){setSheet(false);setPayout(null);setFormError("");requestId.current=null;setForm(emptyForm);}};
  const storePicker=stores.length>1 && <div style={strip}>
    {stores.map(s=><button key={s.id} disabled={saving} aria-pressed={s.id===storeId} style={chip(s.id===storeId)}
      onClick={()=>{ if(s.id!==storeId){setResult(null);setStoreId(s.id);} }}>{storeName(s)}</button>)}
  </div>;
  const source=sources.find(s=>s[0]===form.payment_method);
  const dateRange=result ? result.range.from===result.range.to ? dayLabel(result.range.to) : dayLabel(result.range.from)+" – "+dayLabel(result.range.to) : "";
  const money=(name,value,paid=false)=><div style={{...flex,paddingTop:9,fontSize:14}}>
    <span style={{color:C.muted}}>{name}</span><b>{paid && value>0 ? "−" : ""}{fmtTL(value)}</b>
  </div>;
  const failure=error || (!loading && !ready && !demo ? "Mağaza seçimi yüklenemedi." : "");
  const retry=failure && <div role="alert" style={{...flex,...alertStyle}}>
    {failure}<button style={chip(false)} onClick={refresh}>Yenile</button>
  </div>;
  const periods=isAdmin ? [["today","Bugün"],["week","Bu hafta"],["month","Bu ay"],["pending","Ödenecekler"]] : [["today","Bugün"],["pending","Alacaklarım"]];
  return (
    <div style={{maxWidth:680,margin:"0 auto",color:C.ink,paddingBottom:125}}>
      <div style={flex}>
        <h1 style={{...baslikStil,fontSize:24}}>{isAdmin?"Ekip giderleri":"Giderlerim"}</h1>
        {isAdmin && <button onClick={()=>setMine(!mine)} aria-pressed={mine} style={chip(mine)}>{mine?"Tüm ekip":"Sadece benim"}</button>}
      </div>
      {demo && <p style={alertStyle}>Deneme görünümü · Kayıtlar saklanmaz.</p>}
      {storePicker}
      <div style={strip}>
        {periods.map(([key,label])=><button key={key} aria-pressed={period===key} style={chip(period===key)} onClick={()=>setPeriod(key)}>{label}</button>)}
      </div>
      {retry}
      {loading ? <div style={{...muted,padding:"24px 0"}}>Giderler yükleniyor…</div> : result && <>
        <div style={{...card,margin:"10px 0"}}>
          <div style={{...flex,fontSize:13,color:C.muted}}>
            <span>{pending?"Ödeme bekleyen tüm giderler":dateRange}</span>
            <span>{entries.length} kayıt</span>
          </div>
          {!pending && <>
            {money("Kasa nakdi",summary.cash,true)}
            {money("İşletme hesabı",summary.bank,true)}
          </>}
          {money(own?"Sana ödenecek":"Ekibe ödenecek",summary.due)}
          {!pending && <div style={{borderTop:"1px solid "+C.line,marginTop:9}}>{money("Toplam gider",summary.total)}</div>}
          {!pending && payouts.length>0 && <div style={{...muted,marginTop:10}}>
            {payouts.length} geri ödeme para çıkışına dahil. Gider toplamına ikinci kez eklenmedi.
          </div>}
        </div>
        <details>
          <summary style={{...muted,padding:"11px 0",cursor:"pointer"}}>Kategori · {cat==="all"?"Tümü":catOf(cat).label}</summary>
          <div style={{...strip,flexWrap:"wrap"}}>
            {[{key:"all",label:"Hepsi"},...CATS].map(c=><button key={c.key} onClick={()=>setCat(c.key)} aria-pressed={cat===c.key} style={chip(cat===c.key)}>{c.label}</button>)}
          </div>
        </details>
        {!byDay.length && <div style={{...muted,textAlign:"center",padding:"32px 0"}}>{pending?"Bekleyen ödeme yok.":"Bu dönemde gider yok."}</div>}
        {byDay.map(([day,rows])=><section key={day}>
          <div style={{...flex,...muted,padding:"10px 0"}}>{dayLabel(day)}<b>{fmtTL(amountOf(rows))}</b></div>
          {rows.map(r=>{
            const paid=receipt(r),personal=r.payment_method==="cepten",due=personal&&!paid;
            return <div key={r.id} style={{...card,marginBottom:7}}>
              <div style={flex}>
                <b style={{fontSize:15,overflowWrap:"anywhere",minWidth:0}}>{r.description || catOf(r.category).label}</b>
                <b style={{fontSize:15,whiteSpace:"nowrap"}}>{fmtTL(r.amount)}</b>
                {isAdmin && !paid && <button aria-label={"Gideri sil · "+r.description} onClick={()=>remove(r)}
                  style={{...chip(false),width:44,padding:0,flexShrink:0,margin:"-6px -8px -6px 0",border:0}}><Ikon ad="kapat" boy={15}/></button>}
              </div>
              <div style={{...muted,marginTop:4}}>{r.staff?.name || "—"} · {catOf(r.category).label}</div>
              <div style={{...flex,marginTop:5}}>
                <span style={{...muted,color:due?C.warn:C.muted}}>
                  {personal ? paid ? "Cepten · "+dayLabel(paid.drawer_day)+" · "+sourceName(paid.payment_method)+" ile ödendi" : "Cepten · Ödeme bekliyor" : sourceName(r.payment_method)}
                </span>
                {due && isAdmin && <button onClick={()=>{setPayout(r);setFormError("");}} style={{...chip(false),color:C.lime,padding:"6px 9px"}}>Ödeme kaydı</button>}
              </div>
            </div>;
          })}
        </section>)}
      </>}
      {!isViewer && <button style={{...primary,position:"fixed",bottom:"calc(81px + env(safe-area-inset-bottom))",left:"50%",transform:"translateX(-50%)",width:"min(320px, 87vw)",zIndex:30}}
        onClick={openEntry}>+ Gider ekle</button>}
      {!isViewer && sheet && <FormPencere title="Gider ekle" onClose={closeSheet}>
        <div style={{...flex,...muted,marginBottom:8}}><b style={{color:C.ink}}>{staffName}</b>{result && dayLabel(result.range.to)}</div>
        {storePicker}
        {retry}
        <div style={{fontWeight:650,fontSize:15,margin:"12px 0 7px"}}>Ödeme kaynağı</div>
        {sources.map(([key,label])=><button key={key} disabled={saving} style={{...chip(false),...flex,width:"100%",borderColor:key===form.payment_method?C.lime:C.line,marginBottom:5,textAlign:"left",whiteSpace:"normal",justifyContent:"flex-start"}}
          aria-pressed={key===form.payment_method} onClick={()=>change({payment_method:key})}>
          <span style={{height:17,width:17,borderRadius:"50%",border:"1px solid "+C.muted,flexShrink:0,background:key===form.payment_method?C.lime:"transparent"}}></span>
          <span>{label}{key==="kart"&&<small style={{display:"block",...muted}}>İnternet, kart veya havale</small>}</span>
        </button>)}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,margin:"12px 0",fontSize:14}}>
          <label style={{minWidth:0}}>Tutar (₺)
            <SayiGirisi kip="para" min={0} disabled={saving} placeholder="0,00" value={form.amount} onChange={amount=>change({amount})} style={{...input,marginTop:5}}/>
          </label>
          <label style={{minWidth:0}}>Kategori
            <select style={{...input,marginTop:5}} value={form.category} disabled={saving} onChange={e=>change({category:e.target.value})}>
              {CATS.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>
        </div>
        <label style={{fontSize:14}}>Gider açıklaması
          <input style={{...input,marginTop:5}} disabled={saving} maxLength={240} value={form.description} onChange={e=>change({description:e.target.value})} placeholder="Örn. temizlik malzemesi"/>
        </label>
        <div role="status" style={{...muted,marginTop:10}}>{source?.[2] || "Ödemeyi hangi kaynaktan yaptığını seç."}</div>
        <div style={altlikStil}>
          {formError && <div role="alert" style={{...alertStyle,marginBottom:9}}>{formError}</div>}
          <button style={{...primary,opacity:saving || !ready ? 0.6 : 1}} onClick={save} disabled={saving || !ready}>{saving?"Kaydediliyor…":"Gideri kaydet"}</button>
        </div>
      </FormPencere>}
      {payout && isAdmin && <FormPencere title="Ödeme kaydı" onClose={closeSheet}>
        <div style={flex}><b>{payout.staff?.name}</b><b>{fmtTL(payout.amount)}</b></div>
        <p style={{overflowWrap:"anywhere"}}>{payout.description}</p>
        <p style={muted}>Ödemeyi yaptıysan kaynağını seç. Bu işlem para göndermez ve yeni gider oluşturmaz.</p>
        {sources.slice(0,2).map(([key,label])=><button key={key} style={{...chip(false),width:"100%",marginTop:6}} onClick={()=>repay(key)} disabled={saving || !ready}>{label}</button>)}
        {formError && <div role="alert" style={alertStyle}>{formError}</div>}
      </FormPencere>}
      {notice && <Bildirim key={notice.id} metin={notice.text} alt={150}/>}
    </div>
  );
}
