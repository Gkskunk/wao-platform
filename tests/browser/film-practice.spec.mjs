import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for(const width of [375,1440]) test('guest cooperation and real navigation '+width,async({page,baseURL})=>{
  if(!baseURL || new URL(baseURL).hostname!=='127.0.0.1') throw Error('Loopback only');
  const errors=[];
  let practice=true;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url());
    if(u.origin!==new URL(baseURL).origin || req.method()!=='GET' ||
      u.pathname.startsWith('/api/team') || (practice && (u.pathname.startsWith('/api/') || ['fetch','xhr','media'].includes(req.resourceType())))){
      errors.push(u.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.setViewportSize({width,height:850});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/#/');
  const panel=page.locator('.lw-practice');
  const press=async name=>{
    await page.getByRole('button',{name,exact:true}).press('Enter');
    await expect(page.locator('#lw-turn')).toBeFocused();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.getAnimations().length===0)).toBe(true);
  };
  await press('Try a team handoff');
  await expect(panel).toContainText('FILM-01/v1');
  await press('Report no gap');
  await press('Run separate check');
  await expect(panel).toContainText('missed a conflict');
  await expect(panel.getByText('Propose a next step')).toHaveCount(0);
  await press('Correct the draft');
  await press('Run separate check');
  await press('Propose a next step');
  await expect(panel).toContainText('Human decision pending');
  await press('Hold for evidence');
  await expect(panel).toContainText('Reputation: unchanged');
  await panel.getByText('Leave practice').press('Enter');
  await expect(page.getByText('Practice with City')).toBeFocused();
  await press('Practice with City');
  await press('Flag a gap');
  await press('Run separate check');
  await press('Propose a next step');
  await press('Accept in practice');
  await press('Pass the curfew to Transit');
  await expect(panel).toContainText('City → Transit · Mock FILM-01/v1');
  await press('Flag a gap');
  await press('Run separate check');
  await press('Propose a next step');
  await expect(panel).toContainText('seven minutes before curfew');
  await press('Accept in practice');
  await panel.locator('summary').press('Enter');
  await expect(panel).toContainText('author +1 reputation once');
  await panel.getByText('Leave practice').press('Enter');
  await expect(page.getByText('Practice with Think tank')).toBeFocused();
  await page.getByRole('button',{name:'Read all in text view'}).press('Space');
  for(const name of ['Chamber','Business','Entertainment','Think tank']){
    await press('Practice with '+name);
    await expect(panel).toContainText('Mock project / '+name);
    await expect(panel).not.toContainText('Receipt:');
    await press('Flag a gap');
    await press('Run separate check');
    await press('Propose a next step');
    await press('Accept in practice');
  }
  await expect(panel).toContainText('7 minutes');
  await expect(panel).toContainText('20:53');
  const report=await new AxeBuilder({page}).analyze();
  expect(report.violations.filter(v=>['critical','serious'].includes(v.impact)).map(v=>v.id)).toEqual([]);
  if(process.env.WAO_SHOTS) await panel.screenshot({path:process.env.WAO_SHOTS+'/handoff-'+width+'.png'});
  expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie])).toEqual([0,0,'']);
  expect(errors).toEqual([]);
  practice=false;
  await panel.getByText('Find an intention').press('Enter');
  await expect(page).toHaveURL(/#\/net\/intentions$/);
  await expect(page.locator('.lw')).toHaveCount(0);
  await expect(page.locator('main')).toContainText('Game of Intentions');
  await page.locator('a.brand').press('Enter');
  await expect(page.locator('.lw')).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect(errors).toEqual([]);
});
