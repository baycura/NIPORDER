import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { tl } from "../lib/para.js";
import { ozellik } from "../lib/profil.js";
import { optionsText } from "../lib/productOptions.js";
import { KALEM_DURUM } from "../lib/durum.js";
import Ikon from "./Ikon.jsx";
import UrunSecici from "./UrunSecici.jsx";
import "./hizliSiparis.css";

const katla = s => String(s || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replaceAll("ı","i").trim();
const kalan = it => Math.max(0, Number(it.quantity) - Number(it.odenen_adet || 0));

function KisiSec({ order, customers, onSave, onClose, onOpen, storeIds, items }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [other, setOther] = useState(null);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState("");
  const key = katla(q);
  const stores = storeIds?.length ? storeIds : [order.origin_store_id].filter(Boolean);
  useEffect(() => {
    if (!stores.length) return;
    let alive = true;
    supabase.from("orders").select("customer_id").in("origin_store_id", stores)
      .not("customer_id","is",null).order("created_at",{ascending:false}).limit(40)
      .then(({data}) => { if (alive) setRecent([...new Set((data || []).map(x => x.customer_id))].slice(0,6)); });
    return () => { alive = false; };
  }, []);
  const matches = !key ? recent.map(id => customers.find(c => c.id === id)).filter(Boolean)
    : key.length < 2 ? [] : customers.filter(c => katla(c.name).includes(key) || String(c.phone || "").includes(key)).slice(0,30);

  async function pick(person, allowSeparate=false) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (person && person.id !== order.customer_id && !allowSeparate && stores.length) {
        const { data, error: err } = await supabase.from("orders").select("id,total,customer_name")
          .in("origin_store_id",stores).eq("customer_id",person.id).neq("id",order.id)
          .in("status",["open","sent","preparing","ready"]).order("created_at",{ascending:false}).limit(1);
        if (err) throw err;
        if (data?.length) { setOther({ person, order: data[0] }); return; }
      }
      await onSave(person?.id || null, person?.name || q.trim());
      onClose();
    } catch (e) { setError("Hesap güncellenemedi. Bağlantıyı kontrol edip tekrar dene."); }
    finally { setBusy(false); }
  }
  return <section className="hs-dialog" aria-label="İsim veya üye">
    <div className="hs-row"><strong>{other ? "Açık hesap bulundu" : "İsim / Üye"}</strong>
      <button disabled={busy} onClick={onClose}>Vazgeç</button></div>
    {other ? <>
      <p>{other.person.name} adına açık bir adisyon var. {items.length > 0 && "Bu adisyondaki ürünler ayrı kalacak."}</p>
      <button className="hs-primary" disabled={busy} onClick={() => onOpen(other.order.id)}>Mevcut hesaba git</button>
      <button disabled={busy} onClick={() => pick(other.person,true)}>Bu adisyonu ayrı bağla</button>
      <button disabled={busy} onClick={()=>setOther(null)}>Geri</button>
    </> : <>
      <input value={q} placeholder="İsim veya telefonun son 4 hanesi" maxLength={64} aria-label="İsim veya telefon" onChange={e => setQ(e.target.value)}/>
      {q.trim() && <button disabled={busy} onClick={()=>pick(null)}>Sadece isimle kaydet · {q.trim()}</button>}
      <small>{!key ? "Son üyeler" : key.length < 2 ? "Üye aramak için iki harf yaz." : matches.length ? "Üyeler" : "Üye bulunamadı."}</small>
      {matches.map(c=><button key={c.id} disabled={busy} onClick={()=>pick(c)}>
        {c.name} {c.phone && <small> · ••• {String(c.phone).slice(-4)}</small>}</button>)}
      <small>Üye fiyatları bundan sonra eklenen ürünlere uygulanır. Sadece isimle kaydetmek üye bağını kaldırır.</small>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

function HizliMenu({ menu, katalog, adet, items, fiyat, busy }) {
  const [arama, setArama] = useState(!!menu.prodSearch);
  const list = useRef(null);
  const { catChips, partiSuzulu, filteredProducts, aramaEnter, onOkut } = katalog;
  const { prodSearch, onSearch, selectedCat, onCat, onAdd, parlayanId, sikUrunler, kapali } = menu;
  const sekme = catChips.some(c=>c.id===selectedCat) || selectedCat==="all" ? selectedCat : "sik";
  const q = prodSearch.trim();
  useEffect(()=>{ if (list.current) list.current.scrollTop=0; },[sekme,q,menu.tumMenu]);
  const ids = new Set(partiSuzulu.map(p=>p.id));
  const sik = [...new Map([...sikUrunler,...partiSuzulu].filter(p=>ids.has(p.id)).map(p=>[p.id,p])).values()].slice(0,8);
  const counts = new Map();
  for (const it of items) counts.set(it.product_id,(counts.get(it.product_id)||0)+kalan(it));
  const groups = new Map();
  for (const p of partiSuzulu) {
    if (!groups.has(p.category_id)) groups.set(p.category_id,[]);
    groups.get(p.category_id).push(p);
  }
  const bolum = (name, products, id) => !products.length ? null :
    <section key={id} className="hs-group">
      <div className="hs-group-head"><b>{name} · {products.length}</b>{sekme==="all" && !q && <small>{partiSuzulu.length} ürün</small>}</div>
      <div className="hs-grid">{products.map(p=>{
        const count=counts.get(p.id);
        const secim=p.has_options && p.options_config?.groups?.length>0;
        const f=fiyat(p);
        return <button key={p.id} disabled={kapali || busy} onClick={()=>onAdd(p)}
          className={"hs-product"+(count?" hs-added":"")+(parlayanId===p.id?" hs-flash":"")}
          aria-label={adet+" × "+p.name+" ekle"}>
          <span>{p.name}{p.brand && <small> · {p.brand}</small>}</span>
          {p.track_stock && <small>Stok · {p.retail_stock}</small>}
          {q && <small>{menu.categories.find(c=>c.id===p.category_id)?.name}</small>}
          <span className="hs-amount">
            <small>{f != null ? <>{f < Number(p.price) && <s>{tl(p.price)} </s>}{tl(f)}{menu.hhPrices[p.id]!=null && " · HH"}</> : "Serbest tutar"}</small>
            {count ? <b>×{count}</b> : secim ? <small>Seçenek</small> : null}
          </span>
        </button>;
      })}</div>
    </section>;
  const tabs = [{id:"sik",name:"Sık"},{id:"all",name:"Tümü"},...catChips];
  return <>
    {arama ? <div className="hs-row">
      <input autoFocus value={prodSearch} onChange={e=>onSearch(e.target.value)} onKeyDown={aramaEnter} placeholder="Ürün, marka, barkod" aria-label="Ürün ara"/>
      <button disabled={kapali} onClick={onOkut} aria-label="Barkod okut"><Ikon ad="kamera" boy={20}/></button>
      <button onClick={()=>{onSearch("");setArama(false);}} aria-label="Aramayı kapat">✕</button>
    </div> : <div className="hs-row">
      <nav className="hs-cats no-scrollbar" aria-label="Ürün kategorileri">{tabs.map(c=>
        <button key={c.id} aria-pressed={sekme===c.id} onClick={()=>onCat(c.id)}>{c.name}</button>)}</nav>
      <button onClick={()=>setArama(true)} aria-label="Ürün ara"><Ikon ad="ara" boy={20}/></button>
    </div>}
    <div ref={list} className="hs-scroll">
      {menu.hhNot && <small className="hs-note">{menu.hhNot}</small>}
      {q ? (bolum("Sonuç",filteredProducts,"q") || <p>Ürün bulunamadı.</p>)
        : sekme==="sik" ? (bolum("Sık",sik,"sik") || <p>Bu menüde ürün yok.</p>)
        : sekme==="all" ? <>
          {catChips.map(c=>bolum(c.name,groups.get(c.id)||[],c.id))}
          {bolum("Diğer",partiSuzulu.filter(p=>!catChips.some(c=>c.id===p.category_id)),"diger")}
        </> : bolum(catChips.find(c=>c.id===sekme)?.name,filteredProducts,sekme)}
    </div>
  </>;
}

export default function HizliSiparis({ menu, order, items, where, uyeAdi, customers, storeIds,
  onName, onOpen, onClose, onLeave, onClassic, onNote, onPayment, onFast, onTreat,
  undo, onUndo, busy, saving, fiyatBekle, fiyatHatasi, fiyatYenile, ikram, tutar, armed, adet, setAdet, fiyat }) {
  const [panel,setPanel]=useState("");
  const [custom,setCustom]=useState("");
  const last=undo || items[items.length-1];
  const locked=busy || saving || menu.kapali;
  const member=uyeAdi || order.customer_name;
  const title=where || member || "Misafir";
  const count=items.reduce((s,it)=>s+kalan(it),0);
  const customerInfo=[where && member, order.customer_id && !where && uyeAdi && uyeAdi!==title && uyeAdi, menu.takeawayMode && "Paket"].filter(Boolean).join(" · ");
  const setQty=n=>{setAdet(n);setPanel("");};
  const close=()=>setPanel("");
  const extra=()=>{onClose();onNote();};
  return <div className="hs" role="dialog" aria-modal="true" aria-label="Sipariş al">
    <div className="hs-window">
      <header className="hs-row hs-head">
        <button onClick={onLeave} disabled={busy || saving} aria-label="Hesaplara dön"><Ikon ad="oksol" boy={19}/></button>
        <button className="hs-name" disabled={locked} onClick={()=>setPanel("name")}>
          <strong>{title}</strong>{customerInfo && <small>{customerInfo}</small>}
        </button>
        <button className={uyeAdi?"hs-member":""} disabled={locked} onClick={()=>setPanel("name")}>{uyeAdi?"Üye":"İsim / Üye"}</button>
        <button aria-label="Diğer işlemler" disabled={busy || saving} onClick={()=>setPanel("more")}>•••</button>
      </header>
      {menu.partiAktif && <div className="hs-row hs-party">
        <small>{menu.tumMenu ? "Tüm menü" : "Parti · "+menu.partiAdet+" ürün"}</small>
        <button onClick={()=>menu.onTumMenu(!menu.tumMenu)}>{menu.tumMenu?"Partiye dön":"Tüm menü"}</button>
      </div>}
      <div className="hs-body">
        <div className="hs-products">
          {fiyatBekle && <div className="hs-row"><small>{fiyatHatasi?"Üye fiyatları alınamadı":"Üye fiyatları yükleniyor…"}</small>{fiyatHatasi && <button onClick={fiyatYenile}>Tekrar dene</button>}</div>}
          <UrunSecici {...menu} kapali={locked || fiyatBekle} hizliMenu={katalog=><HizliMenu {...{menu,katalog,items,adet,fiyat}} busy={busy || saving || fiyatBekle}/>}/>
          {!menu.kapali && <div className="hs-qty">
            <div className="hs-row"><small>Adet</small><small aria-live="polite">{saving?"Kaydediliyor…":adet>1?"Sıradaki ürün ×"+adet:""}</small></div>
            <div>{[1,2,3,4,5,6].map(n=><button key={n} aria-pressed={n===Math.min(adet,6)}
              onClick={()=>{if(n===6){setCustom("");setPanel("qty");}else setQty(n);}}>{n<6?n:adet>=6?adet:"6+"}</button>)}</div>
          </div>}
        </div>
        <aside className="hs-side">
          <div className="hs-ticket hs-scroll">
            <div className="hs-group-head"><b>Adisyon</b><small>{count} ürün</small></div>
            {!items.length && <small>Henüz ürün eklenmedi.</small>}
            {items.map(it=><button key={it.id} onClick={onClose} disabled={saving || busy}>
              <span>{it.quantity} × {it.product_name}
                {it.selected_options && <small>{optionsText(it.selected_options)}</small>}
                <small>{KALEM_DURUM[it.kitchen_status]}{it.is_takeaway?" · Paket":""}{it.is_treat?" · İkram":""}{Number(it.odenen_adet)>0?" · "+it.odenen_adet+" ödendi":""}</small>
              </span><b>{tl(kalan(it)*it.final_price)}</b>
            </button>)}
          </div>
          <div className="hs-summary" aria-live="polite">
            {undo && <button aria-label="Son eklemeyi geri al" disabled={locked} onClick={onUndo} className="hs-undo">↶</button>}
            <button className="hs-info" onClick={onClose} disabled={busy || saving} aria-label="Adisyonu düzenle">
              <span>{last?last.quantity+" × "+last.product_name:"Adisyon"}<small>{count} ürün · {items.some(i=>i.odenen_adet>0)?"Kalan":"Toplam"} ›</small></span>
              <b>{tl(tutar)}</b>
            </button>
            {tutar>0 && !menu.kapali && <button className="hs-debt" disabled={locked} onClick={()=>onPayment("debt")}><span>Hesaba yaz</span></button>}
          </div>
          {menu.kapali ? <button onClick={onClose}>Hesap kapandı · Detay</button> : ikram ?
            <button disabled={locked} onClick={onTreat}>İkram olarak kapat</button> :
            <div className="hs-pay">
              <button disabled={locked || !(tutar>0)} onClick={()=>onPayment(ozellik("bolunmusOdeme")?"split":"")}>{ozellik("bolunmusOdeme")?"Hesabı böl":"Diğer"}</button>
              {["card","cash"].map(m=><button key={m} disabled={locked || !(tutar>0)}
                className={m==="card"?"hs-primary":"hs-cash"} onClick={()=>onFast(m)}>
                {armed===m?"Onayla":m==="card"?"Kart":"Nakit"}</button>)}
            </div>}
          {armed && <small className="hs-warn">{armed==="card"?"Kart":"Nakit"} · {tl(tutar)} için yeniden dokun</small>}
        </aside>
      </div>
      {panel && <div className="hs-mask" onClick={e=>{if(e.target===e.currentTarget && panel!=="name")close();}}>
        {panel==="name" && <KisiSec {...{order,customers,storeIds,items,onOpen}} onClose={close} onSave={onName}/>}
        {panel==="qty" && <form className="hs-dialog" onSubmit={e=>{e.preventDefault();const n=Number(custom);if(Number.isInteger(n)&&n>0&&n<=99)setQty(n);}}>
          <div className="hs-row"><strong>Adet seç</strong><button type="button" onClick={close}>Vazgeç</button></div>
          <div className="hs-choices">{[6,7,8,9,10,12].map(n=><button type="button" key={n} onClick={()=>setQty(n)}>{n}</button>)}</div>
          <input type="number" min="1" max="99" inputMode="numeric" value={custom} onChange={e=>setCustom(e.target.value)} placeholder="Diğer adet · 1–99" aria-label="Diğer adet"/>
          <button disabled={!custom} className="hs-primary">Seç</button>
        </form>}
        {panel==="more" && <div className="hs-dialog">
          <div className="hs-row"><strong>Diğer işlemler</strong><button onClick={close}>Kapat</button></div>
          <button onClick={onClose}>Adisyonu düzenle</button>
          <button disabled={locked} onClick={()=>{menu.onTakeaway(!menu.takeawayMode);close();}}>Paket {menu.takeawayMode?"· Açık ✓":"· Kapalı"}</button>
          <button onClick={extra}>Sipariş notu ve üye</button>
          <button disabled={locked || !(tutar>0)} onClick={()=>onPayment("")}>Diğer ödeme · Puan ve indirim</button>
          <button onClick={onClassic}>Klasik ürün listesi</button>
        </div>}
      </div>}
    </div>
  </div>;
}
