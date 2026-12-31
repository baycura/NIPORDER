import { useEffect, useState } from "react";
import { uyar } from "../../lib/uyar.js";
import { supabase, hataMetni } from "../../lib/supabase.js";
import { PARIS_STORE_ID } from "../../lib/stores.js";
import { ozellik } from "../../lib/profil.js";
import Ikon from "../../components/Ikon.jsx";
import ShopifyAyar from "../../components/ShopifyAyar.jsx";
import SayiGirisi from "../../components/SayiGirisi.jsx";
import Bildirim from "../../components/Bildirim.jsx";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

// ISO gun numaralari: Pzt=1 ... Paz=7 (fn_is_party_now ile ayni)
const DAYS = [[1,"Pzt"],[2,"Sal"],[3,"Çar"],[4,"Per"],[5,"Cum"],[6,"Cmt"],[7,"Paz"]];

export default function SettingsPage() {
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // "Kaydedildi" onayi eskiden yalniz en alttaki dugmede 2 sn duruyordu ve
  // sayfa yeniden kuruldugu icin gorunmuyordu. Artik ekranda kisa bir yazi.
  const [bildirim, setBildirim] = useState(null);

  // sessiz: kayit sonrasi tazelemede sayfa "Yükleniyor" yazisina dusmesin
  // (kaydirma basa sariyordu). Ilk acilis yine yukleme yazisini gosterir.
  const load = async (sessiz) => {
    if (!sessiz) setLoading(true);
    // NOT: app_settings PK'si (key, store_id) — iki magaza var, sadece NIP'i oku
    const { data, error } = await supabase.from("app_settings").select("*").eq("store_id", PARIS_STORE_ID);
    // Sessiz tazeleme basarisizsa (sinyal koptu) ekrandaki ayarlar kalsin:
    // bos nesneyle degistirmek butun alanlari sifirlardi.
    if (sessiz && error) return;
    const obj = {};
    (data || []).forEach(s => { obj[s.key] = s.value; });
    setSettings(obj);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const setKey = async (key, value) => {
    setSettings({...settings, [key]: value});
  };

  const [trBusy, setTrBusy] = useState(false);  const [eurBusy, setEurBusy] = useState(false);
  // Kuru elle tetikle: fonksiyon TCMB'den ceker, guvenlik bandini uygular
  const syncEurRate = async () => {
    if (eurBusy) return;
    setEurBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("eur-rate-sync", { body: {} });
      if (error) throw new Error(hataMetni(error));
      if (data?.error) throw new Error(data.error);
      uyar("Kur çekildi: 1 € = ₺" + data.fetched + " (" + (data.source || "") + ")", "basari");
      load(true);
    } catch (e) { uyar("Kur güncellenemedi: " + (e?.message || e)); }
    setEurBusy(false);
  };

  const translateAnnouncement = async () => {
    const src = (settings.announcement_tr || "").trim();
    if (!src) { uyar("Önce Türkçe duyuruyu yaz"); return; }
    if (trBusy) return;
    setTrBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("ai-translate", { body: { text: src } });
      if (error) throw new Error(hataMetni(error));
      if (data?.error) throw new Error(data.error);
      setSettings(s => ({ ...s, announcement_en: data.en || s.announcement_en, announcement_ru: data.ru || s.announcement_ru }));
    } catch (e) { uyar("Çeviri hatası: " + (e?.message || e)); }
    setTrBusy(false);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    // PK (key, store_id) — store_id gonderilmezse ve onConflict "key" olursa
    // Postgres 42P10 verir ve kayit SESSIZCE duserdi. Hatalari da gosteriyoruz.
    // Parti anahtarinin damgalari (party_manual_until / _off_until) ayar degil,
    // ANLIK durumdur ve yalniz nip_parti_ac yazar. Bu sayfa acikken biri
    // anahtari cevirdiyse, buradaki eski deger kaydedilince parti kendiliginden
    // yeniden acilir/kapanirdi — o yuzden kayda hic girmezler.
    // PARTI SAATI BOS KAYDEDILMEZ. Saat kutusu silinince deger "" oluyor, ekran
    // ise 22:00 gostermeye devam ediyordu; "" kaydedilince sunucu saati
    // okuyamiyor, eski surumde bu SATISI durduruyordu (stok tetikleyicisi hata
    // veriyordu). Gecersiz ya da eksik saat, ekranda gorunen varsayilanla yazilir.
    const saatMi = (v) => /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(v ?? ""));
    const kayit = { ...settings };
    if (["party_mode_enabled", "party_mode_from", "party_mode_until"].some(k => k in kayit)) {
      if (!saatMi(kayit.party_mode_from)) kayit.party_mode_from = "22:00";
      if (!saatMi(kayit.party_mode_until)) kayit.party_mode_until = "04:00";
    }
    const rows = Object.entries(kayit)
      .filter(([key]) => key !== "party_manual_until" && key !== "party_manual_off_until")
      .map(([key, value]) => ({ key, value, store_id: PARIS_STORE_ID }));
    const { error } = await supabase.from("app_settings").upsert(rows, { onConflict: "key,store_id" });
    if (error) { setBusy(false); uyar("Ayarlar kaydedilemedi: " + (error.message || "bilinmeyen hata")); return; }
    // Dugme tazeleme bitene kadar mesgul kalir: arada "Ayarları Kaydet" yazip
    // kayit olmamis gibi gorunuyordu.
    await load(true);
    setBusy(false);
    setBildirim({ n: Date.now() });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (loading) return (<div style={{color:"#888",fontFamily:cv,padding:20}}>Yükleniyor…</div>);

  const partyEnabled = settings.party_mode_enabled === true || settings.party_mode_enabled === "true";
  const partyFrom = settings.party_mode_from || "22:00";
  const partyUntil = settings.party_mode_until || "04:00";
  const partyDays = Array.isArray(settings.party_days) ? settings.party_days : [];
  const toggleDay = (n) => setKey("party_days",
    partyDays.includes(n) ? partyDays.filter(d => d !== n) : [...partyDays, n].sort((a,b)=>a-b));

  return (
    <div style={{fontFamily:cv,color:"#F0EDE8"}}>
      <div style={{fontSize:24,fontWeight:800,marginBottom:4}}>Ayarlar</div>
      <div style={{fontSize:11,color:"#888",letterSpacing:"1px",marginBottom:18}}>Sistem ayarları</div>

      {/* Parti modu — profil modulu (parti) */}
      {ozellik("parti") && (
      <Section icon="kampanya" title="Parti Gecesi" desc="Seçtiğin gün ve saatlerde parti menüsü açılır. Ayrıca reçetede &quot;sadece parti gecesi&quot; işaretli malzemeler (PET bardak gibi) yalnız bu pencerede stoktan düşer.">
        <Toggle checked={partyEnabled} onChange={v=>setKey("party_mode_enabled", v)} label="Parti menüsü aktif"/>
        <Field label="PARTİ GÜNLERİ">
          <div style={{display:"flex",gap:6}}>
            {DAYS.map(([n, label]) => {
              const on = partyDays.includes(n);
              return (
                <button key={n} onClick={()=>toggleDay(n)} style={{flex:1,padding:"10px 0",background:on?"#FFFFFF":"#0C0C0C",color:on?"#000":"#777",border:"1px solid "+(on?"#FFFFFF":"#2A2A2A"),borderRadius:8,fontSize:12,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>
                  {label}
                </button>
              );
            })}
          </div>
        </Field>
        <div style={{display:"flex",gap:8}}>
          <Field label="BAŞLANGIÇ" style={{flex:1}}><input type="time" value={partyFrom} onChange={e=>{ if (e.target.value) setKey("party_mode_from", e.target.value); }} style={inputS}/></Field>
          <Field label="BİTİŞ" style={{flex:1}}><input type="time" value={partyUntil} onChange={e=>{ if (e.target.value) setKey("party_mode_until", e.target.value); }} style={inputS}/></Field>
        </div>
        <div style={{fontSize:11,color:"#888",marginTop:6,lineHeight:1.6}}>
          Şu anki ayar: <b style={{color:"#FFFFFF"}}>{partyDays.length ? partyDays.map(n=>DAYS.find(d=>d[0]===n)?.[1]).join(", ") : "gün seçilmedi"}</b> günleri {partyFrom}–{partyUntil}.
          <br/>Gece yarısını aşan saatlerde parti, <b>başladığı güne</b> sayılır: Cuma 23:00 ve Cumartesi 02:00 aynı partidir.
        </div>
      </Section>
      )}

      {/* Bar standart olcusu */}
      <Section icon="bira" title="Standart Ölçü" desc="Barda tek ölçünün kaç cl olduğu. Reçete sayfasındaki hazır düğmeler (Tek / Duble / Yarım) buna göre üretilir.">
        <Field label={"TEK ÖLÇÜ (cl) — şu an: " + (Number(settings.house_pour_cl) || 4) + " cl"}>
          <SayiGirisi kip="ondalik" min={1} max={10} value={settings.house_pour_cl ?? 4} onChange={v=>setKey("house_pour_cl", Number(v))} style={inputS}/>
        </Field>
        <div style={{fontSize:11,color:"#888",marginTop:6}}>NOT: Bu yalnız kısayol düğmelerini etkiler; reçetede istediğin miktarı her zaman elle yazabilirsin.</div>
      </Section>

      {/* Euro kuru — profil modulu (eur) */}
      {ozellik("eur") && (
      <Section icon="puan" title="Euro Kuru" desc="Fiyatını euro olarak girdiğin ürünlerin TL karşılığı bu kurla hesaplanır. Kur değişince o ürünlerin TL fiyatı kendiliğinden güncellenir. Sipariş, ödeme ve raporlar her zaman TL kalır.">
        <Toggle checked={settings.eur_rate_auto !== false && settings.eur_rate_auto !== "false"}
          onChange={v=>setKey("eur_rate_auto", v)} label="Kuru otomatik güncelle (her iş günü 17:00 — TCMB döviz satış)"/>
        <div style={{display:"flex",gap:8}}>
          <Field label="1 EURO KAÇ TL?" style={{flex:1}}>
            <SayiGirisi kip="para" value={settings.eur_rate || ""} onChange={v=>setKey("eur_rate", v)} placeholder="Örn: 55.24" style={inputS}/>
          </Field>
          <Field label="EK PAY (%)" style={{width:110}}>
            <SayiGirisi kip="ondalik" value={settings.eur_rate_markup_pct ?? "0"} onChange={v=>setKey("eur_rate_markup_pct", v)} placeholder="0" style={inputS}/>
          </Field>
          <Field label="GÜVENLİK BANDI (%)" style={{width:130}}>
            <SayiGirisi kip="ondalik" value={settings.eur_rate_max_jump_pct ?? "10"} onChange={v=>setKey("eur_rate_max_jump_pct", v)} placeholder="10" style={inputS}/>
          </Field>
        </div>
        <button onClick={syncEurRate} disabled={eurBusy}
          style={{width:"100%",padding:"11px",background:eurBusy?"#555":"#2A2A2A",color:"#F0EDE8",border:"1px solid #2A2A2A",borderRadius:8,fontSize:12,fontWeight:800,cursor:eurBusy?"wait":"pointer",margin:"4px 0 8px"}}>
          {eurBusy ? "Kur çekiliyor…" : "Kuru şimdi güncelle"}
        </button>
        {settings.eur_rate_note ? (
          <div style={{padding:"10px 12px",background:"#161616",border:"1px solid #2A2A2A",borderRadius:8,fontSize:12,color:"#F0EDE8",lineHeight:1.5,marginBottom:6}}>
            <Ikon ad="uyari" boy={12} style={{marginRight:5}}/>{settings.eur_rate_note}
          </div>
        ) : null}
        <div style={{fontSize:11,color:"#888",lineHeight:1.6}}>
          {settings.eur_rate_updated_at
            ? "Son güncelleme: " + new Date(settings.eur_rate_updated_at).toLocaleString("tr-TR") + (settings.eur_rate_source ? " · " + settings.eur_rate_source : "")
            : "Henüz otomatik güncelleme yapılmadı."}
          <br/>EK PAY: kura eklenecek yüzde (örn. 2 yazarsan kur %2 yüksek uygulanır).
          <br/>GÜVENLİK BANDI: kur bu yüzdeden fazla sıçrarsa otomatik YAZILMAZ, burada uyarı çıkar — elle onaylarsın.
        </div>

        {/* Turist ipucu: TL fiyatin yaninda yaklasik euro. Fiyati euro girilen
            urunler bundan etkilenmez, onlarin gercek euro fiyati zaten yaziyor. */}
        <div style={{borderTop:"1px solid #2A2A2A",marginTop:12,paddingTop:12}}>
          <Toggle checked={settings.eur_price_hint !== false && settings.eur_price_hint !== "false"}
            onChange={v=>setKey("eur_price_hint", v)}
            label="QR menüde TL fiyatın yanında yaklaşık € göster (yalnız EN/RU dilinde)"/>
          <Field label="YUVARLAMA ADIMI">
            <div style={{display:"flex",gap:6}}>
              {[["0.5","0,50 € adımlarla (önerilen)"],["1","1 € adımlarla"]].map(([k,l]) => {
                const secili = String(settings.eur_price_hint_step ?? "0.5") === k;
                return (
                  <button key={k} type="button" onClick={()=>setKey("eur_price_hint_step", k)}
                    style={{flex:1,padding:"9px 10px",borderRadius:8,cursor:"pointer",fontFamily:"inherit",fontSize:12,fontWeight:700,
                            background:secili?"#FFFFFF":"transparent",color:secili?"#000":"#888",
                            border:"1px solid "+(secili?"#FFFFFF":"#2A2A2A")}}>{l}</button>
                );
              })}
            </div>
          </Field>
          <div style={{fontSize:11,color:"#888",lineHeight:1.6}}>
            Rakam HER ZAMAN aşağı yuvarlanır — müşteri kasada gördüğünden fazlasını ödemesin.
            1 € adımında ucuz ürünler çok sapar (165 ₺ ürün 2,94 € eder, "2 €" görünür); 0,50 adımında sapma en fazla yarım euro kalır.
            Menude "1 € ≈ {Math.round(Number(String(settings.eur_rate || "").replace(",", ".")) || 0) || "—"} ₺" notu da çıkar, rakamın nereden geldiği belli olur.
          </div>
        </div>
      </Section>
      )}

      {/* Duyuru seridi */}
      <Section icon="duyuru" title="Duyuru Şeridi (QR Menü)" desc="QR menünün en üstünde ince siyah bir şerit olarak görünür. Kampanya ve duyuru için; Instagram'a ya da tahtaya yazmaya gerek kalmaz.">
        <Toggle checked={settings.announcement_enabled === true || settings.announcement_enabled === "true"} onChange={v=>setKey("announcement_enabled", v)} label="Duyuru şeridi aktif"/>
        <Field label="DUYURU (TÜRKÇE)">
          <input value={settings.announcement_tr || ""} onChange={e=>setKey("announcement_tr", e.target.value)} placeholder="Örn: Pazar günleri fıçı bira 150 TL!" style={inputS}/>
        </Field>
        {ozellik("yapayZeka") && (
        <button onClick={translateAnnouncement} disabled={trBusy} style={{width:"100%",padding:"10px",background:trBusy?"#555":"#2A2A2A",color:"#F0EDE8",border:"1px solid #2A2A2A",borderRadius:8,fontSize:12,fontWeight:800,cursor:trBusy?"wait":"pointer",margin:"4px 0 8px"}}>
          {trBusy ? "AI çeviriyor..." : <><Ikon ad="parlak" boy={14} style={{marginRight:6}}/>EN + RU otomatik çevir (AI)</>}
        </button>
        )}
        <div style={{display:"flex",gap:8}}>
          <Field label="ENGLISH (BOŞSA TR GÖSTERİLİR)" style={{flex:1}}>
            <input value={settings.announcement_en || ""} onChange={e=>setKey("announcement_en", e.target.value)} placeholder="e.g. Sunday draft beer 150 TL!" style={inputS}/>
          </Field>
          <Field label="РУССКИЙ (BOŞSA TR)" style={{flex:1}}>
            <input value={settings.announcement_ru || ""} onChange={e=>setKey("announcement_ru", e.target.value)} placeholder="напр.: Разливное пиво 150 TL по воскресеньям!" style={inputS}/>
          </Field>
        </div>
      </Section>

      {/* Online odeme (PayTR) — profil modulu (paytr) */}
      {ozellik("paytr") && (
      <Section icon="kart" title="Online Ödeme (PayTR)" desc="Müşteri sipariş verdikten sonra telefonundan kartla ödeyebilir. Kapatırsan buton müşteri ekranından kaybolur; kasa akışı değişmez.">
        <Toggle checked={settings.online_payment_enabled === true || settings.online_payment_enabled === "true"} onChange={v=>setKey("online_payment_enabled", v)} label="Online ödeme aktif"/>
        <div style={{fontSize:11,color:"#888",marginTop:6}}>NOT: Ödeme PayTR güvenli sayfasında gerçekleşir; onay PayTR'den gelince sipariş otomatik "ödendi" olur ve kasadan düşer.</div>
      </Section>
      )}

      {/* "Uye indirimi (%)" ayari KALDIRILDI (13.10): hicbir ekran bu orani
          uygulamiyordu, musteriye bos vaat gibi duruyordu. Uyeye ozel fiyat
          Uyeler'de urun bazli girilir (member_discounts); puan kurali 20 TL =
          1 puan (fn_award_member_points). app_settings anahtarlari yerinde. */}

      {/* Shopify baglantisi: yalniz sahip gorur, kendi kaydet dugmesi var — profil modulu (shopify) */}
      {ozellik("shopify") && <ShopifyAyar />}

      {/* Save button */}
      <button onClick={save} disabled={busy} style={{width:"100%",padding:"14px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:12,fontSize:15,fontWeight:800,cursor:"pointer",marginTop:16,opacity:busy?0.6:1}}>{busy?"Kaydediliyor…":(saved?"✓ Kaydedildi":"Ayarları Kaydet")}</button>
      {bildirim && <Bildirim metin="Ayarlar kaydedildi" key={bildirim.n}/>}
    </div>
  );
}

const inputS = {width:"100%",padding:"10px 12px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:8,color:"#F0EDE8",fontSize:14,outline:"none",fontFamily:"inherit"};

function Field({label, children, style={}}) {
  return (<div style={{marginBottom:12,...style}}>
    <div style={{fontSize:12,color:"#888",letterSpacing:"0.2px",fontWeight:600,marginBottom:5}}>{label}</div>
    {children}
  </div>);
}

function Toggle({checked, onChange, label}) {
  return (<label style={{display:"flex",alignItems:"center",gap:10,marginBottom:14,cursor:"pointer",userSelect:"none"}}>
    <div style={{position:"relative",width:42,height:24,borderRadius:12,background:checked?"#FFFFFF":"#333",transition:"0.2s"}}>
      <div style={{position:"absolute",top:3,left:checked?21:3,width:18,height:18,borderRadius:"50%",background:"#fff",transition:"0.2s"}}/>
    </div>
    <input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)} style={{display:"none"}}/>
    <span style={{fontSize:14,color:"#F0EDE8"}}>{label}</span>
  </label>);
}

function Section({icon, title, desc, children}) {
  return (<div style={{background:"#1A1A1A",border:"1px solid #2A2A2A",borderRadius:12,padding:16,marginBottom:14}}>
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
      <Ikon ad={icon} boy={18}/>
      <div style={{fontSize:16,fontWeight:800,color:"#F0EDE8"}}>{title}</div>
    </div>
    <div style={{fontSize:11,color:"#888",marginBottom:14,lineHeight:1.5}}>{desc}</div>
    {children}
  </div>);
}
