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
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
    for(const tab of ['workout','calisthenics','knee','calories','setup','history']) {
      await page.locator('#nav-'+tab).click();
      assert.equal(await page.locator('#view-'+tab).isVisible(),true);
    }
    await page.locator('#nav-workout').click();
    await page.getByRole('button',{name:'Workout starten',exact:true}).click();
    await page.locator('.chk').first().click();
    await page.getByRole('button',{name:'Beenden & Speichern'}).click();
    assert.equal(await page.evaluate(()=>state.history.length),1);
    // Browser-native XML parsing, multi-activity TCX, per-lap totals and dedup.
    const tcx='<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running"><Id>2026-12-29T10:00:00Z</Id><Lap><Calories>200</Calories></Lap><Lap><Calories>10</Calories></Lap></Activity><Activity Sport="Cycling"><Id>2026-12-28T11:00:00Z</Id><Lap><Calories>90</Calories></Lap></Activity></Activities></TrainingCenterDatabase>';
    await page.locator('#nav-calories').click();
    await page.locator('#view-calories input[type=file]').setInputFiles({name:'training.tcx',mimeType:'application/xml',buffer:Buffer.from(tcx)});
    await page.waitForFunction(()=>Object.values(state.burned).flat().filter(b=>b.importKey).length===2);
    assert.deepEqual(await page.evaluate(()=>Object.values(state.burned).flat().filter(b=>b.importKey).map(b=>b.kcal).sort((a,b)=>a-b)),[90,210]);
    await page.locator('#view-calories input[type=file]').setInputFiles({name:'training.tcx',mimeType:'application/xml',buffer:Buffer.from(tcx)});
    await page.waitForFunction(()=>document.querySelector('#view-calories input[type=file]').value==='');
    assert.equal(await page.evaluate(()=>Object.values(state.burned).flat().filter(b=>b.importKey).length),2);
    // Same deployed shell and existing localStorage survive offline reload.
    await context.setOffline(true);
    await page.reload();
    assert.equal(await page.evaluate(()=>APP_VERSION),'v6.1');
    assert.equal(await page.evaluate(()=>state.history.length),1);
    assert.equal(await page.locator('#nav-history').isVisible(),true);
    assert.deepEqual(errors,[]);
    console.log('PASS: mobile viewport, six tabs, workout, TCX import/dedup, offline reload and retained data.');
  } finally {if(browser) await browser.close();await new Promise(r=>server.close(r));}
})().catch(err=>{console.error(err);process.exitCode=1;});
