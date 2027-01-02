import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {existsSync} from 'node:fs';

const ready=process.env.WAO_CIVIC_OFF!=='1' &&
  (process.env.WAO_REQUIRE_CIVIC==='1'||existsSync('.wao-preview/civic-004.json'));
const pilots=[
  ['Los Angeles','la','us:place:0644000','housing.lacity.gov',1],
  ['Glendale','glendale','us:place:0630000','www.glendaleca.gov',0],
  ['Burbank','burbank','us:place:0608954','www.burbankca.gov',1],
  ['Hollywood Chamber','hollywood','us:ca:chamber:hollywood-chamber-of-commerce-ca','business.hollywoodchamber.net',0]
];
for(const width of [375,1440])test('local civic '+(ready?'package':'fallback')+' '+width,async({page,baseURL})=>{
  if(!baseURL || new URL(baseURL).hostname!=='127.0.0.1') throw Error('Loopback only');
  const problems=[];
  page.on('pageerror',e=>problems.push(e.message));
  await page.route('**/*',route=>{
    const r=route.request(),url=new URL(r.url());
    if(url.origin!==new URL(baseURL).origin || r.method()!=='GET' || url.pathname.startsWith('/api/') ||
      ['xhr','fetch','media'].includes(r.resourceType())){
      problems.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.setViewportSize({width,height:width===375?812:960});
  await page.emulateMedia({reducedMotion:'reduce'});
  const check=async()=>{
    expect(problems).toEqual([]);
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth,document.getAnimations().length,
      localStorage.length,sessionStorage.length,document.cookie])).toEqual([width,0,0,0,'']);
    const a=await new AxeBuilder({page}).analyze();
    expect(a.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id)).toEqual([]);
  };
  const shot=async name=>{
    if(process.env.WAO_SHOTS)await page.screenshot({path:process.env.WAO_SHOTS+'/pilot-'+name+'-'+width+'.png',fullPage:true});
  };
  await page.goto('/#/');
  const entry=page.getByRole('region',{name:'Local civic evidence'});
  await expect(entry).toBeVisible();
  if(!ready){
    await expect(entry).toContainText('Civic evidence unavailable');
    await expect(entry.locator('a[href^="/__civic/"]')).toHaveCount(0);
    await check();
    await shot('unavailable');
    await entry.getByText('Use fictional practice').press('Enter');
    await expect(page.locator('#gf-title')).toBeFocused();
    expect((await page.goto('/__civic/la.html')).status()).toBe(503);
    await page.getByText('Return to onboarding demo').press('Enter');
    await expect(page.locator('#gf-title')).toBeFocused();
    expect(problems).toEqual([]);
    return;
  }
  await expect(entry.locator('a')).toHaveCount(4);
  await check();
  await shot('home');
  for(const [name,key,id,host,good] of pilots){
    await entry.getByRole('link',{name}).press('Enter');
    await expect(page).toHaveURL(baseURL.replace(/\/$/,'')+'/__civic/'+key+'.html');
    await expect(page.locator('footer')).toContainText(id);
    await expect(page.locator('#evidence')).toContainText(host);
    await expect(page.locator('#evidence')).toContainText('Still unknown');
    await expect(page.locator('#task')).toContainText('2027-01-01');
    await expect(page.locator('nav [aria-current]')).toHaveText(name);
    expect(await page.locator('a').evaluateAll(a=>a.every(x=>x.origin===location.origin))).toBe(true);
    await page.getByText('Try the evidence task').press('Enter');
    await page.getByText('Review a finding').press('Enter');
    const answers=page.locator('#review details');
    await answers.nth(1-good).locator('summary').press('Space');
    await expect(answers.nth(1-good).locator('p')).toBeVisible();
    await expect(answers.nth(1-good)).toContainText('Hold.');
    await answers.nth(good).locator('summary').press('Enter');
    await expect(answers.nth(good).locator('p')).toBeVisible();
    await expect(answers.nth(good)).toContainText('Supported next step');
    await check();
    await shot(key);
    await page.locator('#review').getByText('Return to onboarding demo').press('Enter');
    await expect(page.locator('#gf-title')).toBeFocused();
    await expect(page.getByText('0 of 2 inspected')).toBeVisible();
    await expect(entry).toBeVisible();
  }
  expect((await page.goto('/__civic/other.html')).status()).toBe(404);
  expect(problems).toEqual([]);
});
