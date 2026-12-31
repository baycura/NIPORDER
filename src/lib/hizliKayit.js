// Bir açık adisyon için tek yazar. Ekran hedef adedi okur. Sunucu yanıtı
// gelene dek yapılan yeni dokunuşlar aynı satırdaki hedefi değiştirebilir.
const acik = ["open", "sent", "preparing", "ready"];
export const tutarHesapla = rows => Math.round(rows.reduce((s, i) =>
  s + Number(i.final_price || 0) * Number(i.quantity || 0), 0) * 100) / 100;
export const adetDegisebilir = i => i && i.kitchen_status === "pending" &&
  !Number(i.odenen_adet) && !i.is_treat && !Number(i.manual_discount) && !i.variant_name;
let sira = 0;
const esit = (q, field, v) => v == null ? q.is(field, null) : q.eq(field, v);
const degisti = () => new Error("Adisyon başka bir işlemle değişti.");

export function hizliKayit({db, order, items, onView, onDone, onError, delay=110}) {
  const id = order.id;
  let saved = items, target = items, total = order.total;
  let focus = null, timer = null, running = false, stopped = false;
  const aliases = new Map();
  const resolve = key => aliases.get(key) || key;
  function view() { onView(target, tutarHesapla(target), focus); }
  function change(item, row, delta) {
    if (stopped || !Number.isSafeInteger(delta) || !delta) return false;
    const old = item && target.find(i => i.id === resolve(item.id));
    if (item && (!adetDegisebilir(old) || old.order_id !== id)) return false;
    if (!item && (!row || row.order_id !== id || delta < 1)) return false;
    const quantity = Number(old?.quantity || 0) + delta;
    if (quantity < 0 || !Number.isSafeInteger(quantity)) return false;
    const line = {...(old || row), id:old?.id || "local-" + (++sira), quantity};
    target = old ? target.flatMap(i => i.id !== old.id ? [i] : quantity ? [line] : []) : [...target, line];
    focus = quantity ? {id:line.id, ad:line.product_name, adet:quantity, sonAdet:Math.max(0,delta)} : null;
    view();
    if (!running && timer == null) timer = setTimeout(flush,delay);
    return true;
  }
  async function write(before, next) {
    let query;
    if (!before) {
      const {id:temp, ...payload} = next;
      query = db.from("order_items").insert(payload);
    } else {
      if (!adetDegisebilir(before)) throw degisti();
      query = (next ? db.from("order_items").update({quantity:next.quantity}) : db.from("order_items").delete())
        .eq("order_id",id).eq("id",before.id).eq("quantity",before.quantity)
        .eq("final_price",before.final_price).eq("kitchen_status","pending")
        .or("odenen_adet.is.null,odenen_adet.eq.0");
      for (const key of ["is_treat","manual_discount","variant_name"]) {
        if (key in before) query=esit(query,key,before[key]);
      }
    }
    const {data,error} = await query.select().single();
    if (error || !data || data.order_id !== id) throw error || degisti();
    if (!next) {
      saved = saved.filter(i => i.id !== before.id);
      return;
    }
    if (Number(data.quantity)!==Number(next.quantity)) throw degisti();
    if (!before) {
      aliases.set(next.id,data.id);
      saved = [...saved,data];
    } else saved = saved.map(i => i.id===data.id ? data : i);
    // Ekrandaki hedefi eski yanıtla ezme, geçici kimliği sadece burada değiştir.
    target = target.map(i => i.id===next.id ? {...data,quantity:i.quantity} : i);
    if (focus?.id===next.id) focus={...focus,id:data.id};
    view();
  }
  function setTotal(amount,previous) {
    const q = db.from("orders").update({subtotal:amount,total:amount}).eq("id",id).in("status",acik);
    return esit(q,"total",previous).select("id").maybeSingle();
  }
  async function reconcile() {
    // Bağlantı kopunca ekleme isteğini tekrarlama. Önce gerçekten yazılmış
    // kalemlere bak. Kapanmış bir hesabın toplamına asla dokunma.
    const [o,lines] = await Promise.all([
      db.from("orders").select("total,status").eq("id",id).single(),
      db.from("order_items").select("quantity,final_price").eq("order_id",id)
    ]);
    if (o.error || lines.error || !o.data || !Array.isArray(lines.data)) throw degisti();
    if (!acik.includes(o.data.status)) return;
    const amount=tutarHesapla(lines.data);
    if (Number(o.data.total)===amount) return;
    const res=await setTotal(amount,o.data.total);
    if(res.error || !res.data) throw res.error || degisti();
  }
  async function flush() {
    if (running || stopped) return;
    clearTimeout(timer); timer=null;
    running=true;
    let attempted=false;
    try {
      while (true) {
        const prev = saved.find(i => Number(target.find(j => j.id===i.id)?.quantity) !== Number(i.quantity));
        const next = prev ? target.find(i => i.id===prev.id) : target.find(i => !saved.some(j => j.id===i.id));
        if (prev || next) {
          attempted=true;
          await write(prev,next);
          continue;
        }
        // Aynı seri içindeki farklı ürünler için de yalnız bir toplam yaz.
        const amount = tutarHesapla(saved);
        if (attempted && Number(total) !== amount) {
          const res = await setTotal(amount,total);
          if (res.error || !res.data) throw res.error || degisti();
          total=amount;
          continue; // toplam yazılırken yeni bir dokunuş gelmiş olabilir
        }
        break;
      }
    } catch (err) {
      stopped=true;
      let verified=false;
      try { await reconcile(); verified=true; } catch { /* Ekran yeniden doğrulamadan ödeme açılmaz. */ }
      await onError(err,verified);
      return;
    }
    stopped=true;
    onDone();
  }
  return {change, flush, get items(){return target;}, get stopped(){return stopped;}};
}

