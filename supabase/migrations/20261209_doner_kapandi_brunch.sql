-- ============================================================================
-- DONER KAPANDI, MUTFAK SEKMESI "BRUNCH"            20261209_doner_kapandi_brunch
-- ============================================================================
-- Sahip (09.12.2026): "Döner ve dönerli her şeyi kaldır, artık döner yok.
-- Tükendi olarak değil, menüden tamamen kaldır." Menemen kalır; Omlet (300)
-- ve Waffle (tekli 250, 2'li 400) eklenir. Menü Brunch başlığıyla açılır,
-- Brunch 10:00'da başlar.
--
-- Canli veride ayni gun MCP ile yapilanlar (bu dosya onlari da tekrar eder,
-- hepsi tekrar calistirilabilir):
--   Paris ust kategori "Mutfak" -> "Brunch"; doner alt kategori "Brunch" ->
--   "Kahvalti"; Kahvalti ve Atistirmaliklar 10:00'da acilir; Doner kategorisi
--   kapali ve Paris menusunde degil.
--
-- Doner urunleri SILINMEZ: order_items.product_id ON DELETE SET NULL — silmek
-- gecmis satis raporlarini ve Mutfaga Odenecek hesabini urunden koparir.
-- Bunun yerine: satistan kapali, "tukendi" isareti yok, mutfak baglantisi yok,
-- kapali Doner kategorisinde. Mutfak uygulamasindaki (kitchen_menu) doner
-- satirlari SILINIR (orada "tukendi" diye gorunmesinler); once yedeklenir.
--
-- nip_mutfak_menu_yeni: mutfaga eklenen yemegin NIP kategorisi artik ADLA
-- ("Brunch") bulunmuyor — alt kategorinin adi Kahvalti oldu ve yeni yemekler
-- sessizce eklenmez olurdu. Paris menusune acik ilk mutfak kategorisi alinir.
-- Doner bolumune eklenen yemek NIP'e hic gecmez.
-- ============================================================================

-- 1) Yeni yemek -> NIP urunu: kategori bayrakla bulunur
create or replace function public.nip_mutfak_menu_yeni(p_id text)
returns uuid language plpgsql security definer set search_path = public as $$
declare km record; v_cfg jsonb; v_kitchen uuid; v_kat uuid; v_pid uuid; v_tr text; v_en text; v_ru text;
begin
  v_cfg := public.nip_mutfak_cfg('c3c6e0c7-1821-4edd-993d-ad960cfbc452');
  if v_cfg is null or coalesce(v_cfg ->> 'enabled', 'false') <> 'true' then return null; end if;
  v_kitchen := (v_cfg ->> 'kitchen_store_id')::uuid;
  select * into km from public.kitchen_menu where id = p_id;
  if not found then return null; end if;
  if exists (select 1 from public.products where kitchen_menu_id = p_id) then return null; end if;
  -- Doner kapandi (09.12.2026): yalniz mutfak (brunch) yemekleri NIP'e gecer.
  if km.section is distinct from 'kitchen' then return null; end if;
  select c.id into v_kat from public.categories c
   where c.store_id = v_kitchen and c.is_active and c.show_in_paris_menu
   order by c.sort_order limit 1;
  if v_kat is null then return null; end if;
  v_tr := coalesce(nullif(btrim(km.names ->> 'tr'), ''), initcap(lower(km.name)));
  v_en := coalesce(nullif(btrim(km.names ->> 'en'), ''), initcap(lower(km.name)));
  v_ru := nullif(btrim(km.names ->> 'ru'), '');
  insert into public.products
    (name, name_en, name_ru, price, category_id, store_id, kitchen_destination_store_id, kitchen_consignment,
     is_available, sold_out_today, unavailable_reason, sort_order, kitchen_menu_id, track_stock, currency, has_options)
  values
    (v_tr, v_en, v_ru, coalesce(km.price, 0), v_kat, v_kitchen, v_kitchen, true,
     true, not coalesce(km.available, true),
     case when coalesce(km.available, true) then null else 'Mutfakta tükendi' end,
     coalesce(km.sort, 100), km.id, false, 'TRY', false)
  returning id into v_pid;
  return v_pid;
end $$;
revoke all on function public.nip_mutfak_menu_yeni(text) from anon, public;

-- 2) Menu basliklari ve saatler (canlida yapildi; tekrar zararsiz)
update public.categories set name = 'Brunch', name_en = 'Brunch', name_ru = 'Бранч'
 where id = 'a9aed2c3-2fd5-4f06-a286-c81e67faad3b' and name is distinct from 'Brunch';
update public.categories set name = 'Kahvaltı', name_en = 'Breakfast', name_ru = 'Завтрак'
 where id = '92a487c6-e2ba-450c-8090-5b6ca70f7d67' and name = 'Brunch';
update public.categories set available_from = '10:00'
 where id in ('92a487c6-e2ba-450c-8090-5b6ca70f7d67', '55403d69-0495-4a0b-8e58-a16ea2e693b3')
   and available_from is distinct from '10:00'::time;
