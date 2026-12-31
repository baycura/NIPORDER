import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import { hizliKayit, tutarHesapla, kayitFarki, sikSirasi, genelSikSirasi, dilimSikSirasi, GENEL_BEKLE, GENEL_ARA } from "../src/lib/hizliKayit.js";

const bira = {
  order_id: "o1", product_name: "Bira", final_price: 280,
  kitchen_status: "pending", odenen_adet: 0, is_treat:false, manual_discount:0, variant_name:null,
};
const su = { ...bira, product_name: "Su", final_price: 50 };
const satir = { ...bira, id: "b1", quantity: 5 };

// Yalnızca istek zincirinin kullandığı Supabase işlemleri. Filtreler sunucu
// yanıtı üretilirken uygulanır. Ekran ve sunucu aynı nesneleri paylaşmaz.
function setup(t, items = [], total = tutarHesapla(items)) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const order = { id: "o1", status: "open", total, subtotal: total };
  const server = { orders: [order], order_items: structuredClone(items) };
  const log = [], views = [], errors = [];
  let done = 0, counter = 0;
  const db = {
    from(table) {
      const where = [];
      let op = "select", patch, single = false;
      return {
        insert(p) { op = "insert"; patch = p; return this; },
        update(p) { op = "update"; patch = p; return this; },
        delete() { op = "delete"; return this; },
        select() { return this; },
        single() { single = true; return this; },
        maybeSingle() { single = true; return this; },
        eq(k, v) { where.push(row => row[k] === v); return this; },
        is(k, v) { return this.eq(k, v); },
        in(k, values) { where.push(row => values.includes(row[k])); return this; },
        or(filter) {
          assert.equal(filter, "odenen_adet.is.null,odenen_adet.eq.0");
          where.push(row => row.odenen_adet == null || row.odenen_adet === 0);
          return this;
        },
        async then(resolve, reject) {
          try {
            const key = table + "." + op;
            log.push({ key, patch });
            await db.before?.(key);
            const rows = server[table];
            let hits = rows.filter(row => where.every(match => match(row)));
            if (op === "insert") {
              hits = [{ ...patch, id: "new" + (++counter) }];
              rows.push(...hits);
            }
            if (op === "update") for (const row of hits) Object.assign(row, patch);
            if (op === "delete") server[table] = rows.filter(row => !hits.includes(row));
            await db.after?.(key);
            resolve({ data: structuredClone(single ? hits[0] ?? null : hits), error: null });
          } catch (err) { reject(err); }
        },
      };
    },
  };
  const queue = hizliKayit({
    db, order: structuredClone(order), items: structuredClone(items), delay: 100,
    onView: (rows, amount, focus) => views.push({ rows, amount, focus }),
    onDone: () => done++,
    onError: (error, verified) => errors.push({ error, verified }),
  });
  function pause(key) {
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    db.before = request => {
      if (request !== key) return;
      db.before = null;
      return wait;
    };
    return release;
  }
  return {
    db, queue, order, server, log, views, errors, pause,
    get done() { return done; },
    keys: () => log.map(r => r.key),
    add: (row, n) => queue.change(null, row, n),
    edit: (row, n) => queue.change(row, null, n),
  };
}

test("5 → 4 before the timer inserts four once and immediately shows the corrected price", async t => {
  const s = setup(t);
  assert.ok(s.add(bira, 5));
  assert.ok(s.edit(s.queue.items[0], -1));
  assert.deepEqual(s.views.map(v => v.amount), [1400, 1120]);
  t.mock.timers.tick(99);
  assert.equal(s.log.length, 0);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(s.keys(), ["order_items.insert", "orders.update"]);
  assert.equal(s.log[0].patch.quantity, 4);
  assert.ok(!("id" in s.log[0].patch));
  assert.equal(s.views.at(-1).focus.id, s.server.order_items[0].id);
  assert.deepEqual(s.log[1].patch, { subtotal: 1120, total: 1120 });
  assert.equal(s.done, 1);
});

test("5 → 4 during insert never flashes five again or starts a second writer", async t => {
  const s = setup(t);
  const release = s.pause("order_items.insert");
  s.add(bira, 5);
  const local = s.queue.items[0];
  const pending = s.queue.flush();
  await settle();
  assert.ok(s.edit(local, -1));
  const concurrent = s.queue.flush();
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(s.keys(), ["order_items.insert"]);
  assert.equal(s.done, 0);
  release();
  await Promise.all([pending, concurrent]);
  assert.deepEqual(s.keys(), ["order_items.insert", "order_items.update", "orders.update"]);
  assert.ok(s.views.slice(1).every(v => v.amount === 1120 && v.rows[0].quantity === 4));
  assert.equal(s.server.order_items[0].quantity, 4);
  assert.equal(s.order.total, 1120);
  assert.equal(s.done, 1);
});