// Sunucu cevap vermediyse personel aynı ürünü tekrar eklemek zorunda kalmasın.
// Paket ve ürün seçeneklerini ayrı say, fiyatları uyarıya karıştırma.
export function kayitFarki(hedef, guncel) {
  if (!Array.isArray(guncel)) return "Adisyon yeniden yüklendi. Devam etmeden önce miktarları kontrol et.";
  const sayim = new Map();
  for (const [liste,alan] of [[hedef,"istenen"],[guncel,"kayitli"]]) {
    for (const i of liste) {
      const anahtar=JSON.stringify([i.product_id,i.product_name,i.selected_options||null,!!i.is_takeaway,i.variant_name||null]);
      const satir=sayim.get(anahtar) || {ad:i.product_name+(i.is_takeaway?" (paket)":""),istenen:0,kayitli:0};
      satir[alan]+=Number(i.quantity || 0);
      sayim.set(anahtar,satir);
    }
  }
  const fark=[...sayim.values()].filter(i=>i.istenen!==i.kayitli);
  if (!fark.length) return "Kayıt yanıtı alınamadı. Adetler eşleşiyor. Tekrar eklemeden önce adisyonu kontrol et.";
  return fark.map(i=>i.ad+" · "+i.istenen+" istendi, "+i.kayitli+" kayıtlı.").join(" ");
}

// Sık kullanılanları bir kez oku, liste ve sipariş ekranları aynı isteği paylaşsın.
// Dönen liste TAM sıralamadır (en çok eklenenden aza): "Sık" sekmesi ilk sekizi
// alır, parti menüsü kalan ürünleri bu sıraya göre dizer (lib/partiSik.js).
const sikOnbellek = new Map();
export function sikSirasi(db,staffId,gun) {
  if (!staffId) return Promise.resolve([]);
  const key = staffId + gun;
  if (sikOnbellek.has(key)) return sikOnbellek.get(key);
  const sorgu = async () => {
    const {data,error} = await db.from("order_items").select("product_id,orders!inner(staff_id,created_at)")
      .eq("orders.staff_id",staffId).gte("orders.created_at",new Date(Date.now()-30*86400000).toISOString()).limit(2000);
    if (error || !data) throw error || new Error("Sık ürünler okunamadı");
    const say = new Map();
    for (const r of data) if (r.product_id) say.set(r.product_id,(say.get(r.product_id)||0)+1);
    return [...say.keys()].sort((a,b)=>say.get(b)-say.get(a));
  };
  const pending=sorgu().catch(()=>{sikOnbellek.delete(key);return [];});
  sikOnbellek.set(key,pending);
  return pending;
}

