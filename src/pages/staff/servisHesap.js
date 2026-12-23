// İki liste aynı adisyon anlık görüntüsünü kullanır. Kalemler order ile
// beraber gelir, eski siparişin bakiyesi yeni siparişe karışmaz.
export const SERVIS_KALEMLERI = "order_items(product_name,quantity,final_price,odenen_adet,created_at,kitchen_status,sent_to_kitchen)";

export const aramaMetni = (s) => String(s ?? "").trim().toLocaleLowerCase("tr-TR")
  .replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function servisHesap(order) {
  const items = order.order_items || [];
  let son = null;
  let bolundu = false, kalan = 0, unready = 0, ready = 0;
  for (const i of items) {
    if (!son || i.created_at > son.created_at) son = i;
    const odenen = Number(i.odenen_adet || 0);
    bolundu ||= odenen > 0;
    kalan += Math.max(0, Number(i.quantity || 0) - odenen) * Number(i.final_price || 0);
    if (!i.sent_to_kitchen) continue;
    if (i.kitchen_status === "pending" || i.kitchen_status === "preparing") unready++;
    if (i.kitchen_status === "ready") ready++;
  }
  // OrderDetailPage.hizliTutar: bölünmediyse hesap indirimleri dahil orders.total.
  return {
    ...order,
    kalan: bolundu ? Math.round(kalan * 100) / 100 : Number(order.total || 0),
    bolundu, unready, ready,
    sonUrun: son?.product_name ? `${son.quantity} × ${son.product_name}` : "",
    sonIslem: Math.max(Date.parse(order.created_at) || 0, Date.parse(order.updated_at) || 0, Date.parse(son?.created_at) || 0),
  };
}

export const enSonOnce = (a, b) => b.sonIslem - a.sonIslem;
