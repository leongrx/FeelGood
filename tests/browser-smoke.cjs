// Optional integration test: npm install --no-save playwright; Chromium installed.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
(async () => {
  const root = path.resolve(__dirname, '..');
  const server = http.createServer(async (req,res) => {
    const file = new URL(req.url,'http://localhost').pathname.replace(/^\/FeelGood\//,'') || 'index.html';
    if (!['index.html','app.js','style.css','manifest.json','sw.js'].includes(file)) {res.writeHead(404).end();return;}
    const mime = {'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json'}[path.extname(file)];
    try {res.writeHead(200,{'Content-Type':mime});res.end(await fs.readFile(path.join(root,file)));} catch {res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
    const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:'Europe/Berlin'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('dialog',d=>d.accept());
    const url = 'http://127.0.0.1:'+server.address().port+'/FeelGood/';
    await page.goto(url);
    await page.locator('#nav-setup').click();
    for (const width of [320,390,768]) {
      await page.setViewportSize({width,height:844});
      for (const mode of ['studio','swiss','sport']) {
        await page.locator('#design-'+mode).check();
        for (const tab of ['habits','workout','history','calisthenics','setup']) {
          await page.locator('#nav-'+tab).click();
          assert.equal(await page.evaluate(()=>document.documentElement.dataset.design),mode);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true,mode+' '+width+' '+tab);
        }
      }
    }
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
    for(const tab of ['workout','calisthenics','habits','setup','history']) {
      await page.locator('#nav-'+tab).click();
      assert.equal(await page.locator('#view-'+tab).isVisible(),true);
    }
    await page.locator('#nav-workout').click();
    await page.getByRole('button',{name:'Workout starten',exact:true}).click();
    await page.locator('.chk').first().click();
    await page.getByRole('button',{name:'Beenden & Speichern'}).click();
    assert.equal(await page.evaluate(()=>state.history.length),1);
    await page.locator('#nav-habits').click();
    await page.locator('#amount-0').fill('30');
    await page.locator('.log').first().click();
    await page.locator('#amount-0').fill('45');
    await page.locator('.log').first().click();
    assert.equal(await page.evaluate(()=>state.habits[0].days[todayKey()]),2);
    // Same deployed shell and existing localStorage survive offline reload.
    await context.setOffline(true);
    await page.reload();
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.design),'sport');
    assert.equal(await page.evaluate(()=>APP_VERSION),'v7.1');
    assert.equal(await page.evaluate(()=>state.history.length),1);
    assert.equal(await page.evaluate(()=>state.habits[0].days[todayKey()]),2);
    assert.equal(await page.locator('#nav-history').isVisible(),true);
    assert.deepEqual(errors,[]);
    console.log('PASS: mobile viewport, five tabs, workout, routines, offline reload and retained data.');
  } finally {if(browser) await browser.close();await new Promise(r=>server.close(r));}
})().catch(err=>{console.error(err);process.exitCode=1;});