// MEKANIN son 30 gunde en cok satanlari (butun calisanlar), en cok satandan
// aza. "Sik" ekrani calisanin kendi gecmisi yetmedigi yerde bununla dolar
// (lib/partiSik.js normalSik) ve parti menusunde "kalanlar" bu siraya gore
// dizilir. Sayim sunucuda (nip_cok_satanlar).
//
// HESAP EKRANINI BEKLETMEZ: bu liste yalniz SIRALAMA icin, hesabin acilmasi
// ona bagli olamaz. Cevap GENEL_BEKLE icinde gelmezse o seferlik bos liste
// doner (ekran calisanin kendi sirasiyla acilir), istek arkada surer ve
// bitince sonraki acilislar onu kullanir. Hata verirse (fonksiyon yok, ag
// yok) GENEL_ARA boyunca yeniden sorulmaz: her hesap acilisinda ayni hatayi
// beklemek, en yogun anda ekrani yavaslatirdi.
export const GENEL_BEKLE = 1500, GENEL_ARA = 5 * 60000;
const genelOnbellek = new Map();   // anahtar -> { ids, hata, soz }
function sinirliSira(key,sorgu,bekle) {
  let k = genelOnbellek.get(key);
  if (k && k.ids) return Promise.resolve(k.ids);
  if (k && k.hata) {
    if (Date.now() < k.hata) return Promise.resolve([]);
    k = null;
  }
  if (!k) {
    const yeni = { ids:null, hata:0, soz:null };
    yeni.soz = sorgu().then(
      ids=>{yeni.ids=ids;return ids;},
      ()=>{yeni.hata=Date.now()+GENEL_ARA;return [];});
    genelOnbellek.set(key,yeni);
    k = yeni;
  }
  let z;
  const sure = new Promise(r=>{z=setTimeout(()=>r([]),bekle);});
  return Promise.race([k.soz,sure]).finally(()=>clearTimeout(z));
}
const idler = async (istek,ad) => {
  const {data,error} = await istek;
  if (error || !Array.isArray(data)) throw error || new Error(ad+" okunamadı");
  return data.map(r=>r.product_id).filter(Boolean);
};
export function genelSikSirasi(db,storeId,gun,bekle=GENEL_BEKLE) {
  if (!storeId) return Promise.resolve([]);
  return sinirliSira(storeId + gun,async()=>idler(db.rpc("nip_cok_satanlar",{p_store_id:storeId}),"Çok satanlar"),bekle);
}

// MEKANIN BU SAAT DILIMINDE en cok satanlari (gunduz / aksam; lib/partiSik.js
// SIK_DILIMLER). "Sik" ekraninin ilk kademesi: gunduz kahve, aksam bira one
// gecer. Sayim sunucuda (nip_cok_satanlar_dilim, son 60 gun). genelSikSirasi
// ile ayni kural: hesap ekranini bekletmez, hatayi GENEL_ARA boyunca hatirlar.
// `dilim` = { bas, bit } (Istanbul saati, bit haric; bas > bit gece yarisini asar).
export function dilimSikSirasi(db,storeId,gun,dilim,bekle=GENEL_BEKLE) {
  if (!storeId || !dilim) return Promise.resolve([]);
  return sinirliSira(storeId + gun + "|" + dilim.bas + "-" + dilim.bit,
    async()=>idler(db.rpc("nip_cok_satanlar_dilim",{p_store_id:storeId,p_bas:dilim.bas,p_bit:dilim.bit}),"Saat dilimi sırası"),bekle);
}
