// Browser smoke test of the built app. CI installs Playwright in an isolated temp directory.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
const require = createRequire(path.join(process.env.ASEH_PLAYWRIGHT_DIR, 'package.json'));
const { chromium } = require('playwright');
const server = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: 'inherit' });
let browser;
try {
  for (let i=0; i<60; i++) {
    try { if ((await fetch('http://127.0.0.1:4173')).ok) break; } catch {}
    if(i===59) throw Error('Preview server did not start');
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  browser = await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader']});
  const page = await browser.newPage({viewport:{width:360,height:640},isMobile:true,hasTouch:true});
  await page.addInitScript(() => localStorage.setItem('asc-universe-mode-v1','text'));
  page.on('pageerror', error => console.error('PAGE ERROR', error.stack || error.message));
  page.on('requestfailed', request => console.error('REQUEST FAILED', request.url(), request.failure()));
  page.on('response', response => { if (response.url().includes('127.0.0.1') && response.status() >= 400) console.error('HTTP',response.status(),response.url()); });
  await page.goto('http://127.0.0.1:4173', {waitUntil:'domcontentloaded'});
  const input = page.getByRole('textbox',{name:'Natural language search across the scientific universe'});
  try { await input.waitFor({timeout:25000}); }
  catch (error) { console.error('BODY', (await page.locator('body').innerText()).slice(0,2000)); throw error; }
  const search = page.getByRole('button',{name:'Search',exact:true});
  const visibleInViewport = async (label) => {
    for (const control of [input,search]) {
      const rect = await control.boundingBox();
      const v = page.viewportSize();
      assert(rect && rect.x>=0 && rect.y>=0 && rect.x+rect.width<=v.width+1 && rect.y+rect.height<=v.height+1,
        label+': search control outside viewport: '+JSON.stringify(rect));
    }
  };
  await visibleInViewport('mobile initial');
  await page.getByRole('button',{name:/Dataset ·/}).click();
  await page.getByRole('combobox',{name:'International project batch'}).waitFor();
  await visibleInViewport('dataset expanded');
  await page.getByRole('button',{name:'Controls & Layers'}).click();
  await visibleInViewport('dataset and layers expanded');
  await page.getByRole('button',{name:'Toggle suggested queries'}).click();
  await visibleInViewport('suggested queries expanded');
  await input.fill('archeology');
  await search.click();
  await page.getByText(/\b[\d,]+ matches?\b/).first().waitFor({timeout:30000});
  assert(await page.getByText(/66 projects.*in loaded data/).count() > 0, 'Archaeology project count should be visible');
  await visibleInViewport('active search');
  await input.fill('anthropologists');
  await search.click();
  await page.getByText(/43 scientists.*in loaded data/).first().waitFor({timeout:30000});
  await page.getByText('Linked research, not verified professional titles').waitFor();
  await visibleInViewport('researcher search');
  await input.fill('biologists');
  await search.click();
  await page.getByText(/797 scientists.*in loaded data/).first().waitFor({timeout:30000});
  await visibleInViewport('biology researcher search');
  await page.getByRole('button',{name:'AI: Off',exact:true}).click();
  await input.fill('human origins evolutionary cooperation');
  await search.click();
  try { await page.getByText('AI + keywords · loaded data',{exact:true}).waitFor({timeout:90000}); }
  catch (error) { console.error('AI BODY', (await page.locator('body').innerText()).slice(0,2500)); throw error; }
  await visibleInViewport('semantic search');
  await page.getByRole('button',{name:'AI: On',exact:true}).click();

  await page.setViewportSize({width:390,height:500});
  await visibleInViewport('short mobile viewport');
  await page.getByRole('button',{name:/^2D/}).click();
  await visibleInViewport('2D view');
  const threeD=page.getByRole('button',{name:/^3D/});
  if(await threeD.isEnabled()){
    await threeD.click();
    await visibleInViewport('3D view');
  }
  console.log('Mobile search visible and functional on 360×640 and 390×500 viewports; dataset, layers and queries exercised.');
} finally {
  await browser?.close();
  server.kill();
}