test("distinct products share one total even when the second arrives during the first write", async t => {
  const s = setup(t, [], null);
  const release = s.pause("order_items.insert");
  s.add(bira, 4);
  const pending = s.queue.flush();
  await settle();
  s.add(su, 2);
  release();
  await pending;
  assert.deepEqual(s.keys(), ["order_items.insert", "order_items.insert", "orders.update"]);
  assert.deepEqual(s.server.order_items.map(i => [i.product_name, i.quantity]), [["Bira", 4], ["Su", 2]]);
  assert.equal(s.order.total, 1220);
  assert.equal(s.done, 1);
});

test("removing before flush writes nothing", async t => {
  const s = setup(t);
  s.add(bira, 1);
  s.edit(s.queue.items[0], -1);
  await s.queue.flush();
  assert.deepEqual(s.keys(), []);
  assert.equal(s.views.at(-1).focus, null);
  assert.equal(s.done, 1);
});

test("removing during insert deletes the saved row without resurrecting it", async t => {
  const s = setup(t);
  const release = s.pause("order_items.insert");
  s.add(bira, 1);
  const pending = s.queue.flush();
  await settle();
  assert.ok(s.edit(s.queue.items[0], -1));
  release();
  await pending;
  assert.deepEqual(s.keys(), ["order_items.insert", "order_items.delete"]);
  assert.deepEqual(s.server.order_items, []);
  assert.ok(s.views.slice(1).every(v => !v.rows.length && v.amount === 0));
  assert.equal(s.order.total, 0);
  assert.equal(s.done, 1);
});

test("5 → 4 while total is pending resolves the original local id and corrects both totals", async t => {
  const s = setup(t);
  const release = s.pause("orders.update");
  s.add(bira, 5);
  const local = s.queue.items[0];
  const pending = s.queue.flush();
  await settle();
  assert.notEqual(local.id, s.queue.items[0].id);
  assert.ok(s.edit(local, -1));
  assert.equal(s.done, 0);
  release();
  await pending;
  assert.deepEqual(s.keys(), ["order_items.insert", "orders.update", "order_items.update", "orders.update"]);
  assert.equal(s.order.subtotal, 1120);
  assert.equal(s.order.total, 1120);
  assert.equal(s.server.order_items[0].quantity, 4);
  assert.equal(s.done, 1);
});

test("protected lines, wrong order, invalid quantities cannot enter the queue", t => {
  const rows = [
    { kitchen_status: "preparing" }, { odenen_adet: 1 }, { is_treat: true },
    { manual_discount: 10 }, { variant_name: "L" }, { order_id: "other" },
  ].map((patch, id) => ({ ...satir, ...patch, id: String(id) }));
  const s = setup(t, [...rows, satir]);
  for (const row of rows) assert.equal(s.edit(row, -1), false);
  for (const delta of [0, -6, 0.5, NaN, Number.MAX_SAFE_INTEGER]) assert.equal(s.edit(satir, delta), false);
  assert.equal(s.add({ ...bira, order_id: "other" }, 1), false);
  assert.equal(s.views.length, 0);
  assert.equal(s.log.length, 0);
});

for (const change of [{ quantity: 3 }, { final_price: 250 }, { kitchen_status: "ready" }, { odenen_adet: 1 }, { is_treat:true }, { manual_discount:5 }, { variant_name:"L" }]) {
  test("a concurrent change to " + Object.keys(change)[0] + " blocks a stale decrement", async t => {
    const s = setup(t, [satir]);
    s.edit(satir, -1);
    Object.assign(s.server.order_items[0], change);
    await s.queue.flush();
    assert.deepEqual(s.server.order_items, [{ ...satir, ...change }]);
    assert.equal(s.order.total, tutarHesapla(s.server.order_items));
    assert.equal(s.errors.length, 1);
    assert.equal(s.errors[0].verified, true);
    assert.equal(s.done, 0);
    assert.equal(s.queue.stopped, true);
  });
}

