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
    raise notice 'musteri_sepet_gonder: ifade bulunamadi (zaten duzeltilmis olabilir); degisiklik yok';
    return;
  end if;
  execute v_yeni;
  raise notice 'musteri_sepet_gonder: hesap toplami duzeltildi';
end
$$;
