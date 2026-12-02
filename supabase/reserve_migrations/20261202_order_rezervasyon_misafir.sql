-- Rezervasyon sitesi veritabani (RESERVE): Order menusunden gelen talebe
-- yanindakilerin adlari.                     20261202_order_rezervasyon_misafir
--
-- Sahip (01.12.2026): "once kisi sayisi secilmeli, sonra onlarin da isim ve
-- soyisimleri girilmeli." Order (nip_rezervasyon_iste, 20261202) artik
-- p.misafirler = ["Ad Soyad", ...] gonderir. nip_order_rezervasyon kaydi
-- guest_names = '{}' ile yaziyordu; bu dosya o degeri p.misafirler'den alir.
--
-- YONTEM: canli tanim okunur, YALNIZ "v_kisi, '{}', v_not" ifadesi
-- degistirilir, tanim yeniden yazilir (canli md5 3ea5debd..., repo
-- 20261111_order_rezervasyon.sql ile ayni). Ifade yoksa ve tanim zaten
-- misafirleri okuyorsa hicbir sey yapilmaz; ikisi de yoksa durur.
-- Eski Order (misafirler gondermeyen) icin sonuc ayni: bos dizi.
-- En cok 19 ad (kisi en cok 20), her biri en cok 80 karakter.
-- Uygulama: elle (MCP apply_migration), RESERVE projesinde, Order gocunden
-- (20261202_rezervasyon_giris_misafir.sql) ONCE. Tekrar calistirilabilir.
do $$
declare
  v_imza  regprocedure := 'public.nip_order_rezervasyon(text, json)'::regprocedure;
  v_tanim text;
  v_eski  text := $e$v_kisi, '{}', v_not$e$;
  v_yeni  text := $y$v_kisi, coalesce((select array_agg(btrim(left(btrim(regexp_replace(m.x, '\s+', ' ', 'g')), 80)) order by m.n)
               from json_array_elements_text(case when json_typeof(p->'misafirler') = 'array' then p->'misafirler' else '[]'::json end)
                    with ordinality as m(x, n)
              where btrim(coalesce(m.x, '')) <> '' and m.n <= 19), '{}'::text[]), v_not$y$;
begin
  v_tanim := pg_get_functiondef(v_imza);
  if position(v_eski in v_tanim) = 0 then
    if position($k$p->'misafirler'$k$ in v_tanim) > 0 then
      raise notice 'nip_order_rezervasyon: misafirler zaten okunuyor; degisiklik yok';
      return;
    end if;
    raise exception 'nip_order_rezervasyon: beklenen ifade bulunamadi; elle bakilmali';
  end if;
  execute replace(v_tanim, v_eski, v_yeni);
  raise notice 'nip_order_rezervasyon: misafir adlari yaziliyor';
end
$$;
