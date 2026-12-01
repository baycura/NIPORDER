-- ============================================================================
-- KASADA TEK DOKUNUS KALEM INDIRIMI              20261130_kalem_indirim_toplu
-- ============================================================================
-- Sahip (28.11.2026): "Uygulama kullanmayip siparis veren eski musterilerimiz
-- icin odeme alirken indirim yapmayi kolaylastirmak icin indirim sekmesine
-- cyclist beer ve cyclist filter secenekli, sadece bira ve filtrede indirim
-- yapma tusu ekleyebilir miyiz? Kasada hesap alirken indirim sebebi yazip
-- rakami yeniden girme kismindaki zaman kaybini engellemek icin."
--
-- BUGUNE KADAR: kasiyer tutari elle dusuruyor, nedeni yaziyordu ("Happy hour",
-- "Bisikletci"). O yol (nip_odeme_al, fark turu 'indirim') indirimi HESAPTAKI
-- BUTUN kalemlere oranla dagitir: 2 bira + 2 filtre + 1 flat white hesabinda
-- flat white da ucuzlamis gorunuyordu.
--
-- BU FONKSIYON: kasa ekrani hangi kaleme kac TL indirim yazilacagini hesaplar
-- (Cyclist fiyati bira 150 / filtre 120, sahip 01.12: src/lib/cyclist.js)
-- ve listeyi TEK ISLEMDE yazar:
--   - kalem indirimi (order_items.manual_discount / final_price / discount_note)
--   - hesap toplami (orders.subtotal / total)
-- Kalem indirimi zaten var olan yoldur (Siparis ekrani > kalem > "İndirim"):
-- ayni sutunlar, ayni denetim tetigi (trg_indirim_denetim -> discount_audit),
-- ayni rapor (nip_indirim_raporu). Yeni sutun, yeni tablo YOK.
--
-- KURALLAR
--   - Yalniz personel cagirir; satirlari cagiranin yetkisiyle yazar
--     (security invoker: order_items / orders kurallari aynen gecerli).
--   - Kapali hesapta (paid / debt / cancelled) calismaz.
--   - Ikram kalemi ve bir adedi bile ODENMIS kalem atlanir: odenmis adedin
--     fiyati sonradan degismez (alinan para cirodan dusmesin).
--   - indirim 0 gonderilirse kalemin indirimi KALKAR (geri alma).
--   - indirim adet basina TL'dir; kalemin indirimsiz fiyatini asamaz.
--   - BASKA nedenle (baska not) indirim almis kaleme dokunulmaz: garsonun ya
--     da kasiyerin verdigi indirim silinmez, geri almada da kalkmaz.
--   - Yazimda kalemin fiyati asla YUKSELMEZ (eski ekrandan gelen istek
--     sonradan verilmis daha buyuk indirimi ezemez).
--
-- Yalniz EKLEME; tekrar calistirilabilir (create or replace).
-- Geri alma (elle): fonksiyonu kaldirmak yeter; veri degismez.
-- ============================================================================
create or replace function public.nip_kalem_indirim_toplu(
  p_order_id uuid,
  p_kalemler jsonb,
  p_not      text default null)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_durum     text;
  v_not       text := nullif(btrim(coalesce(p_not, '')), '');
  k           record;
  v_uygulanan integer := 0;
  v_atlanan   integer := 0;
  v_toplam    numeric;
begin
  if not public.is_staff() then
    raise exception 'indirim: yalniz personel';
  end if;
  if p_order_id is null then
    raise exception 'indirim: hesap belirtilmedi';
  end if;
  -- Neden zorunlu: "baska notlu indirime dokunma" kurali nota bakar. Notsuz
  -- cagri, garsonun notsuz verdigi indirimi "ayni not" sanip silebilirdi.
  if v_not is null then
    raise exception 'indirim: neden (not) zorunlu';
  end if;
  if p_kalemler is null or jsonb_typeof(p_kalemler) <> 'array' then
    raise exception 'indirim: kalem listesi gecersiz';
  end if;
  if jsonb_array_length(p_kalemler) > 200 then
    raise exception 'indirim: kalem listesi cok uzun';
  end if;

  -- Hesap kilitlenir: ayni anda tahsilat (nip_odeme_al) da ayni satiri kilitler.
  select o.status::text into v_durum
    from public.orders o
   where o.id = p_order_id
     for update;
  if not found then
    raise exception 'indirim: hesap bulunamadi';
  end if;
  if v_durum in ('paid', 'debt', 'cancelled') then
    raise exception 'indirim: hesap kapali (%)', v_durum;
  end if;

  for k in
    select (e->>'id')::uuid                                   as id,
           greatest(0, round(coalesce((e->>'indirim')::numeric, 0))) as indirim
      from jsonb_array_elements(p_kalemler) e
  loop
    update public.order_items oi
       set manual_discount = least(k.indirim, round(oi.final_price + coalesce(oi.manual_discount, 0))),
           final_price     = round(oi.final_price + coalesce(oi.manual_discount, 0))
                             - least(k.indirim, round(oi.final_price + coalesce(oi.manual_discount, 0))),
           discount_note   = case when k.indirim > 0 then v_not else null end
     where oi.id = k.id
       and oi.order_id = p_order_id
       and not coalesce(oi.is_treat, false)
       and coalesce(oi.odenen_adet, 0) = 0
       and coalesce(oi.quantity, 0) > 0
       and (coalesce(oi.manual_discount, 0) = 0 or oi.discount_note is not distinct from v_not)
       and (k.indirim = 0
            or round(oi.final_price + coalesce(oi.manual_discount, 0))
               - least(k.indirim, round(oi.final_price + coalesce(oi.manual_discount, 0)))
               < oi.final_price);
    if found then
      v_uygulanan := v_uygulanan + 1;
    else
      v_atlanan := v_atlanan + 1;
    end if;
  end loop;

  -- Hesap toplami kalemlerden yeniden hesaplanir (Siparis ekranindaki kural).
  select coalesce(sum(coalesce(oi.final_price, 0) * coalesce(oi.quantity, 0)), 0) into v_toplam
    from public.order_items oi
   where oi.order_id = p_order_id;

  update public.orders
     set subtotal = v_toplam,
         total    = v_toplam
   where id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'uygulanan', v_uygulanan,
    'atlanan', v_atlanan,
    'toplam', v_toplam);
end;
$$;

comment on function public.nip_kalem_indirim_toplu(uuid, jsonb, text) is
  'Kasada tek dokunus kalem indirimi (Cyclist Beer / Cyclist Filter): verilen kalemlere adet basina TL indirim yazar, hesap toplamini yeniler. Tek islem. 20261130.';

revoke all on function public.nip_kalem_indirim_toplu(uuid, jsonb, text) from public, anon;
grant execute on function public.nip_kalem_indirim_toplu(uuid, jsonb, text) to authenticated;