update public.categories set is_active = false, show_in_paris_menu = false
 where id = 'a7409111-5f06-4b5d-8c7f-ab86b4131a5b' and (is_active or show_in_paris_menu);

-- 3) Doner urunleri: kapali, tukendi isareti yok, mutfak baglantisi yok
do $$
declare v_ids uuid[] := array[
  'd9697f67-8568-4bb5-8f20-ca5f77e65b6f',  -- Durum
  'ddc9a273-f174-4c3a-9376-fdf062b59e4f',  -- Napoli Bread
  'a62eba49-e9e8-4aaa-8c5b-5e9afd42cb6d',  -- On Rice
  '0abb249f-d075-44ac-84e7-11f9c986747f',  -- Cokertme
  '091cb0e8-acce-4597-8254-00bb4685333c'   -- Donerli Yumurta
]::uuid[];
begin
  -- kitchen_menu satirlarini sil/yedekle (bagli urunun kimligiyle)
  insert into public.nip_urun_yedek(etiket, product_id, veri)
  select 'doner-kapandi-20261209-kitchen_menu', p.id, to_jsonb(km)
    from public.kitchen_menu km join public.products p on p.kitchen_menu_id = km.id
   where p.id = any(v_ids)
     and not exists (select 1 from public.nip_urun_yedek y
                      where y.etiket = 'doner-kapandi-20261209-kitchen_menu' and y.product_id = p.id);

  update public.products
     set is_available = false, sold_out_today = false, unavailable_reason = null,
         kitchen_menu_id = null,
         category_id = 'a7409111-5f06-4b5d-8c7f-ab86b4131a5b', updated_at = now()
   where id = any(v_ids);

  delete from public.kitchen_menu
   where section = 'doner' or id = 'sucuklu_yumurta';
end $$;

-- 4) Omlet ve Waffle: mutfak menusune eklenir, tetik NIP urununu acar
insert into public.kitchen_menu (id, section, sort, name, names, descs, price, available)
values
  ('omlet', 'kitchen', 15, 'OMELETTE',
   '{"tr":"Omlet","en":"Omelette","ru":"Омлет"}'::jsonb,
   '{"tr":"Tavada omlet.","en":"Pan-cooked omelette.","ru":"Омлет на сковороде."}'::jsonb,
   300, true),
  ('waffle', 'kitchen', 25, 'WAFFLE',
   '{"tr":"Waffle","en":"Waffle","ru":"Вафля"}'::jsonb,
   '{"tr":"Taze pişmiş waffle. Tekli ya da 2''li.","en":"Freshly made waffle. Single or two.","ru":"Свежая вафля. Одна или две."}'::jsonb,
   250, true)
on conflict (id) do nothing;

-- Tetik urunu acamadiysa (yapilandirma kapaliysa) burada elle ac
do $$
declare v_kat uuid := '92a487c6-e2ba-450c-8090-5b6ca70f7d67';
        v_kitchen uuid := 'c39da530-7f73-4f69-a752-029bf03790b1';
begin
  if not exists (select 1 from public.products where kitchen_menu_id = 'omlet') then
    insert into public.products (name, name_en, name_ru, price, category_id, store_id, kitchen_destination_store_id,
      kitchen_consignment, is_available, sort_order, kitchen_menu_id, track_stock, currency, has_options)
    values ('Omlet', 'Omelette', 'Омлет', 300, v_kat, v_kitchen, v_kitchen, true, true, 15, 'omlet', false, 'TRY', false);
  end if;
  if not exists (select 1 from public.products where kitchen_menu_id = 'waffle') then
    insert into public.products (name, name_en, name_ru, price, category_id, store_id, kitchen_destination_store_id,
      kitchen_consignment, is_available, sort_order, kitchen_menu_id, track_stock, currency, has_options)
    values ('Waffle', 'Waffle', 'Вафля', 250, v_kat, v_kitchen, v_kitchen, true, true, 25, 'waffle', false, 'TRY', false);
  end if;
end $$;

-- Aciklamalar ve Waffle'in adet secenegi (2'li = 250 + 150 = 400)
update public.products
   set description = 'Tavada omlet.', description_en = 'Pan-cooked omelette.', description_ru = 'Омлет на сковороде.'
 where kitchen_menu_id = 'omlet' and description is null;
update public.products
   set description = 'Taze pişmiş waffle. Tekli ya da 2''li.',
       description_en = 'Freshly made waffle. Single or two.',
       description_ru = 'Свежая вафля. Одна или две.',
       has_options = true,
       options_config = jsonb_build_object('groups', jsonb_build_array(jsonb_build_object(
         'name', 'Adet', 'required', true,
         'options', jsonb_build_array('Tekli', '2''li'),
         'price_modifiers', jsonb_build_object('Tekli', 0, '2''li', 150))))
 where kitchen_menu_id = 'waffle' and not coalesce(has_options, false);
