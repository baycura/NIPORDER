import {build} from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);

const adapter=path.resolve("check-fixture.js");
const result=await build({
  define:{"import.meta.env.VITE_SUPABASE_URL":JSON.stringify("https://offline.invalid"),"import.meta.env.VITE_SUPABASE_ANON_KEY":JSON.stringify("offline-fixture")},configFile:false, mode:"test", logLevel:"error",
  plugins:[{name:"test-adapter",enforce:"pre",resolveId(id){
    return /\/(contexts\/AuthContext\.jsx|lib\/supabase\.js)$/.test(id)?adapter:null;
  }},react()],
  build:{write:false,minify:false,rollupOptions:{input:path.resolve("check-entry.jsx"),output:{inlineDynamicImports:true}}}
});
const files=result.output;
const script=files.find(f=>f.type==="chunk"&&f.isEntry).code;
const css=files.filter(f=>f.fileName.endsWith(".css")).map(f=>f.source).join("\n");
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:360,height:780},locale:"tr-TR",timezoneId:"Europe/Istanbul"});
  page.setDefaultTimeout(7000);
  const exceptions=[];
  page.on("console",msg=>{if(msg.type()==="error" && !/net::ERR_FAILED|offline.invalid/.test(msg.text())) console.log("client",msg.text().slice(0,100))});
  page.on("pageerror",e=>{console.error(e.message.slice(0,160));exceptions.push(e.message)});
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());
    if(u.hostname!=="test.invalid")return route.abort();
    if(u.pathname==="/bundle.js")return route.fulfill({contentType:"text/javascript",body:script});
    if(u.pathname==="/style.css")return route.fulfill({contentType:"text/css",body:css});
    return route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>'});
  });
  const go=async p=>{console.log(page.viewportSize(),p);await page.goto("https://test.invalid"+p);};
  const show=async sel=>{try { await page.locator(sel).first().waitFor({state:"visible"}) }catch(err){console.error((await page.locator("body").innerText()).slice(0,400));throw err}};
  const fits=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const sizes=[[320,640],[390,844],[768,1024],[1024,768]];
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    await go("/today");await show(".nip-roster");await show(".st-task");
    await fits();
    assert.equal(await page.locator(".st-task").count(),2);
    assert((await page.locator(".st-task").first().innerText()).includes("Sana atandı"));
    assert((await page.locator(".st-task").nth(1).boundingBox()).y < height-76);
    assert((await page.locator(".nip-roster summary").boundingBox()).height<=58);
    assert.equal(await page.locator("nav a").count(),3);
    assert.equal(await page.locator("nav a[href='/reports']").count(),0);
    await page.locator(".st-task").first().click();
    await page.getByRole("button",{name:"Geri al",exact:true}).click();
    await show(".st-more");
    await page.locator(".nip-roster summary").click();
    await show(".nip-week");
    await go("/payment?order=ticket");await show(".op-onay");
    await page.locator(".op-panel").getByRole("button",{name:"Hesaba yaz",exact:true}).click();
    assert(await page.locator(".op-onay").isDisabled());
    for(const btn of ["Hesaba yaz","Nakit","Kart"]){
      await page.locator(".op-panel").getByRole("button",{name:btn,exact:true}).click();
      const rect=await page.locator(".op-onay").boundingBox();
      assert(rect.height>=40 && rect.y+rect.height<=height+1 && rect.y>=0);
    }
  }
  await go("/reports");await show(".nip-sekmeler");
  assert(new URL(page.url()).pathname==="/tables");
  await go("/reports?adminTest=1");await show(".nip-r-card strong");
  await page.locator(".nip-r-tabs button").nth(1).click();await show(".nip-r-card strong");
  await page.locator(".nip-r-period button").nth(1).click();await show(".nip-r-card strong");
  await fits();
  for(const [width,height] of [[360,740],[768,1024]]) {
    await page.setViewportSize({width,height});
    await go("/tables");
    await show(".nip-sekmeler");await fits();
    await page.getByRole("button",{name:/^Boş/}).first().click();
    await go("/orders/ticket?ekle=1");
    await show(".hs");
    await page.getByRole("button",{name:"Diğer işlemler"}).click();
    await page.getByRole("button",{name:"Klasik ürün listesi"}).click();
    await page.getByRole("button",{name:"Hızlı görünüme dön"}).click();
    await show(".hs");
    await go("/cash-count?mode=handoff&receiver=Evening");
    await page.getByText(/görev hâlâ açık/).first().waitFor({state:"visible"});
    await page.getByText(/Teslim alan/).first().waitFor({state:"visible"});
    assert.equal(await page.locator("select").first().inputValue(),"test-2");await fits();
    await go("/cash-count?mode=closing");
    await page.getByText(/görev hâlâ açık/).first().waitFor({state:"visible"});
    await page.getByRole("heading",{name:"Kasa kapanışı",exact:true}).first().waitFor({state:"visible"});await fits();
    await go("/expenses?new=1");
    await page.getByText(/Kendi cebimden/).first().waitFor({state:"visible"});
    assert.equal(await page.getByText(/İşletme hesabı/).count()>=1,true);
    await fits();
    await go("/tasks?adminTest=1");
    await page.getByRole("button",{name:/Görev ata/}).first().click();
    await page.getByLabel("Görev adı").waitFor({state:"visible"});
    await page.getByLabel("Görev adı").fill("Test");await fits();
    await go("/reports?adminTest=1");await show(".nip-r-card strong");
    await page.locator(".nip-r-tabs button").nth(1).click();await show(".nip-r-card strong");
    await page.locator(".nip-r-period button").nth(1).click();await show(".nip-r-card strong");
    await page.getByRole("link",{name:/Ürünler ve fişler/}).click();await page.getByText("Test soda",{exact:true}).first().waitFor({state:"visible"});
    await fits();
  }
  assert.deepEqual(exceptions,[]);
  console.log("PASS staff and admin screens, 320, 360, 390, 768, 1024");
} finally { await browser.close() }
