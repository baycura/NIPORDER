-- ============================================================================
-- 6.11.2026 21:03 FISI DUZELTMESI (Mashqhead)          20261203_mashqhead_fis_duzeltme
-- ============================================================================
-- Sahip (3.12.2026): "Masqhead i düzelt genel raporları düzelt" ve "Düzelt".
-- Fiste Crow's Feet Cotton + Wool Sailor Hat uc satirda 1 + 3 + 2 = 6 adet
-- girilmisti (21:01:30, 21:01:32, 21:02:22). Her modelden 1 adet var; sayim:
-- 2. partide 19 geldi, rafta 14 -> Kasim'da 5 sapka satildi. Gercek fis:
-- 1 Crow's Feet (3.500) + 1 Leopard (4.000) + 5 Fethiye Postcard (1.000) = 8.500.
-- Fazla iki satir (3 ve 2 adet) cikar; siparis ve kart odemesi 26.000 -> 8.500.
-- POS slibi kontrol edilmedi; odeme notunda eski tutar yazili.
-- Konsinye hesabi (Mashqhead Kasim) 3.12'de zaten elle duzeltildi ve kilitli.
-- Once yedek: nip_urun_yedek, etiket asagida. Bir kez calisir: kosullar tutmazsa
-- hicbir sey yapmaz (yeniden uygulamada da guvenli).
-- shift_auto_checkin tetigi siparis guncellemesinde bugune vardiya acmasin diye
-- bu islem boyunca kapatilir ve geri acilir.
-- ============================================================================
do $fis$
declare
  c_siparis constant uuid := 'fd2aea2d-0049-48d1-afaa-34d1c74f30ef';
  c_odeme   constant uuid := 'ec5ca92b-6bcf-42d4-bf3d-7ece10fd8e8a';
  c_etiket  constant text := '2026-12-03 6.11 fisi (Mashqhead) duzeltme oncesi';
  v_n int;
begin
  -- Yalniz beklenen durumdayken calis
  if not exists (select 1 from public.orders where id = c_siparis and total = 26000 and status = 'paid')
     or not exists (select 1 from public.payments where id = c_odeme and order_id = c_siparis and amount = 26000)
     or (select count(*) from public.order_items where order_id = c_siparis) <> 5 then
    raise notice 'fis duzeltmesi: beklenen durum yok, atlandi';
    return;
  end if;

  -- Yedek
  insert into public.nip_urun_yedek (etiket, product_id, veri)
  select c_etiket, oi.id, jsonb_build_object('tur', 'siparis_kalemi', 'satir', to_jsonb(oi))
    from public.order_items oi where oi.order_id = c_siparis;
  insert into public.nip_urun_yedek (etiket, product_id, veri)
  select c_etiket, o.id, jsonb_build_object('tur', 'siparis', 'satir', to_jsonb(o)) from public.orders o where o.id = c_siparis;
  insert into public.nip_urun_yedek (etiket, product_id, veri)
  select c_etiket, p.id, jsonb_build_object('tur', 'odeme', 'satir', to_jsonb(p)) from public.payments p where p.id = c_odeme;

  -- Fazla iki satir (Crow's Feet 3 ve 2 adet)
  delete from public.order_items
   where order_id = c_siparis
     and id in ('45980d88-7e76-4c6a-ac0a-9ff5210c23d5', '2a250be2-e7e1-48ca-a589-48d4eeb0923c')
     and product_id = 'c887332a-d383-48d7-92e7-c5a487ede13f'
     and quantity in (3, 2);
  get diagnostics v_n = row_count;
  if v_n <> 2 then raise exception 'fis duzeltmesi: 2 satir bekleniyordu, %', v_n; end if;

  if (select sum(final_price * quantity) from public.order_items where order_id = c_siparis) <> 8500 then
    raise exception 'fis duzeltmesi: kalan kalemler 8.500 degil';
  end if;

  alter table public.orders disable trigger trg_shift_auto_checkin_orders;
  update public.orders set subtotal = 8500, total = 8500 where id = c_siparis;
  alter table public.orders enable trigger trg_shift_auto_checkin_orders;

  update public.payments
     set amount = 8500,
         note = coalesce(note || ' · ', '') || 'Düzeltme 3.12.2026: 26.000 → 8.500 (5 fazla Crow''s Feet şapka girilmişti; POS slibi kontrol edilmedi)'
   where id = c_odeme;
end $fis$;
