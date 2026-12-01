-- ============================================================================
-- QR SEPETI: HESAP TOPLAMI KALEM INDIRIMINI IKI KEZ DUSMESIN   20261201_sepet_toplami
-- ============================================================================
-- musteri_sepet_gonder (20260918_musteri_acik_hesaba_ekle.sql) acik hesaba
-- ekledikten sonra toplami soyle yaziyordu:
--     sum(final_price * adet - manual_discount)
-- Oysa final_price kalem indirimini ZATEN icerir (Siparis ekrani: final =
-- taban − indirim; manual_discount adet basina TL). Kasada indirim almis bir
-- hesaba musteri QR'dan urun ekleyince hesap toplami indirim kadar DUSUK
-- yaziliyordu; kasada "tutar beklenenden farkli" uyarisi cikiyordu.
-- Kasadaki Cyclist dugmesi (20261130) kalem indirimini sik kullanir.
--
-- DOGRU KURAL Siparis ekranindakiyle (OrderDetailPage.syncTotal) ve
-- nip_kalem_indirim_toplu ile ayni: sum(final_price * adet), ikram 0.
--
-- YONTEM: canlidaki tanim okunur, YALNIZ bu ifade degistirilir, tanim yeniden
-- yazilir. Boylece repo ile canli arasinda bir fark varsa ezilmez. Ifade
-- bulunamazsa (zaten duzeltilmis) hicbir sey yapilmaz. Tekrar calistirilabilir.
-- Yetkiler ve aciklama "create or replace" ile korunur.
-- ============================================================================
do $$
declare
  v_imza  regprocedure := 'public.musteri_sepet_gonder(jsonb, uuid, text, uuid, text, boolean, uuid)'::regprocedure;
  v_tanim text;
  v_yeni  text;
begin
  v_tanim := pg_get_functiondef(v_imza);
  v_yeni := regexp_replace(
    v_tanim,
    '\(coalesce\(oi\.final_price, 0\) \* coalesce\(oi\.quantity, 1\)\s*-\s*coalesce\(oi\.manual_discount, 0\)\)',
    'coalesce(oi.final_price, 0) * coalesce(oi.quantity, 1)');
  if v_yeni = v_tanim then
    -- Ifade yok. Hata hala tanimda duruyorsa (baska bicimde yazilmis) gocu
    -- durdur: "uygulandi" gorunup hatayi birakmasin.
    if position('- coalesce(oi.manual_discount' in v_tanim) > 0 then
      raise exception 'musteri_sepet_gonder: beklenen ifade bulunamadi ama hata tanimda duruyor; elle bakilmali';
    end if;
    raise notice 'musteri_sepet_gonder: zaten duzeltilmis; degisiklik yok';
  else
    execute v_yeni;
    raise notice 'musteri_sepet_gonder: hesap toplami duzeltildi';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- TEK SEFERLIK ONARIM: hatadan etkilenmis ACIK hesaplar.
-- Yalniz hatanin tam izini tasiyan hesap duzeltilir: toplam, dogru toplamdan
-- kalem indirimlerinin toplami kadar eksik. Indirimsiz, hesap indirimli
-- (discount_amount) ya da kapanmis hesaba dokunulmaz. Tekrar calistirilabilir
-- (ikinci calistirmada iz kalmaz).
-- ----------------------------------------------------------------------------
with h as (
  select o.id,
         coalesce(sum(case when coalesce(oi.is_treat, false) then 0
                           else coalesce(oi.final_price, 0) * coalesce(oi.quantity, 1) end), 0) as dogru,
         coalesce(sum(case when coalesce(oi.is_treat, false) then 0
                           else coalesce(oi.manual_discount, 0) end), 0) as indirim
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
   where o.status::text in ('open', 'sent', 'preparing', 'ready')
     and coalesce(o.discount_amount, 0) = 0
   group by o.id, o.total
)
update public.orders o
   set subtotal = h.dogru,
       total    = h.dogru
  from h
 where o.id = h.id
   and h.indirim > 0
   and o.total = greatest(0, h.dogru - h.indirim)
   and o.total <> h.dogru;
