import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Marka / adres varsayilanlari: Not in Paris. index.html'deki %VITE_...%
// yer tutucularini ve lib/profil.js'i besler. Baska bir isletme kurulumu
// (isletme/<slug>/vite.config.js) bu dosyayi ice aktarir ve process.env'i
// kendi degerleriyle EZER; buradaki "??=" yalniz bos olanlari doldurur.
const VARSAYILAN = {
  VITE_MARKA_AD: "Not in Paris",
  VITE_MARKA_BASLIK: "Not in Paris — Fethiye",
  VITE_MARKA_ACIKLAMA: "Masandan sipariş ver, hazır olunca haber verelim. Menü, etkinlikler, sürüşler ve mağaza.",
  VITE_MARKA_ACIKLAMA_KISA: "Masandan sipariş ver, hazır olunca haber verelim.",
  VITE_APP_HOST: "order.notinparis.me",
};
for (const [k, v] of Object.entries(VARSAYILAN)) process.env[k] ??= v;
process.env.VITE_APP_URL ??= "https://" + process.env.VITE_APP_HOST;

// index.html'deki ana ekran satiri ("ana-ekran") profili okur. Varsayilan
// yukaridaki process.env listesine YAZILMAZ: Vite gercek ortam degiskenini
// .env dosyasinin onune koyar, yani oradaki bir varsayilan .env(.local)
// icindeki VITE_PROFIL'i sessizce ezerdi. Deger cozulmus ortamdan okunur
// (env dosyalari + process.env; isletme/<slug> kurulumlari process.env'e yazar),
// bos ise lib/profil.js ile ayni varsayilan: "nip".
function profilHtml() {
  let profil = "nip";
  return {
    name: "nip-profil-html",
    configResolved(c) { profil = String(c.env.VITE_PROFIL || "nip").replace(/[^\w-]/g, "") || "nip"; },
    transformIndexHtml: { order: "pre", handler: (html) => html.replaceAll("%VITE_PROFIL%", profil) },
  };
}

export default defineConfig({
  plugins: [react(), profilHtml()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("react-router")) return "react-vendor";
            if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("scheduler")) return "react-vendor";
            if (id.includes("@supabase")) return "supabase-vendor";
            // Barkod cozucu (iPhone icin) yalniz "Okut" acilinca iner; genel
            // vendor paketine girerse her acilista 500 KB fazladan yuklenir.
            if (id.includes("@zxing")) return "zxing";
            return "vendor";
          }
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
});
