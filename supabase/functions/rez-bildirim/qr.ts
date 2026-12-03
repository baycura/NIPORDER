// QR kod -> PNG (rezervasyon bileti).
//
// Sahip (03.12.2026): bilet e-postasinda gercek QR kod olsun.
//
// QR, rezervasyon kodunun KENDISINI tasir (ornek: NIP-P854XJVK): adres ya da
// baska veri yok. Kapidaki personel kodu okutur ya da "Kapida: rezervasyon
// kodu" kutusuna yazar; ikisi ayni metindir.
//
// Matris: npm:qrcode-generator (hata duzeltme M, boyut otomatik).
// PNG burada yazilir (kutuphane yok): 1 bit gri ton, cevrede 4 modul bosluk,
// zlib icin CompressionStream("deflate"), her parcada CRC32.
// Deno (Supabase Edge) ve Node 22'de calisir.
import qrcode from "npm:qrcode-generator@1.4.4";

// Byte kipinde metin UTF-8 yazilsin (kutuphanenin varsayilani yalniz Latin-1).
qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];

// Rezervasyon kodu: buyuk harf (A-Z), rakam ve tire; 4-40 karakter.
// Baska hicbir sey QR ucundan (GET ?qr=) gecmez.
export const KOD_DESENI = /^[A-Z0-9-]{4,40}$/;
export const kodGecerli = (s: unknown): s is string => typeof s === "string" && KOD_DESENI.test(s);

export type QrSecenek = {
  kenar?: number;   // cevredeki bosluk, modul (varsayilan 4; QR standardi en az 4 ister)
  olcek?: number;   // bir modulun piksel kenari (verilmezse hedefe gore secilir)
  hedef?: number;   // gorselin yaklasik kenari, piksel (varsayilan 600)
};

// true = koyu modul. Satir satir, kenar boslugu haric.
export function qrMatris(metin: string): boolean[][] {
  const q = qrcode(0, "M");
  q.addData(String(metin), "Byte");
  q.make();
  const n = q.getModuleCount();
  const m: boolean[][] = [];
  for (let r = 0; r < n; r++) {
    const satir: boolean[] = [];
    for (let c = 0; c < n; c++) satir.push(q.isDark(r, c));
    m.push(satir);
  }
  return m;
}

const CRC_TABLO = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(veri: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < veri.length; i++) c = CRC_TABLO[(c ^ veri[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function zlib(veri: Uint8Array): Promise<Uint8Array> {
  const akis = new Blob([veri as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(akis).arrayBuffer());
}

// PNG parcasi: uzunluk (4) + tur (4) + veri + CRC32(tur + veri).
function parca(tur: string, veri: Uint8Array): Uint8Array {
  const p = new Uint8Array(12 + veri.length);
  const dv = new DataView(p.buffer);
  dv.setUint32(0, veri.length);
  for (let i = 0; i < 4; i++) p[4 + i] = tur.charCodeAt(i);
  p.set(veri, 8);
  dv.setUint32(8 + veri.length, crc32(p.subarray(4, 8 + veri.length)));
  return p;
}

const PNG_IMZA = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export async function qrPng(text: string, opts: QrSecenek = {}): Promise<Uint8Array> {
  const m = qrMatris(text);
  const n = m.length;
  const kenar = Math.max(0, Math.min(16, Math.floor(opts.kenar ?? 4)));
  const toplam = n + 2 * kenar;                       // modul
  const hedef = Math.max(64, Math.min(2000, Math.floor(opts.hedef ?? 600)));
  // 21 modul (12 karakterlik kod) -> 20 px, 580 px; 29 modul (40 karakter) -> 16 px, 592 px.
  const olcek = Math.max(1, Math.min(64, Math.floor(opts.olcek ?? Math.max(4, Math.floor(hedef / toplam)))));
  const kenarPx = toplam * olcek;                     // kare gorsel
  const satirBayt = Math.ceil(kenarPx / 8);

  // 1 bit gri ton: bit 1 = beyaz, bit 0 = siyah. Her satirin basinda suzgec
  // bayti (0 = suzgec yok). Bir modul satiri "olcek" kez yinelenir.
  const ham = new Uint8Array(kenarPx * (1 + satirBayt));
  const beyaz = new Uint8Array(1 + satirBayt);
  beyaz.fill(0xff, 1);
  if (kenarPx % 8) beyaz[satirBayt] = (0xff << (8 - (kenarPx % 8))) & 0xff;   // son bayttaki artan bitler 0
  for (let r = 0; r < toplam; r++) {
    const satir = beyaz.slice();
    const mr = r - kenar;
    if (mr >= 0 && mr < n) {
      for (let c = 0; c < n; c++) {
        if (!m[mr][c]) continue;
        const x0 = (c + kenar) * olcek;
        for (let x = x0; x < x0 + olcek; x++) satir[1 + (x >> 3)] &= ~(0x80 >> (x & 7)) & 0xff;
      }
    }
    for (let y = r * olcek; y < (r + 1) * olcek; y++) ham.set(satir, y * (1 + satirBayt));
  }

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, kenarPx);
  dv.setUint32(4, kenarPx);
  ihdr[8] = 1;    // bit derinligi
  ihdr[9] = 0;    // renk turu: gri ton
  ihdr[10] = 0;   // sikistirma: deflate
  ihdr[11] = 0;   // suzgec yontemi
  ihdr[12] = 0;   // gecisli degil

  const parcalar = [parca("IHDR", ihdr), parca("IDAT", await zlib(ham)), parca("IEND", new Uint8Array(0))];
  const png = new Uint8Array(PNG_IMZA.length + parcalar.reduce((t, p) => t + p.length, 0));
  png.set(PNG_IMZA, 0);
  let konum = PNG_IMZA.length;
  for (const p of parcalar) { png.set(p, konum); konum += p.length; }
  return png;
}
