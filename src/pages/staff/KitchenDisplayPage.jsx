import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { optionsText } from "../../lib/productOptions.js";
import Ikon from "../../components/Ikon.jsx";
import { KALEM_DURUM, buyuk } from "../../lib/durum.js";

import { activeKitchenTickets, itemService, useKitchenAlarm } from "../../lib/kitchenService.js";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

function playDing() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const play = (freq, start, dur, vol=0.4) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = "square"; o.frequency.value = freq;
      o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur);
    };
    play(1200, 0, 0.15); play(900, 0.18, 0.18); play(1400, 0.40, 0.22);
  } catch (e) {}
}

export default function KitchenDisplayPage() {
  const { staffUser } = useAuth();
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const audioUnlockedRef = useRef(false);
  const wakeLockRef = useRef(null);
  const knownItemIdsRef = useRef(new Set());
  // Bekleme suresi ve saat render aninda hesaplaniyor; sakin donemde donup
  // kaliyordu. 30 sn'de bir yalniz yeniden cizer, ag istegi atmaz.
  const [, tik] = useState(0);
  useEffect(() => {
    const z = setInterval(() => tik(n => n + 1), 30000);
    return () => clearInterval(z);
  }, []);

  const loadSeq = useRef(0);
  const [syncError, setSyncError] = useState(false);
  useKitchenAlarm(tickets, loading, () => {
    playDing();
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
      .channel("kitchen-display")
      .on("postgres_changes", {event:"*", schema:"public", table:"order_items"}, (payload) => {
        if (!itemService && payload.eventType === "INSERT" && payload.new?.kitchen_status === "pending") {
          if (!knownItemIdsRef.current.has(payload.new.id)) {
            knownItemIdsRef.current.add(payload.new.id);
            playDing();
            setFlash(true);
            setTimeout(() => setFlash(false), 1500);
          }
        }
        load();
      })
      .on("postgres_changes", {event:"*", schema:"public", table:"orders"}, load)
      .subscribe();
    const poller = itemService ? setInterval(load, 10000) : null;
    return () => { loadSeq.current++; supabase.removeChannel(ch); clearInterval(poller); };
  }, [staffUser?.store_ids?.join(",")]);

  useEffect(() => {
    tickets.forEach(t => t.items.forEach(it => knownItemIdsRef.current.add(it.id)));
  }, [tickets]);

  const unlock = async () => {
    if (!audioUnlockedRef.current) {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(); const g = ctx.createGain();
        g.gain.value = 0.001; o.connect(g); g.connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 0.01);
        audioUnlockedRef.current = true; setAudioUnlocked(true);
      } catch (e) {}
    }
    if ("wakeLock" in navigator && !wakeLockRef.current) {
      try { wakeLockRef.current = await navigator.wakeLock.request("screen"); } catch (e) {}
    }
  };

  if (loading && syncError) return <button onClick={load} style={{padding:16}}>Siparişler yüklenemedi · Tekrar dene</button>;
  if (loading) return (<div style={{fontFamily:cv,background:"#000",color:"#888",minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center"}}>Yükleniyor…</div>);

  return (
    <div style={{fontFamily:cv,background:"#000",color:"#fff",minHeight:"100vh",padding:16}} onClick={unlock}>
      {flash && (
        <div style={{position:"fixed",top:0,left:0,right:0,padding:"30px",background:"#C87A6A",color:"#fff",fontSize:36,fontWeight:900,textAlign:"center",letterSpacing:"4px",zIndex:200}}>
          <Ikon ad="zil" boy={26} style={{marginRight:12,verticalAlign:"-0.2em"}}/>YENİ SİPARİŞ!
        </div>
      )}

      {!audioUnlocked && (
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.95)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:300,cursor:"pointer"}}>
          <div style={{textAlign:"center",color:"#FFFFFF"}}>
            <Ikon ad="ses" boy={76} kalin={1.15} style={{display:"block",margin:"0 auto 20px"}}/>
            <div style={{fontSize:28,fontWeight:900}}>Mutfak Ekranı</div>
            <div style={{fontSize:16,color:"#888",marginTop:10}}>Ses ve uyku engeli için ekrana dokun</div>
          </div>
        </div>
      )}

      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
        <div>
          <div style={{fontSize:32,fontWeight:900,letterSpacing:"-1px"}}>Mutfak</div>
          <div style={{fontSize:12,color:"#888888",letterSpacing:"2px"}}>{tickets.length} AKTİF SİPARİŞ</div>
        </div>
        <div style={{fontSize:14,color:"#888888"}}>{new Date().toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})}</div>
      </div>

      {syncError && <div role="alert" style={{color:"#f2be96",marginBottom:12}}>Bağlantı kesildi. Son liste gösteriliyor.</div>}
      {!syncError && tickets.length === 0 && <div style={{textAlign:"center",padding:80,color:"#888888",fontSize:20}}>Aktif sipariş yok</div>}

      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:12}}>
        {tickets.map(t => {
          const waitMin = Math.round((Date.now() - new Date(t.order.created_at).getTime()) / 60000);
          const urgent = waitMin >= 15;
          return (
            <div key={t.order.id} style={{background:urgent?"#161616":"#141414",border:"2px solid "+(urgent?"#FFFFFF":"#222"),borderRadius:12,padding:14}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
                <div style={{flex:1,minWidth:0}}>
                  {t.storeSlug && <div style={{display:"inline-block",background:t.storeSlug==="doner"?"#FFFFFF":"#222222",color:t.storeSlug==="doner"?"#000":"#F0EDE8",padding:"2px 8px",borderRadius:6,fontSize:12,fontWeight:600,letterSpacing:"0.2px",marginBottom:4}}>{t.storeSlug==="doner"?"DÖNER":"PARIS"}</div>}
                  <div style={{fontSize:18,fontWeight:800}}>{t.where}</div>
                </div>
                <div style={{fontSize:20,fontWeight:900,color:urgent?"#C87A6A":"#FFFFFF",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap",flexShrink:0,marginLeft:8}}>{waitMin} dk{urgent && <Ikon ad="uyari" boy={16} style={{marginLeft:6}}/>}</div>
              </div>
              {t.order.note && (
                <div style={{background:"#161616",border:"1px solid #FFFFFF",borderRadius:8,padding:"8px 12px",marginBottom:10,fontSize:14,color:"#F0EDE8"}}>
                  <Ikon ad="not" boy={14} style={{marginRight:5}}/><strong>Not:</strong> {t.order.note}
                </div>
              )}
              {t.items.map(it => {
                const opts = optionsText(it.selected_options);
                return (
                  <div key={it.id} style={{padding:"8px 0",borderTop:"1px solid #333"}}>
                    <div style={{fontSize:16,fontWeight:700,color:it.kitchen_status==="ready"?"#8A8580":"#F0EDE8"}}>
                      {it.quantity}× {it.product_name}
                      {it.is_takeaway && <span style={{marginLeft:8,padding:"3px 10px",background:"#FFFFFF",color:"#000",borderRadius:12,fontSize:12,fontWeight:800,letterSpacing:"0.5px"}}><Ikon ad="bardak" boy={12} style={{marginRight:5}}/>PAKET</span>}
                      {it.kitchen_status === "ready" && <Ikon ad="onay" boy={14} style={{marginLeft:8}}/>}
                      <span style={{fontSize:12,marginLeft:8,letterSpacing:"0.2px",color:"#888"}}>{buyuk(KALEM_DURUM[it.kitchen_status] || it.kitchen_status)}</span>
                    </div>
                    {opts && <div style={{fontSize:13,color:"#FFFFFF",marginTop:2,fontWeight:600}}>{opts}</div>}
                    {it.notes && <div style={{fontSize:12,color:"#aaa",fontStyle:"italic",marginTop:2}}>Not: {it.notes}</div>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
