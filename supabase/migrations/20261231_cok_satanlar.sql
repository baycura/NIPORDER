-- ============================================================================
-- "SIK" EKRANI: MEKANIN COK SATANLARI                 20261231_cok_satanlar
-- ============================================================================
-- Sahip (31.12.2026), parti tabletinden fotograf: "Sık ekranı neden böyle?"
-- Ekranda Cortado'nun yaninda sabun, kolye (stok 0), sort duruyordu.
--
-- Neden: "Sik" yalniz O CALISANIN son 30 gununu sayiyordu. Parti tableti ortak
-- bir hesap ("Parti Kasası"), gecmisinde tek bir Cortado var; kalan yedi yer
-- urun listesinin basindan (sira numarasi 0 = raf urunleri) dolduruluyordu.
--
-- Simdi bos kalan yerler MEKANIN cok satanlariyla dolar (kural ve sira:
-- src/lib/partiSik.js normalSik; parti menusunde "kalanlar" da bu siraya gore
-- dizilir). Sayim burada, sunucuda yapilir: istemcide yapilsaydi yaz
-- sezonunda binlerce kalem telefona inerdi (ve 1000 satir sinirina takilirdi).
--
-- SECURITY INVOKER: cagiranin RLS'i gecerli. Personel butun kalemleri okur
-- (order_items_read_staff); uye yalniz kendi siparisini, anonim hicbir seyi.
-- Yani bu fonksiyon kimseye zaten goremedigi bir veri vermez.
--
-- HANGI SATIS: hesabin ACILDIGI magaza (orders.origin_store_id). Kalemin
-- store_id'si urunun EV magazasidir: Brunch urunleri (menemen, omlet, waffle)
-- mutfak magazasina kayitli ama PARIS hesabinda satilir; urunun magazasina
-- gore sayilsaydi "mekanin cok satanlari"na hic giremezlerdi.
--
-- HIZ: tarih sarti IKI tabloda da var ve COALESCE icermiyor. RLS kosulu
-- (is_staff()) satir satir calisir; Postgres ondan once yalniz "sizdirmaz"
-- sartlari uygular ve COALESCE oyle sayilmaz. Tek sart orders'ta ve COALESCE'li
-- iken is_staff() magazanin BUTUN gecmisi icin calisiyordu (45 bin hesapta
-- 1,2 sn; duzeltilince 35 ms — olculdu). Kalem tarihi hesap tarihinden once
-- olamayacagi icin ikinci sart sonucu degistirmez; tek fark: 30 gunden eski
-- acilmis bir hesaba yeni eklenen kalem sayilmaz (onemsiz).
--
-- Tekrar calistirilabilir. Geri alma:
--   drop function if exists public.nip_cok_satanlar(uuid, integer);
-- ============================================================================

create or replace function public.nip_cok_satanlar(p_store_id uuid, p_gun integer default 30)
returns table (
  product_id uuid,
  adet       bigint      -- kac kez eklendi (kalem sayisi; calisanin kendi sirasiyla ayni olcu)
)
language sql stable security invoker set search_path to 'public' as
$$
  select oi.product_id, count(*)::bigint as adet
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
   where oi.product_id is not null
     and o.origin_store_id = p_store_id
     and o.created_at  >= now() - make_interval(days => least(greatest(case when p_gun is null then 30 else p_gun end, 1), 90))
     and oi.created_at >= now() - make_interval(days => least(greatest(case when p_gun is null then 30 else p_gun end, 1), 90))
     and coalesce(o.status::text, '') <> 'cancelled'
   group by oi.product_id
   order by count(*) desc, oi.product_id
   limit 60
$$;

comment on function public.nip_cok_satanlar(uuid, integer) is
  'Magazada acilan hesaplara son N gunde (varsayilan 30, en cok 90) en cok eklenen 60 urun. '
  'Kasadaki Sik ekrani icin; SECURITY INVOKER (cagiranin RLS''i gecerli).';

revoke all on function public.nip_cok_satanlar(uuid, integer) from public, anon;
grant execute on function public.nip_cok_satanlar(uuid, integer) to authenticated;
