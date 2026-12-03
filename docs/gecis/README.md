# Geçiş günü dosyaları (rezervasyon Order'a taşınırken)

Bu klasördeki dosyalar **kendiliğinden uygulanmaz**. Göçüş yalnız
`supabase/migrations/` klasörünü okur.

| Dosya | Ne zaman | Ne yapılır |
|---|---|---|
| `kvkk_rezervasyon_surumu.sql.taslak` | **YAPILDI (02.12.2026)** | `supabase/migrations/20261202_kvkk_rezervasyon.sql` olarak yayınlandı (menü formu misafir adlarını almaya başladı). Geçiş günü tekrar edilmez. |

Geçiş sırası (`docs/isletme-profili.md` içindeki "Geçiş (Aşama 3)" maddesi):

1. ~~KVKK sürümü yayınlanır~~ — 02.12.2026'da yapıldı.
2. ~~Order veritabanında, SQL oturumunda: `select public.nip_rez_gecis_yap(true);`~~ — 03.12.2026 11:49'da yapıldı.
3. Kontrol: panel (Rezervasyon), menü (rezervasyon talebi), web sitesi
   (parti listesi, üyenin "rezervasyonlarım" ekranı).
4. Geri dönüş gerekirse: `select public.nip_rez_gecis_yap(false);`

Metin taslaktır. Hukuki esas Türkçe metindir; EN ve RU bilgilendirme
çevirisidir. Bir hukuk danışmanının gözden geçirmesi önerilir.
