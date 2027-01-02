import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for(const width of [375,1440]) test('private direct links and keyboard receipt '+width,async({page,baseURL})=>{
  if(!baseURL || new URL(baseURL).hostname!=='127.0.0.1') throw Error('Loopback only');
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const r=route.request(), u=new URL(r.url());
    if (u.origin!==new URL(baseURL).origin || r.method()!=='GET' || u.pathname.startsWith('/api/') ||
        ['xhr','fetch','media'].includes(r.resourceType())) {
      errors.push(u.pathname);return route.abort();
    }
    return route.continue();
  });
  await page.setViewportSize({width,height:width===375?812:960});
  await page.emulateMedia({reducedMotion:'reduce'});
  const key=async name=>page.getByRole('button',{name,exact:true}).press('Enter');
  const verify=async()=>{
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth,document.getAnimations().length,
      localStorage.length,sessionStorage.length,document.cookie])).toEqual([width,0,0,0,'']);
    const result=await new AxeBuilder({page}).analyze();
    expect(result.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id)).toEqual([]);
  };
  const shot=async name=>{
    if(process.env.WAO_SHOTS)await page.screenshot({path:process.env.WAO_SHOTS+'/'+name+'-'+width+'.png',fullPage:true});
  };
  await page.goto('/#/');
  await expect(page.locator('.lw-pick')).toBeVisible();
  await shot('home');
  await page.getByRole('link',{name:'Civic · Park permit'}).press('Enter');
  await expect(page.locator('#gf-title')).toBeFocused();
  await expect(page).toHaveURL(/#\/practice\/civic$/);
  await verify();
  await shot('mission');
  for(const [name,answer] of [['civic','1 hour over'],['community','2 booths over'],['individual','14 seconds over']]){
    await page.goto('/#/practice/'+name);
    await page.reload();
    await expect(page.locator('#gf-title')).toBeFocused();
    await expect(page.getByRole('button',{name:'No gap'})).toHaveCount(0);
    await key('Inspect source B');
    await expect(page.getByRole('button',{name:'Inspect source A'})).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button',{name:'No gap'})).toBeFocused();
    await expect(page.getByRole('button',{name:answer})).toBeVisible();
    if(name==='community') await shot('evidence');
    await key(name==='civic'?'No gap':answer);
    await expect(page.locator('#lw-turn')).toBeFocused();
    await key('Run separate check');
    if(name==='civic'){
      await expect(page.locator('#lw-turn')).toContainText('missed a conflict');
      await expect(page.getByText('Propose a next step')).toHaveCount(0);
      await key('Correct the draft');
      await key('Run separate check');
    }
    await key('Propose a next step');
    await expect(page.locator('.gf-slip')).toHaveCount(0);
    const held=name==='community';
    await key(held?'Hold for evidence':'Accept in practice');
    const slip=page.locator('.gf-slip');
    await expect(slip.locator('#gf-result')).toBeFocused();
    await expect(slip).toContainText(held?'On hold':'Walkthrough complete');
    await expect(slip).toContainText('Mock reputation: +'+(held?0:1));
    await expect(slip).toContainText('Real change: 0');
    await expect(page.getByText('Accept in practice')).toHaveCount(0);
    await slip.locator('summary').press('Enter');
    await key('Compare with this run');
    await expect(slip).toContainText('Exact match');
    await verify();
    await shot(name+'-receipt');
    await key('Start fresh');
    await expect(page.locator('#gf-title')).toBeFocused();
    await expect(slip).toHaveCount(0);
    await expect(page.getByText('0 of 2 inspected')).toBeVisible();
  }
  await page.goto('/#/practice/civic?status=accepted');
  await expect(page.getByText('0 of 2 inspected')).toBeVisible();
  await page.goto('/#/practice/civic/accept');
  await expect(page.getByRole('heading',{name:'This page does not exist.'})).toBeVisible();
  await expect(page.locator('.gf')).toHaveCount(0);
  expect(errors).toEqual([]);
});
