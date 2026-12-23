import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { optionsText } from "../../lib/productOptions.js";
import Ikon from "../../components/Ikon.jsx";
import Bildirim from "../../components/Bildirim.jsx";

import { activeKitchenTickets, itemService, useKitchenAlarm, advanceLines, recentDeliveries, stageAction } from "../../lib/kitchenService.js";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

// Loud, distinctive ding using Web Audio (3 notes, square wave, high volume)
async function playLoudDing(ctxRef) {
  let ctx = ctxRef?.current;
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch (e) { return; }
    if (ctxRef) ctxRef.current = ctx;
  }
  if (ctx.state === "suspended") {
    try { await ctx.resume(); } catch (e) {}
  }
  const beep = (freq, start, dur, vol=0.6) => {
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = "square"; o.frequency.value = freq;
    o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + start + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur);
  };
  // Loud 3-tone alarm: high-low-high
  beep(1320, 0, 0.18, 0.7);
  beep(880, 0.20, 0.18, 0.7);
  beep(1760, 0.42, 0.30, 0.7);
}

export default function KitchenPage() {
  const { staffUser } = useAuth();
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [wakeLockOn, setWakeLockOn] = useState(false);
  const audioCtxRef = useRef(null);
  const knownItemIdsRef = useRef(new Set());
  const wakeLockRef = useRef(null);
  // Cift dokunus korumasi: asama dugmesi ayni yerde sirayla degisiyor; ikinci
  // dokunus sonraki asamayi tetikliyordu ("Servis Edildi" bileti geri
  // alinamaz bicimde listeden kaldirir). Kilit BILET basina: bir bilet
  // islenirken baska bilete dokunmak engellenmez.
  const kilitRef = useRef(new Set());
  const [isleniyor, setIsleniyor] = useState({});
  const [hata, setHata] = useState(null);
  // Bekleme suresi render aninda hesaplaniyor; sakin donemde "12 dk" donup
  // kaliyordu. 30 sn'de bir yalniz yeniden cizer, ag istegi atmaz.
  const [, tik] = useState(0);
  useEffect(() => {
    const z = setInterval(() => tik(n => n + 1), 30000);
    return () => clearInterval(z);
  }, []);

  const [closedOpen, setClosedOpen] = useState(false);
  const [closedLines, setClosedLines] = useState(null);
  const [closedError, setClosedError] = useState(false);
  const closedSeq = useRef(0);
  const refreshClosed = async () => {
    if (!itemService || !closedOpen) return;
    const seq = ++closedSeq.current;
    try {
      const lines = await recentDeliveries(staffUser?.store_ids);
      if (seq === closedSeq.current) { setClosedLines(lines); setClosedError(false); }
    } catch {
      if (seq === closedSeq.current) setClosedError(true);
    }
  };
  useEffect(() => {
    if (!itemService || !closedOpen) return;
    refreshClosed();
    const timer = setInterval(refreshClosed, 10000);
    return () => { clearInterval(timer); closedSeq.current++; };
  }, [closedOpen, staffUser?.store_ids?.join(",")]);
  const loadSeq = useRef(0);
  const [syncError, setSyncError] = useState(false);
  useKitchenAlarm(tickets, loading, () => {
    if (soundOn) playLoudDing(audioCtxRef);
    setFlash(true);
    setTimeout(() => setFlash(false), 1500);
  });

  const load = async () => {
    if (itemService) {
      const seq = ++loadSeq.current;
      try {
        const next = await activeKitchenTickets(staffUser?.store_ids);
        if (seq === loadSeq.current) { setTickets(next); setLoading(false); setSyncError(false); }
      } catch {
        if (seq === loadSeq.current) setSyncError(true);
      }
      return;
    }
    const { data: orders } = await supabase
      .from("orders")
      .select("id, table_id, customer_name, created_at, status, note, origin_store_id, stores:origin_store_id(slug, name)")
      .in("status", ["open","sent","preparing","ready"])
      .order("created_at", {ascending:true});

    if (!orders || orders.length === 0) { setTickets([]); setLoading(false); return; }

    const { data: items } = await supabase
      .from("order_items").select("*").in("kitchen_destination_store_id", staffUser?.store_ids?.length ? staffUser.store_ids : ["00000000-0000-0000-0000-000000000000"])
      .in("order_id", orders.map(o => o.id))
      .in("kitchen_status", ["pending","preparing","ready"])
      .eq("sent_to_kitchen", true)   // shop urunleri (sapka, kolye...) mutfaga dusmez
      .order("created_at", {ascending:true});

    const { data: tabs } = await supabase.from("cafe_tables").select("id,name");
    const tabMap = {}; (tabs||[]).forEach(t => { tabMap[t.id] = t.name; });

    const itemsByOrder = {};
    (items||[]).forEach(it => {
      if (!itemsByOrder[it.order_id]) itemsByOrder[it.order_id] = [];
      itemsByOrder[it.order_id].push(it);
    });

    const visible = orders
      .filter(o => itemsByOrder[o.id] && itemsByOrder[o.id].length > 0)
      .map(o => ({
        order: o, items: itemsByOrder[o.id],
        where: o.table_id ? (tabMap[o.table_id] || "Masa") + (o.customer_name ? " · " + o.customer_name : "") : (o.customer_name || "Misafir"),
        storeSlug: o.stores?.slug,
      }));

    setTickets(visible);
    setLoading(false);
  };

  useEffect(() => {
    load();
    const ch = supabase
      .channel("kitchen-page")
      .on("postgres_changes", {event:"*", schema:"public", table:"order_items"}, (payload) => {
        if (!itemService && payload.eventType === "INSERT" && payload.new?.kitchen_status === "pending") {
          if (!knownItemIdsRef.current.has(payload.new.id)) {
            knownItemIdsRef.current.add(payload.new.id);
            if (soundOn) playLoudDing(audioCtxRef);
            setFlash(true); setTimeout(() => setFlash(false), 1500);
          }
        }
        load();
      })
      .on("postgres_changes", {event:"*", schema:"public", table:"orders"}, load)
      .subscribe();

    // Polling fallback (every 4s)
    const poller = setInterval(async () => {
      if (itemService) { load(); return; }
      const { data: newItems } = await supabase
        .from("order_items").select("id,kitchen_status,created_at")
        .eq("kitchen_status", "pending").order("created_at", {ascending:false}).limit(10);
      if (newItems && newItems.length) {
        let foundNew = false;
        newItems.forEach(it => {
          if (!knownItemIdsRef.current.has(it.id)) {
            knownItemIdsRef.current.add(it.id);
            foundNew = true;
          }
        });
        if (foundNew) {
          if (soundOn) playLoudDing(audioCtxRef);
          setFlash(true); setTimeout(() => setFlash(false), 1500);
          load();
        }
      }
    }, 4000);

    return () => { loadSeq.current++; supabase.removeChannel(ch); clearInterval(poller); };
  }, [soundOn, staffUser?.store_ids?.join(",")]);

  // Populate known ids from initial load
  useEffect(() => {
    tickets.forEach(t => t.items.forEach(it => knownItemIdsRef.current.add(it.id)));
  }, [tickets]);

  const unlockEverything = async () => {
    // 1. Audio
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtxRef.current.state === "suspended") {
        await audioCtxRef.current.resume();
      }
      // Play silent tick to fully wake the audio engine
      const o = audioCtxRef.current.createOscillator(); const g = audioCtxRef.current.createGain();
      g.gain.value = 0.001; o.connect(g); g.connect(audioCtxRef.current.destination);
      o.start(); o.stop(audioCtxRef.current.currentTime + 0.02);
    } catch (e) { console.error("audio unlock failed", e); }
    // 2. Wake Lock
    if ("wakeLock" in navigator && !wakeLockRef.current) {
      try {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
        setWakeLockOn(true);
        wakeLockRef.current.addEventListener("release", () => {
          setWakeLockOn(false); wakeLockRef.current = null;
        });
      } catch (e) {}
    }
    setUnlocked(true);
  };

  // Reacquire wake lock when tab becomes visible
  useEffect(() => {
    const handler = async () => {
      if (document.visibilityState === "visible" && wakeLockOn && !wakeLockRef.current && "wakeLock" in navigator) {
        try { wakeLockRef.current = await navigator.wakeLock.request("screen"); } catch (e) {}
      }
    };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  }, [wakeLockOn]);

  // Elleri dolu asci "Tamam"a basmak zorunda kalmasin: hata kisa yazi olarak
  // cikar, ayrintisi konsolda kalir.
  const guncellenemedi = (err) => {
    try { console.error("[nip] mutfak:", err); } catch (e) { /* yoksay */ }
    setHata({ m: "Güncellenemedi, tekrar dene", n: Date.now() });
  };

  // Ticket-level actions: act on ALL items in an order in one click
  const startPreparingAll = async (orderId) => {
    const { error } = await supabase.from("order_items")
      .update({ kitchen_status: "preparing" })
      .eq("order_id", orderId)
      .eq("kitchen_status", "pending");
    if (error) { guncellenemedi(error); return; }
    await load();
  };
  const markAllReady = async (orderId) => {
    const { error } = await supabase.from("order_items")
      .update({ kitchen_status: "ready" })
      .eq("order_id", orderId)
      .in("kitchen_status", ["pending","preparing"]);
    if (error) { guncellenemedi(error); return; }
    await load();
  };
  const markServedAndClose = async (orderId) => {
    const { error } = await supabase.from("order_items")
      .update({ kitchen_status: "served" })
      .eq("order_id", orderId);
    if (error) { guncellenemedi(error); return; }
    await load();
  };

  const ilerlet = async (items, teslim = false) => {
    try {
      if (!await advanceLines(items, staffUser?.store_ids, teslim)) {
        setHata({ m:"Sipariş değişti, listeyi kontrol et", n:Date.now() });
      }
    } finally {
      await Promise.all([load(), refreshClosed()]);
    }
  };

  // Dugme, islem + liste yenilenene kadar ve 700 ms daha kilitli kalir: ayni
  // noktada beliren SONRAKI asama dugmesi ikinci dokunusu yutmasin.
  const calistir = async (id, fn) => {
    if (kilitRef.current.has(id)) return;
    kilitRef.current.add(id);
    setIsleniyor(s => ({ ...s, [id]: true }));
    try { await fn(id); }
    catch (e) { guncellenemedi(e); }
    setTimeout(() => {
      kilitRef.current.delete(id);
      setIsleniyor(s => { const y = { ...s }; delete y[id]; return y; });
    }, 700);
  };

  if (loading && syncError) return <button onClick={load} style={{padding:16}}>Siparişler yüklenemedi · Tekrar dene</button>;
  if (loading) return (<div style={{color:"#888",fontFamily:cv,padding:20}}>Yükleniyor…</div>);

  const totalItems = tickets.reduce((s,t) => s + t.items.length, 0);

  return (
    <div style={{fontFamily:cv,color:"#F0EDE8",position:"relative",minHeight:"80vh"}}>
      {flash && (
        <div style={{position:"fixed",top:0,left:0,right:0,padding:"18px 20px",background:"#C87A6A",color:"#fff",fontSize:20,fontWeight:900,textAlign:"center",letterSpacing:"2px",zIndex:200,animation:"flash 0.2s ease-in-out 6"}}>
          <Ikon ad="zil" boy={22} style={{marginRight:10,verticalAlign:"-0.2em"}}/>YENİ SİPARİŞ!
          <style>{`@keyframes flash { 0%,100%{background:#C87A6A} 50%{background:#8A8580} }`}</style>
        </div>
      )}

      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10,flexWrap:"wrap",gap:8}}>
        <div>
          <div style={{fontSize:24,fontWeight:800}}>Mutfak</div>
          <div style={{fontSize:12,color:"#888",letterSpacing:"1px"}}>{tickets.length} AKTİF SİPARİŞ · {totalItems} ÜRÜN</div>
        </div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
          <button onClick={() => { setSoundOn(!soundOn); unlockEverything(); }} style={{padding:"8px 12px",background:soundOn?"#FFFFFF":"#444",color:soundOn?"#000":"#aaa",border:"none",borderRadius:8,fontSize:11,fontWeight:700,cursor:"pointer",letterSpacing:"1px"}}>
            <span style={{display:"flex",alignItems:"center",gap:6}}><Ikon ad={soundOn ? "ses" : "sessiz"} boy={14}/>{soundOn ? "SES AÇIK" : "SES KAPALI"}</span>
          </button>
          <button onClick={() => { unlockEverything(); playLoudDing(audioCtxRef); }} style={{padding:"8px 12px",background:"#222",color:"#aaa",border:"1px solid #444",borderRadius:8,fontSize:11,fontWeight:700,cursor:"pointer",display:"inline-flex",alignItems:"center",gap:6}}><Ikon ad="zil" boy={14}/>SESİ DENE</button>
          <button onClick={unlockEverything} style={{padding:"8px 12px",background:wakeLockOn?"#FFFFFF":"#222222",color:wakeLockOn?"#000":"#8A8580",border:"none",borderRadius:8,fontSize:11,fontWeight:700,cursor:"pointer",letterSpacing:"1px"}}>
            <span style={{display:"flex",alignItems:"center",gap:6}}><Ikon ad="ampul" boy={14}/>{wakeLockOn ? "EKRAN AÇIK" : "EKRANI AÇIK TUT"}</span>
          </button>
        </div>
      </div>

      {!unlocked && (
        <button onClick={unlockEverything} style={{display:"block",width:"100%",textAlign:"left",minHeight:48,background:"#161616",border:"1px solid #FFFFFF",color:"#F0EDE8",padding:"12px 16px",borderRadius:10,fontSize:13,marginBottom:14,cursor:"pointer",fontWeight:700,fontFamily:cv}}>
          Sesli uyarı ve ekranın kapanmaması için bir kez dokun
        </button>
      )}

      {syncError && <div role="alert" style={{color:"#f2be96",marginBottom:12}}>Bağlantı kesildi. Son liste gösteriliyor.</div>}
      {!syncError && tickets.length === 0 && <div style={{textAlign:"center",padding:60,color:"#888888",fontSize:14}}>Aktif sipariş yok</div>}

      {[...tickets].sort((a, b) =>
        new Date(a.order.created_at) - new Date(b.order.created_at)
      ).map(t => {
        const waitMin = Math.round((Date.now() - new Date(t.order.created_at).getTime()) / 60000);
        const urgent = waitMin >= 15;

        const allReady = t.items.every(it => it.kitchen_status === "ready");
        const anyPending = t.items.some(it => it.kitchen_status === "pending");
        const kilitli = !!isleniyor[t.order.id];

        const stage = allReady ? "ready" : (anyPending ? "pending" : "preparing");
        const bulk = fallback => itemService ? () => ilerlet(t.items.filter(it => it.kitchen_status === stage)) : fallback;

        const cardBg = stage === "ready" ? "#161616" : "#1A1A1A";
        const cardBorder = urgent ? "#FFFFFF" : "#2A2A2A";

        return (
          <div key={t.order.id} style={{background:cardBg,border:"2px solid "+cardBorder,borderRadius:14,padding:14,marginBottom:12}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
              <div style={{flex:1,minWidth:0}}>
                {t.storeSlug && <div style={{display:"inline-block",background:t.storeSlug==="doner"?"#FFFFFF":"#222222",color:t.storeSlug==="doner"?"#000":"#F0EDE8",padding:"2px 8px",borderRadius:6,fontSize:12,fontWeight:600,letterSpacing:"0.2px",marginBottom:4}}>{t.storeSlug==="doner"?"DÖNER":"PARIS"}</div>}
                <div style={{fontSize:16,fontWeight:800}}>{t.where}</div>
              </div>
              <div style={{fontSize:16,color:urgent?"#FFFFFF":"#8A8580",fontWeight:800,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap",flexShrink:0,marginLeft:8}}>{waitMin} dk{urgent && <Ikon ad="uyari" boy={14} style={{marginLeft:5}}/>}</div>
            </div>

            {t.order.note && (
              <div style={{background:"#161616",border:"1px solid #FFFFFF",borderRadius:8,padding:"8px 12px",marginBottom:10,fontSize:12,color:"#F0EDE8"}}>
                <Ikon ad="not" boy={13} style={{marginRight:5}}/><strong>Not:</strong> {t.order.note}
              </div>
            )}

            {t.items.map(it => {
              const opts = optionsText(it.selected_options);
              // Biten kalem geri cekilir; bekleyen ve hazirlanan one cikar.
              const itemColor = it.kitchen_status === "ready" ? "#8A8580" : "#F0EDE8";
              return (
                <div key={it.id} style={{padding:"8px 0",borderTop:"1px solid #2A2A2A",display:"flex",alignItems:"center",gap:8}}>
                  <div style={{flex:1,minWidth:0,overflowWrap:"anywhere"}}>
                  <div style={{fontSize:15,fontWeight:700,color:itemColor}}>
                    {it.quantity}× {it.product_name}
                    {it.is_takeaway && <span style={{marginLeft:8,padding:"2px 8px",background:"#FFFFFF",color:"#000",borderRadius:10,fontSize:11,fontWeight:800,letterSpacing:"0.5px"}}><Ikon ad="bardak" boy={11} style={{marginRight:4}}/>PAKET</span>}
                    {it.kitchen_status === "ready" && <Ikon ad="onay" boy={13} style={{marginLeft:8,color:"#FFFFFF"}}/>}
                  </div>
                  {opts && <div style={{fontSize:12,color:"#8A8580",marginTop:2,fontWeight:600}}>{opts}</div>}
                  {it.notes && <div style={{fontSize:12,color:"#aaa",fontStyle:"italic",marginTop:2}}>Not: {it.notes}</div>}
                  </div>
                  {itemService && t.items.length > 1 && (
                    <button disabled={kilitli || syncError}
                      aria-label={it.quantity+" × "+it.product_name+" · "+stageAction[it.kitchen_status]}
                      onClick={() => calistir(t.order.id, () => ilerlet([it]))}
                      style={{minHeight:44,padding:"8px 12px",border:"1px solid #41443e",borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer",color:it.kitchen_status==="ready"?"#111":"#fff",background:it.kitchen_status==="ready"?"#d2fa65":"#262726",opacity:kilitli?0.5:1}}>
                      {stageAction[it.kitchen_status]}
                    </button>
                  )}
                </div>
              );
            })}

            <div style={{marginTop:12,display:"flex",gap:6}}>
              {anyPending && (
                <button onClick={() => calistir(t.order.id, bulk(startPreparingAll))} disabled={kilitli || syncError} style={{flex:1,padding:"14px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:"pointer",letterSpacing:"0.5px",opacity:kilitli?0.5:1}}>
                  <Ikon ad="mutfak" boy={15} style={{marginRight:7}}/>{itemService && t.items.length > 1 ? "Bekleyenleri başlat" : "Hazırlamaya başla"}
                </button>
              )}
              {!anyPending && !allReady && (
                <button onClick={() => calistir(t.order.id, bulk(markAllReady))} disabled={kilitli || syncError} style={{flex:1,padding:"14px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:"pointer",letterSpacing:"0.5px",opacity:kilitli?0.5:1}}>
                  <Ikon ad="onay" boy={15} style={{marginRight:7}}/>Hepsi Hazır
                </button>
              )}
              {allReady && (
                <button onClick={() => calistir(t.order.id, bulk(markServedAndClose))} disabled={kilitli || syncError} style={{flex:1,padding:"14px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:"pointer",letterSpacing:"0.5px",opacity:kilitli?0.5:1}}>
                  <Ikon ad="onay" boy={15} style={{marginRight:7}}/>Servis Edildi<Ikon ad="oksag" boy={13} style={{margin:"0 5px"}}/>Kapat
                </button>
              )}
            </div>
          </div>
        );
      })}

      {itemService && (
        <section style={{borderTop:"1px solid #333",paddingTop:12,marginTop:18}}>
          <button aria-expanded={closedOpen} onClick={() => { setClosedLines(null); setClosedError(false); setClosedOpen(v => !v); }}
            style={{minHeight:46,width:"100%",color:"#ccc",background:"#1a1a1a",border:"1px solid #333",borderRadius:10,fontSize:14,fontWeight:600,cursor:"pointer"}}>
            Teslim kontrolü {closedOpen ? "−" : "+"}
          </button>
          {closedOpen && <>
            <p style={{fontSize:13,color:"#bbb"}}>Son 12 saatte kapanmış adisyonlar. Yeniden hazırlamadan önce teslimi kontrol et.</p>
            {closedError ? <button onClick={refreshClosed}>Yüklenemedi · Tekrar dene</button> :
              closedLines === null ? <p>Yükleniyor…</p> :
              !closedLines.length ? <p>Teslimi bekleyen ürün yok.</p> :
              closedLines.map(it => {
                const o = it.orders;
                const owner = [o.cafe_tables?.name, o.customer_name].filter(Boolean).join(" · ") || "Misafir";
                return <div key={it.id} style={{display:"flex",gap:10,alignItems:"center",padding:"12px 0",borderBottom:"1px solid #333"}}>
                  <div style={{flex:1,minWidth:0,overflowWrap:"anywhere"}}>
                    <div style={{fontSize:13,color:"#bbb"}}>{owner} · {o.status === "paid" ? "Ödendi" : "Borca yazıldı"} · {new Date(it.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})}</div>
                    <b>{it.quantity} × {it.product_name}</b>
                    {it.selected_options && <div style={{fontSize:13}}>{optionsText(it.selected_options)}</div>}
                  </div>
                  <button disabled={!!isleniyor[it.order_id]} onClick={() => calistir(it.order_id, () => ilerlet([it], true))}
                    style={{minHeight:46,padding:"8px 12px",border:"1px solid #484848",borderRadius:10,fontSize:14,color:"#eee",background:"#222",cursor:"pointer"}}>
                    Teslim edildi
                  </button>
                </div>;
              })}
          </>}
        </section>
      )}
      {hata && <Bildirim tur="hata" metin={hata.m} key={hata.n}/>}
    </div>
  );
}
