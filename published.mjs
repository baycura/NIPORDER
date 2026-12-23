import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try {
  for(const [width,height] of [[360,740],[768,1024]]){
    const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',locale:'tr-TR'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.name));
    await page.goto("https://order.notinparis.me/today",{waitUntil:'domcontentloaded',timeout:30000});
    await page.locator('input[type=email]').waitFor({state:'visible',timeout:18000});
    await page.locator('input[type=password]').waitFor({state:'visible'});
    assert.equal(new URL(page.url()).pathname,'/login');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const scripts=await page.locator("script[type='module'][src]").evaluateAll(els=>els.map(s=>s.src));
    const appScript=scripts.find(s=>new URL(s).origin===locationUrl() && /\/assets\/index-/.test(s));
    function locationUrl(){return 'https://order.notinparis.me'}
    assert(appScript);
    const response=await page.request.get(appScript);
    assert(response.ok());
    const code=await response.text();
    assert(code.includes("nip_service_week") && code.includes('expense_reimbursements') && code.includes("service-tasks-") && code.includes("op-onay"));
    assert.deepEqual(errors,[]);
    console.log("PASS published bundle and login",width,height,new URL(appScript).pathname);
    await page.close();
  }
} finally { await browser.close() }