test("a concurrent addition is included in reconciliation without repeating either insert", async t => {
  const s = setup(t);
  s.add(bira, 4);
  s.server.order_items.push({ ...su, id: "other", quantity: 1 });
  s.order.total = 50;
  await s.queue.flush();
  assert.equal(s.server.order_items.length, 2);
  assert.equal(s.order.total, 1170);
  assert.equal(s.order.subtotal, 1170);
  assert.equal(s.errors[0].verified, true);
  assert.equal(s.done, 0);
});

test("lost insert response reconciles actual lines and never replays the insert or queued taps", async t => {
  const s = setup(t);
  const lost = new Error("response lost");
  s.db.after = key => { if (key === "order_items.insert") throw lost; };
  s.add(bira, 4);
  s.add(su, 1);
  await s.queue.flush();
  assert.equal(s.add(bira, 1), false);
  await s.queue.flush();
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(s.errors, [{ error: lost, verified: true }]);
  assert.equal(s.done, 0);
  assert.equal(s.keys().filter(k => k === "order_items.insert").length, 1);
  assert.equal(s.order.total, 1120);
  assert.equal(s.server.order_items.length, 1);
});

test("connection loss during recovery leaves the order unverified", async t => {
  const s = setup(t);
  s.db.before = () => { throw new Error("offline"); };
  s.add(bira, 4);
  await s.queue.flush();
  assert.equal(s.errors[0].verified, false);
  assert.equal(s.done, 0);
  assert.equal(s.order.total, 0);
  assert.deepEqual(s.server.order_items, []);
});

test("a closed order total is never overwritten during recovery", async t => {
  const s = setup(t);
  const release = s.pause("orders.update");
  s.add(bira, 4);
  const pending = s.queue.flush();
  await settle();
  Object.assign(s.order, { status: "paid", subtotal: 1300, total: 1300 });
  release();
  await pending;
  assert.equal(s.order.total, 1300);
  assert.equal(s.order.subtotal, 1300);
  assert.equal(s.errors.length, 1);
  assert.equal(s.done, 0);
});

test("numeric strings and decimal prices yield a rounded money total", () => {
  assert.equal(tutarHesapla([{ final_price: "0.10", quantity: "3" }, { final_price: 0.2, quantity: 2 }]), 0.7);
});

test("rejected edits show requested and persisted quantities", () => {
  assert.match(kayitFarki([{...satir,quantity:4}],[satir]),/Bira · 4 istendi, 5 kayıtlı/);
  assert.match(kayitFarki([satir,{...su,quantity:1}],[satir]),/Su · 1 istendi, 0 kayıtlı/);
  assert.match(kayitFarki([], [satir]),/Bira · 0 istendi, 5 kayıtlı/);
  assert.match(kayitFarki([satir], [satir]),/eşleşiyor/);
});
test("opening a ticket while the tables page loads reuses the first request", async () => {
  let count=0;
  const db = {from(){count++;return this},select(){return this},eq(){return this},gte(){return this},
    limit(){return {data:[{product_id:1},{product_id:2},{product_id:2}]}}};
  const a=sikSirasi(db,"staff-a","01");
  assert.equal(a,sikSirasi(db,"staff-a","01"));
  assert.deepEqual(await a,[2,1]);
  assert.equal(count,1);
  await sikSirasi(db,"staff-b","01");
  await sikSirasi(db,"staff-a","02");
  assert.equal(count,3);
});

test("venue-wide ranking: one request per store and day, empty on error", async () => {
  let count=0;
  const db = {rpc(ad,arg){count++;assert.equal(ad,"nip_cok_satanlar");assert.deepEqual(arg,{p_store_id:"m1"});
    return Promise.resolve({data:[{product_id:"a",adet:9},{product_id:null,adet:3},{product_id:"b",adet:2}],error:null});}};
  const a=genelSikSirasi(db,"m1","01"), b=genelSikSirasi(db,"m1","01");
  assert.deepEqual(await a,["a","b"]);
  assert.deepEqual(await b,["a","b"]);
  assert.deepEqual(await genelSikSirasi(db,"m1","01"),["a","b"]);
  assert.equal(count,1,"ayni magaza ve gun icin tek istek");
  assert.deepEqual(await genelSikSirasi(db,"m1","02"),["a","b"]);
  assert.equal(count,2,"yeni is gunu yeniden sorar");
  assert.deepEqual(await genelSikSirasi(db,null,"01"),[]);
  assert.equal(count,2);
  const patlayan={rpc(){throw new Error("ag yok");}};
  assert.deepEqual(await genelSikSirasi(patlayan,"m2","01"),[]);
  const bos={rpc(){count++;return Promise.resolve({data:[],error:null});}};
  assert.deepEqual(await genelSikSirasi(bos,"m3","01"),[]);
  assert.deepEqual(await genelSikSirasi(bos,"m3","01"),[]);
  assert.equal(count,3,"bos sonuc da saklanir (yeni mekan)");
});

