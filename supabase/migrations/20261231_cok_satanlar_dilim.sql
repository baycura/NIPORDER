-- ============================================================================
-- SAAT DILIMINE GORE COK SATANLAR                 20261231_cok_satanlar_dilim
-- ============================================================================
-- Sahip (31.12.2026): "Sık bölümü gündüz, akşam ve partide ayrı olmalı.
-- Partinin sıralamasını yaptık ama gündüz filtre, americano, latte, cappuccino
-- gibi şeyler gidiyor; buna bir çözüm öner."
--
-- Cozum: kasadaki "Sik" ekrani, parti kapaliyken, mekanin O SAAT DILIMINDE en
-- cok sattigi urunlerle baslar. Son 60 gunun satisi (PARIS): sicak icecek
-- 19:00'a kadar onde (13:00'te 76'ya 9), 20:00'den sonra alkol (19'a 7). Iki
-- dilim yeter: gunduz 05:00-19:00, aksam 19:00-05:00. Saatleri ISTEMCI verir
-- (src/lib/partiSik.js SIK_DILIMLER); bu fonksiyon yalniz sayar.
--
-- nip_cok_satanlar'dan (20261231_cok_satanlar) farki: kalemin eklendigi SAAT
-- (Istanbul) [p_bas, p_bit) araliginda olmali. p_bas > p_bit gece yarisini
-- asar (19 -> 5). p_bas = p_bit butun gun demektir. Pencere varsayilan 60 gun:
-- aksam satisi gunduzun dortte biri, 30 gun az veri birakiyor.
--
-- Ayni guvenlik: SECURITY INVOKER — cagiranin RLS'i gecerli (personel butun
-- hesaplari, uye yalniz kendininkini gorur); anon cagiramaz. Iki tarih sarti
-- (hesap ve kalem) ayni nedenle duruyor: RLS'li tabloda tarih araligi indeksi
-- kullanilabilsin.
--
-- Tekrar calistirilabilir. Geri alma:
--   drop function if exists public.nip_cok_satanlar_dilim(uuid, integer, integer, integer);
-- ============================================================================

create or replace function public.nip_cok_satanlar_dilim(
  p_store_id uuid,
  p_bas      integer,              -- dilimin ilk saati, 0-23 (Istanbul)
  p_bit      integer,              -- dilimin bittigi saat, 0-24 (haric)
  p_gun      integer default 60    -- kac gun geriye; 1-90
)
returns table (
  product_id uuid,
  adet       bigint                -- o saat diliminde kac kez eklendi (kalem sayisi)
)
language sql stable security invoker set search_path to 'public' as
$$
  -- Esikte COALESCE degil CASE: coalesce RLS altinda "sizdirmaz" sayilmaz, tarih
  -- sarti is_staff()'tan sonraya kalir ve butun gecmis taranir (45 bin hesapta
  -- 1,4 sn; CASE ile 0,2 sn). Ayni tuzak: 20261231_cok_satanlar.sql.
  with a as (
    select least(greatest(coalesce(p_bas, 0), 0), 23)  as bas,
           least(greatest(coalesce(p_bit, 24), 0), 24) as bit,
           now() - make_interval(days => least(greatest(case when p_gun is null then 60 else p_gun end, 1), 90)) as esik
  )
  select oi.product_id, count(*)::bigint as adet
    from a
    join public.orders o on o.origin_store_id = p_store_id and o.created_at >= a.esik
    join public.order_items oi on oi.order_id = o.id and oi.created_at >= a.esik
   where oi.product_id is not null
     and coalesce(o.status::text, '') <> 'cancelled'
     and case
           when a.bas < a.bit then extract(hour from oi.created_at at time zone 'Europe/Istanbul') >= a.bas
                               and extract(hour from oi.created_at at time zone 'Europe/Istanbul') <  a.bit
           when a.bas > a.bit then extract(hour from oi.created_at at time zone 'Europe/Istanbul') >= a.bas
                                or extract(hour from oi.created_at at time zone 'Europe/Istanbul') <  a.bit
           else true
         end
   group by oi.product_id
   order by count(*) desc, oi.product_id
   limit 60
$$;

comment on function public.nip_cok_satanlar_dilim(uuid, integer, integer, integer) is
  'Magazada acilan hesaplara, gunun [p_bas, p_bit) saatlerinde (Istanbul; p_bas > p_bit gece yarisini asar) '
  'son N gunde (varsayilan 60, en cok 90) en cok eklenen 60 urun. Kasadaki Sik ekraninin gunduz / aksam sirasi; '
  'SECURITY INVOKER (cagiranin RLS''i gecerli).';

revoke all on function public.nip_cok_satanlar_dilim(uuid, integer, integer, integer) from public, anon;
grant execute on function public.nip_cok_satanlar_dilim(uuid, integer, integer, integer) to authenticated;
