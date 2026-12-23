import { useEffect, useRef } from "react";
import { supabase } from "./supabase.js";
import { PROFIL } from "./profil.js";

export const itemService = PROFIL === "nip";
export const nextStage = { pending: "preparing", preparing: "ready", ready: "served" };
export const stageAction = { pending: "Başla", preparing: "Hazır", ready: "Teslim et" };

// Closed bills are a separate delivery check. Never send them through the
// ready transition, which would notify the kitchen and customer again.
export async function recentDeliveries(storeIds) {
  if (!itemService || !storeIds?.length) return [];
  const since = new Date(Date.now() - 12 * 3600000).toISOString();
  const { data, error } = await supabase.from("order_items")
    .select("id,order_id,product_name,quantity,selected_options,kitchen_status,created_at,orders!inner(customer_name,status,paid_at,cafe_tables(name))")
    .in("kitchen_destination_store_id", storeIds)
    .eq("sent_to_kitchen", true)
    .in("kitchen_status", Object.keys(nextStage))
    .in("orders.status", ["paid", "debt"])
    .gte("orders.paid_at", since)
    .gte("created_at", since)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Only act on the snapshot that was visible on the device. Never advance
// later additions, off-site lines or a line another cook has already moved.
export async function advanceLines(items, storeIds, delivered = false) {
  const first = items[0];
  if (!itemService || !first || !storeIds?.length || !nextStage[first.kitchen_status]) return;
  const visible = items.filter(it => it.order_id === first.order_id && it.kitchen_status === first.kitchen_status);
  const target = delivered ? "served" : nextStage[first.kitchen_status];
  let query = supabase.from("order_items").update({ kitchen_status: target })
    .eq("order_id", first.order_id)
    .eq("sent_to_kitchen", true)
    .eq("kitchen_status", first.kitchen_status)
    .in("kitchen_destination_store_id", storeIds)
    .in("id", visible.map(it => it.id));
  if (visible.length === 1) query = query.eq("quantity", first.quantity);
  const { data, error } = await query.select("id");
  if (error) throw error;
  return data?.length === visible.length;
}

// Use the active, store-filtered ticket list instead of the raw realtime
// payload. Paid orders and stock-only products must not trigger an alarm.
export function useKitchenAlarm(tickets, loading, ring) {
  const known = useRef(null);
  useEffect(() => {
    if (!itemService || loading) return;
    const current = new Set();
    let fresh = false;
    for (const ticket of tickets) {
      for (const line of ticket.items) {
        current.add(line.id);
        if (line.kitchen_status === "pending" && known.current && !known.current.has(line.id)) fresh = true;
      }
    }
    known.current = current;
    if (fresh) ring();
  }, [tickets, loading]);
}

// Keep the bill status and the item snapshots in the same query. Filtering
// in Postgres also avoids sending a long list of order IDs to the client.
export async function activeKitchenTickets(storeIds) {
  if (!storeIds?.length) return [];
  const { data, error } = await supabase.from("order_items")
    .select("*,orders!inner(id,table_id,customer_name,created_at,status,note,origin_store_id,stores:origin_store_id(slug,name),cafe_tables(name))")
    .in("kitchen_destination_store_id", storeIds)
    .eq("sent_to_kitchen", true)
    .in("kitchen_status", Object.keys(nextStage))
    .in("orders.status", ["open", "sent", "preparing", "ready"])
    .order("created_at", { ascending: true });
  if (error) throw error;
  const grouped = new Map();
  for (const { orders: order, ...it } of data || []) {
    if (!order) continue;
    if (!grouped.has(order.id)) {
      grouped.set(order.id, {
        order, items: [], storeSlug: order.stores?.slug,
        where: [order.table_id && (order.cafe_tables?.name || "Masa"), order.customer_name].filter(Boolean).join(" · ") || "Misafir"
      });
    }
    grouped.get(order.id).items.push(it);
  }
  return [...grouped.values()].sort((a, b) => new Date(a.order.created_at) - new Date(b.order.created_at));
}