test("venue-wide ranking never holds the ticket screen: slow answer gives [] now, the real list later", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let coz, count=0;
  const db = {rpc(){count++;return new Promise(r=>{coz=r;});}};
  const ilk=genelSikSirasi(db,"yavas","01");
  let bitti=false; ilk.then(()=>{bitti=true;});
  await settle();
  assert.equal(bitti,false,"sure dolmadan beklenir");
  t.mock.timers.tick(GENEL_BEKLE);
  assert.deepEqual(await ilk,[],"sure dolunca bos liste: hesap ekrani acilir");
  const ikinci=genelSikSirasi(db,"yavas","01");
  assert.equal(count,1,"suren istek yeniden baslatilmaz");
  coz({data:[{product_id:"x",adet:4}],error:null});
  assert.deepEqual(await ikinci,["x"],"istek bitince bekleyen cagri gercek listeyi alir");
  assert.deepEqual(await genelSikSirasi(db,"yavas","01"),["x"]);
  assert.equal(count,1);
});

test("venue-wide ranking remembers a failure for five minutes, then asks again", async t => {
  t.mock.timers.enable({ apis: ["setTimeout","Date"], now: 1_800_000_000_000 });
  let count=0, fail=true;
  const db = {rpc(){count++;return Promise.resolve(fail ? {data:null,error:{message:"yok"}} : {data:[{product_id:"a",adet:1}],error:null});}};
  assert.deepEqual(await genelSikSirasi(db,"hata","01"),[]);
  assert.deepEqual(await genelSikSirasi(db,"hata","01"),[]);
  assert.deepEqual(await genelSikSirasi(db,"hata","01"),[]);
  assert.equal(count,1,"hata sonrasi her acilista yeniden sorulmaz");
  fail=false;
  t.mock.timers.tick(GENEL_ARA-1);
  assert.deepEqual(await genelSikSirasi(db,"hata","01"),[]);
  assert.equal(count,1);
  t.mock.timers.tick(1);
  assert.deepEqual(await genelSikSirasi(db,"hata","01"),["a"]);
  assert.equal(count,2,"bes dakika sonra yeniden sorar");
});

test("saat dilimi sirasi: dilimin saatleriyle sorulur, dilim basina bir kez; genel sirayla karismaz", async()=>{
  const cagri=[];
  const db={rpc:(ad,arg)=>{cagri.push([ad,arg]);return Promise.resolve({data:ad==="nip_cok_satanlar_dilim"?[{product_id:arg.p_bas===5?"kahve":"bira"},{product_id:null}]:[{product_id:"genel"}]});}};
  const gunduz={bas:5,bit:19}, aksam={bas:19,bit:5};
  assert.deepEqual(await dilimSikSirasi(db,"d1","01",gunduz),["kahve"]);
  assert.deepEqual(await dilimSikSirasi(db,"d1","01",gunduz),["kahve"]);
  assert.deepEqual(await dilimSikSirasi(db,"d1","01",aksam),["bira"]);
  assert.deepEqual(await genelSikSirasi(db,"d1","01"),["genel"]);
  assert.deepEqual(cagri.map(c=>c[0]),["nip_cok_satanlar_dilim","nip_cok_satanlar_dilim","nip_cok_satanlar"]);
  assert.deepEqual(cagri[0][1],{p_store_id:"d1",p_bas:5,p_bit:19});
  assert.deepEqual(cagri[1][1],{p_store_id:"d1",p_bas:19,p_bit:5});
  assert.deepEqual(await dilimSikSirasi(db,null,"01",gunduz),[]);
  assert.deepEqual(await dilimSikSirasi(db,"d1","01",null),[]);
  assert.equal(cagri.length,3);
});

test("saat dilimi sirasi: fonksiyon yoksa bos doner, hesap ekrani acilir; hata hatirlanir",async()=>{
  let n=0;
  const db={rpc:()=>{n++;return Promise.resolve({data:null,error:{message:"function does not exist"}});}};
  assert.deepEqual(await dilimSikSirasi(db,"d2","01",{bas:5,bit:19}),[]);
  assert.deepEqual(await dilimSikSirasi(db,"d2","01",{bas:5,bit:19}),[]);
  assert.equal(n,1);
});
