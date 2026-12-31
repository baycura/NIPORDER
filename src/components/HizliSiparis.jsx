import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { tl } from "../lib/para.js";
import { partiSikIlk, normalSik, satirBoyu, PARTI_SIK_LISTE } from "../lib/partiSik.js";
import { useGenisEkran } from "../lib/ekran.js";
import { ozellik } from "../lib/profil.js";
import { optionsText } from "../lib/productOptions.js";
import { KALEM_DURUM } from "../lib/durum.js";
import { adetDegisebilir } from "../lib/hizliKayit.js";
import Ikon from "./Ikon.jsx";
import UrunSecici from "./UrunSecici.jsx";
import "./hizliSiparis.css";

const katla = s => String(s || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replaceAll("ı","i").trim();
const kalan = it => Math.max(0, Number(it.quantity) - Number(it.odenen_adet || 0));

function KisiSec({ closeRef, order, customers, onSave, onClose, onOpen, storeIds, items }) {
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
      <button ref={closeRef} disabled={busy} onClick={onClose}>Vazgeç</button></div>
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

function HizliMenu({ menu, katalog, adet, items, fiyat, busy, arama, setArama, yogun }) {
  const list = useRef(null);
  const { catChips, partiSuzulu, filteredProducts, aramaEnter, onOkut } = katalog;
  const { prodSearch, onSearch, selectedCat, onCat, onAdd, parlayanId, sikUrunler, kapali } = menu;
  const sekme = catChips.some(c=>c.id===selectedCat) || selectedCat==="all" ? selectedCat : "sik";
  const q = prodSearch.trim();
  useEffect(()=>{ if (list.current) list.current.scrollTop=0; },[sekme,q,menu.tumMenu]);
  // PARTI ACIKKEN "Sık" yirmi urun: sahibin sabitledigi urunler basta, kalan
  // yerler en cok satan parti urunleriyle dolar (alkol once / kahve sonda,
  // kendi icinde sikliga gore). PARTI KAPALIYKEN (ya da "Tüm menü"de) yatay
  // tablette yirmi, telefonda sekiz urun: once mekanin BU SAAT DILIMINDE
  // (gunduz / aksam) cok satanlari, sonra garsonun kendi en cok ekledikleri,
  // mekanin genel cok satanlari, o da yetmezse menunun basi — raf urunleri
  // (sabun, kolye) dolgu OLMAZ. Kurallar: lib/partiSik.js.
  const partiListe = menu.partiAktif && !menu.tumMenu;
  const kendiSira = menu.sikSira?.length ? menu.sikSira : (sikUrunler||[]).map(p=>p.id);
  const sik = partiListe ? partiSikIlk(partiSuzulu,menu.categories,menu.partiSira || menu.sikSira,PARTI_SIK_LISTE)
    : normalSik(partiSuzulu,menu.categories,kendiSira,menu.genelSira,yogun?PARTI_SIK_LISTE:8,menu.dilimSira);
  // YATAY TABLET (yogun) — sahip, 31.12.2026: "soldan sağa 4 sütun, yukarıdan
  // aşağı 5 sıra"; ayni gun: "normali de yap" (parti kapaliyken de ayni duzen).
  // Sutun sayisi CSS'te (.hs-yogun); kart boyu
  // ise EKRANDAN olculur: liste alanina tam bes sira sigacak boy. Boylece "Sık"
  // (20 urun) kaydirmadan ekranda durur, diger sekmelerde de kutular ayni
  // boydadir. Boy SABIT oldugu yerler: parti sekmeleri ve her durumda "Sık"
  // (uzun isim iki satirda kesilir). Aramada ve parti disindaki diger sekmelerde
  // boy alt sinirdir: stok / kategori satiri olan kart buyuyebilir.
  const [kartBoy,setKartBoy] = useState(null);
  const bos = q ? !filteredProducts.length : !partiSuzulu.length;
  useLayoutEffect(()=>{
    const el = list.current;
    if (!yogun || !el) { setKartBoy(null); return; }
    const olc = () => {
      const grid = el.querySelector(".hs-grid");
      if (!grid) { setKartBoy(null); return; }
      const cs = getComputedStyle(grid);
      const ust = grid.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      const alan = el.clientHeight - ust - (parseFloat(cs.paddingTop)||0) - (parseFloat(cs.paddingBottom)||0);
      setKartBoy(satirBoyu(alan, 5, parseFloat(cs.rowGap)||0));
    };
    olc();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(olc) : null;
    if (ro) ro.observe(el);
    window.addEventListener("resize",olc);
    return ()=>{ if (ro) ro.disconnect(); window.removeEventListener("resize",olc); };
  },[yogun,sekme,!!q,menu.tumMenu,menu.hhNot,bos]);
  const sabitBoy = yogun && kartBoy && !q && (partiListe || sekme==="sik");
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
      <div className={"hs-grid"+(sabitBoy?" hs-sabit":"")}>{products.map(p=>{
        const count=counts.get(p.id);
        const secim=p.has_options && p.options_config?.groups?.length>0;
        const f=fiyat(p);
        return <button key={p.id} disabled={kapali || busy} onClick={()=>onAdd(p)}
          className={"hs-product"+(count?" hs-added":"")+(parlayanId===p.id?" hs-flash":"")+(p.track_stock?" hs-ekli":"")}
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
    <div ref={list} className={"hs-scroll"+(yogun && kartBoy?" hs-olcu"+(kartBoy<78?" hs-dar":kartBoy<88?" hs-orta":""):"")}
      style={yogun && kartBoy ? {"--hs-kart":kartBoy+"px"} : undefined}>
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

function Satir({it,compact=false,kapali,saving,busy,onAdjust}) {
  const duzelt=adetDegisebilir(it);
  const secim=it.selected_options && optionsText(it.selected_options);
  const detay=[secim, it.is_takeaway && "Paket", it.is_treat && "İkram",
    !duzelt && KALEM_DURUM[it.kitchen_status], Number(it.odenen_adet)>0 && it.odenen_adet+" ödendi"].filter(Boolean).join(" · ");
  return <div className={"hs-line"+(compact?" hs-recent":"")}>
    <span className="hs-label"><b>{it.product_name}</b>{detay && <small>{detay}</small>}</span>
    {!compact && <b className="hs-value">{tl(kalan(it)*it.final_price)}</b>}
    {!kapali && duzelt ? <div className="hs-step" role="group" aria-label={it.product_name+" adedi"}>
      <button disabled={busy} onClick={()=>onAdjust(it,-1)} aria-label={it.product_name+" bir azalt"}>−</button>
      <strong aria-live="polite">{it.quantity}</strong>
      <button disabled={busy} onClick={()=>onAdjust(it,1)} aria-label={it.product_name+" bir artır"}>+</button>
    </div> : <div className="hs-step"><strong>×{it.quantity}</strong>
      {!kapali && kalan(it)>0 && <button className="hs-reason" disabled={busy || saving} onClick={()=>onAdjust(it,-1)}>Düzelt</button>}
    </div>}
  </div>;
}

export default function HizliSiparis({ menu, order, items, where, uyeAdi, customers, storeIds,
  onName, onOpen, onClose, onLeave, onClassic, onNote, onPayment, onFast, onTreat,
  onAdjust, undoCount, leaving, onStay, warning, onReview, overlay, onDismissOverlay,
  undo, onUndo, busy, saving, fiyatBekle, fiyatHatasi, fiyatYenile, ikram, tutar, armed, adet, setAdet, fiyat,
  tekDokunus=false, odeniyor=null }) {
  const [arama,setArama]=useState(!!menu.prodSearch);
  // Yatay tablet: 4 sutun x 5 sira, adisyon biraz dar (hs-yogun). Parti acik
  // da olsa kapali da olsa ayni duzen; dikey tablet ve telefon eski duzende.
  const yogun=useGenisEkran();
  const nameClose=useRef(null);
  const [panel,setPanel]=useState("");
  const [custom,setCustom]=useState("");
  const last=undo || items[items.length-1];
  const lineProps={kapali:menu.kapali,saving,busy:busy || leaving || !!warning,onAdjust};
  const cannotAdd=busy || leaving || !!warning || fiyatBekle;
  const bill=items.map(it=><Satir key={it.id} it={it} {...lineProps}/>);
  const back=()=>{
    if (overlay) { onDismissOverlay(); return; }
    if (leaving) { onStay(); return; }
    if (panel) {
      if (panel==="name") nameClose.current?.click();
      else setPanel("");
      return;
    }
    if (arama || menu.prodSearch) { menu.onSearch("");setArama(false); return; }
    if (warning) { setPanel("bill"); return; }
    if (!busy && !warning) onLeave();
  };
  useEffect(()=>{
    const handle=e=>{
      if (e.type==="keydown" && (e.key!=="Escape" || e.defaultPrevented)) return;
      if (e.detail==="forward" && !(overlay || panel || busy || saving || warning)) return;
      e.preventDefault();
      if (e.detail!=="forward") back();
    };
    window.addEventListener("nip:edge", handle);
    window.addEventListener("keydown", handle);
    return ()=>{
      window.removeEventListener("nip:edge", handle);
      window.removeEventListener("keydown", handle);
    };
  });
  useEffect(()=>{if (warning) setPanel("bill");},[warning]);
  const locked=busy || saving || !!warning || menu.kapali;
  // Partide Kart/Nakit tek dokunus; urun hala yaziliyorken de basilir (sayfa
  // kayit bitince tahsil eder), hizli kasiyerin dokunusu bosa gitmesin.
  const odemeKapali=tekDokunus ? busy || !!warning || menu.kapali : locked;
  const member=uyeAdi || order.customer_name;
  const title=where || member || "Misafir";
  const count=items.reduce((s,it)=>s+kalan(it),0);
  const customerInfo=[where && member, order.customer_id && !where && uyeAdi && uyeAdi!==title && uyeAdi, menu.takeawayMode && "Paket"].filter(Boolean).join(" · ");
  const setQty=n=>{setAdet(n);setPanel("");};
  const close=()=>setPanel("");
  const extra=()=>{onClose();onNote();};
  return <div className={"hs"+(yogun?" hs-yogun":"")} role="dialog" aria-modal="true" aria-label="Sipariş al">
    <div className="hs-window">
      <header className="hs-row hs-head">
        <button className="hs-back" onClick={back} disabled={busy} aria-label="Geri"><Ikon ad="oksol" boy={17}/>Geri</button>
        <button className="hs-name" disabled={locked} onClick={()=>setPanel("name")}>
          <strong>{title}</strong>{customerInfo && <small>{customerInfo}</small>}
        </button>
        <button className={uyeAdi?"hs-member":""} disabled={locked} onClick={()=>setPanel("name")}>{uyeAdi?"Üye":"İsim / Üye"}</button>
        <button aria-label="Diğer işlemler" disabled={busy || saving || !!warning} onClick={()=>setPanel("more")}>•••</button>
      </header>
      {menu.partiAktif && <div className="hs-row hs-party">
        <small>{menu.tumMenu ? "Tüm menü" : "Parti · "+menu.partiAdet+" ürün"}</small>
        <button onClick={()=>menu.onTumMenu(!menu.tumMenu)}>{menu.tumMenu?"Partiye dön":"Tüm menü"}</button>
      </div>}
      <div className="hs-body">
        <div className="hs-products">
          {warning && <button className="hs-error" onClick={()=>setPanel("bill")}>Kaydı kontrol et · Adisyonu aç</button>}
          {fiyatBekle && <div className="hs-row"><small>{fiyatHatasi?"Üye fiyatları alınamadı":"Üye fiyatları yükleniyor…"}</small>{fiyatHatasi && <button onClick={fiyatYenile}>Tekrar dene</button>}</div>}
          <UrunSecici {...menu} kapali={menu.kapali || cannotAdd} hizliMenu={katalog=><HizliMenu {...{menu,katalog,items,adet,fiyat,arama,setArama,yogun}} busy={cannotAdd}/>}/>
          {!menu.kapali && <div className="hs-qty">
            <div className="hs-row"><small>Sıradaki ürün ×{adet}</small><small role="status">{saving?"Kaydediliyor…":""}</small></div>
            <div>{[1,2,3,4,5,6].map(n=><button key={n} aria-pressed={n===Math.min(adet,6)}
              onClick={()=>{if(n===6){setCustom("");setPanel("qty");}else setQty(n);}}>{n<6?n:adet>=6?adet:"6+"}</button>)}</div>
          </div>}
        </div>
        <aside className="hs-side">
          <div className="hs-ticket hs-scroll">
            <div className="hs-group-head"><b>Adisyon</b><small>{count} ürün</small></div>
            {!items.length && <small>Henüz ürün eklenmedi.</small>}
            {bill}
          </div>
          {last && <Satir compact it={last} {...lineProps}/>}
          <div className="hs-summary">
            <button className="hs-info" onClick={()=>setPanel("bill")} disabled={busy} aria-label="Adisyonu düzenle">
              <span>Adisyon ›<small>{count} ürün{items.some(i=>i.odenen_adet>0)?" · Kalan":""}</small></span>
              <b aria-live="polite">{tl(tutar)}</b>
            </button>
            {tutar>0 && !menu.kapali && <button className="hs-debt" disabled={locked} onClick={()=>onPayment("debt")}><span>Hesaba yaz</span></button>}
          </div>
          {menu.kapali ? <button disabled={busy} onClick={onClose}>{busy?"Sıradaki hesap açılıyor…":"Hesap kapandı · Detay"}</button> : ikram ?
            <button disabled={locked} onClick={onTreat}>İkram olarak kapat</button> :
            <div className="hs-pay">
              <button disabled={locked || !(tutar>0)} onClick={()=>onPayment(ozellik("bolunmusOdeme")?"split":"")}>{ozellik("bolunmusOdeme")?"Hesabı böl":"Diğer"}</button>
              {["card","cash"].map(m=><button key={m} disabled={odemeKapali || !(tutar>0)}
                className={m==="card"?"hs-primary":"hs-cash"} onClick={()=>onFast(m)}>
                {odeniyor===m?"Alınıyor…":armed===m?"Onayla":m==="card"?"Kart":"Nakit"}</button>)}
            </div>}
          {armed && <small className="hs-warn">{armed==="card"?"Kart":"Nakit"} · {tl(tutar)} için yeniden dokun</small>}
        </aside>
      </div>
      {leaving && <div className="hs-mask"><section className="hs-dialog" role="status">
        <strong>Kaydedip dönülüyor…</strong>
        <button onClick={onStay}>Siparişte kal</button>
      </section></div>}
      {panel && <div className="hs-mask" onClick={e=>{if(e.target===e.currentTarget && panel!=="name")close();}}>
        {panel==="bill" && <section className="hs-dialog hs-bill" aria-label="Adisyon">
          <div className="hs-row"><strong>Adisyon · {count} ürün</strong>
            <button onClick={close}>Geri</button></div>
          {warning && <div className="hs-error" role="alert"><b>Kaydı kontrol et</b><br/>{warning}</div>}
          {!items.length && <p>Henüz ürün eklenmedi.</p>}
          {bill}
          <div className="hs-row"><span>{items.some(i=>i.odenen_adet>0)?"Kalan":"Toplam"}</span><strong>{tl(tutar)}</strong></div>
          {warning ? <button className="hs-primary" onClick={()=>{onReview();close();}}>Adisyonu kontrol ettim</button> : <>
            <button className="hs-primary" onClick={close}>Ürünlere dön</button>
            {undo && undoCount>0 && adetDegisebilir(undo) && <button disabled={locked} onClick={onUndo}>Son eklemeyi geri al · {undoCount} × {undo.product_name}</button>}
            <button disabled={busy || saving} onClick={onClose}>Gelişmiş işlemler</button>
          </>}
        </section>}
        {panel==="name" && <KisiSec closeRef={nameClose} {...{order,customers,storeIds,items,onOpen}} onClose={close} onSave={onName}/>}
        {panel==="qty" && <form className="hs-dialog" onSubmit={e=>{e.preventDefault();const n=Number(custom);if(Number.isInteger(n)&&n>0&&n<=99)setQty(n);}}>
          <div className="hs-row"><strong>Adet seç</strong><button type="button" onClick={close}>Vazgeç</button></div>
          <div className="hs-choices">{[6,7,8,9,10,12].map(n=><button type="button" key={n} onClick={()=>setQty(n)}>{n}</button>)}</div>
          <input type="number" min="1" max="99" inputMode="numeric" value={custom} onChange={e=>setCustom(e.target.value)} placeholder="Diğer adet · 1–99" aria-label="Diğer adet"/>
          <button disabled={!custom} className="hs-primary">Seç</button>
        </form>}
        {panel==="more" && <div className="hs-dialog">
          <div className="hs-row"><strong>Diğer işlemler</strong><button onClick={close}>Kapat</button></div>
          <button onClick={()=>setPanel("bill")}>Adisyonu düzenle</button>
          <button onClick={onClose}>Gelişmiş işlemler</button>
          <button disabled={locked} onClick={()=>{menu.onTakeaway(!menu.takeawayMode);close();}}>Paket {menu.takeawayMode?"· Açık ✓":"· Kapalı"}</button>
          <button onClick={extra}>Sipariş notu ve üye</button>
          <button disabled={locked || !(tutar>0)} onClick={()=>onPayment("")}>Diğer ödeme · Puan ve indirim</button>
          <button onClick={onClassic}>Klasik ürün listesi</button>
          {/* Kurulu uygulamada tarayicinin yenile tusu yok. Kayit surerken kapali:
              yoldaki urun kaybolmasin. */}
          <button disabled={busy || saving} onClick={()=>window.location.reload()}>Sayfayı yenile</button>
        </div>}
      </div>}
    </div>
  </div>;
}
