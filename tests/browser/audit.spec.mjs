import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const width of [360,1280]) {
  test.describe(`audit route coverage at ${width}px`, () => {
    let sandbox, person, workspace, sandboxOwner;
    test.beforeAll(async ({request}) => {
      sandbox = 'pw-'+width+'-'+Date.now();
      sandboxOwner = crypto.randomUUID()+crypto.randomUUID();
      const headers={'X-WAO-Sandbox':sandbox,'X-WAO-Sandbox-Owner':sandboxOwner,'Content-Type':'application/json'};
      const i=await request.post('/api/net/identity',{headers,data:{name:'Browser fixture '+width,domain:'technical'}});
      expect(i.status(),await i.text()).toBe(201);person=await i.json();
      const w=await request.post('/api/workspaces',{headers,data:{name:'Browser fixture workspace',description:'A fictional workspace for isolated browser testing and no real business data.'}});
      expect(w.status(),await w.text()).toBe(201);workspace=await w.json();
      const g=await request.post('/api/workspaces/'+workspace.id+'/generate',{headers:{...headers,Authorization:'Bearer '+workspace.key},data:{}});
      expect(g.ok(),await g.text()).toBeTruthy();
    });
    test.beforeEach(async ({page}) => {
      await page.setViewportSize({width,height:900});
      await page.addInitScript(({person,workspace,sandbox,sandboxOwner})=>{
        localStorage.setItem('wao-net-identity',JSON.stringify({...person,name:'Browser fixture'}));
        localStorage.setItem('wao-workspaces',JSON.stringify([{...workspace,backedUp:true}]));
        localStorage.setItem('wao-sandbox-owner:'+sandbox,sandboxOwner);
      },{person,workspace,sandbox,sandboxOwner});
    });
    const routes=['/','/start','/connect','/team','/net','/net/agents','/net/agents/a_sentinel','/net/arena','/net/arena/t-wao101','/net/market','/net/gov','/net/apps','/does-not-exist','/w/does-not-exist','/net/does-not-exist','/w/{id}','/w/{id}/agents','/w/{id}/brief','/w/{id}/knowledge','/w/{id}/connect','/w/{id}/share','/w/{id}/settings'];
    for(const route of routes) test(`route ${route} has a readable title and no serious/critical axe findings`,async({page})=>{
      const teamCalls=[];page.on('request',r=>{if(new URL(r.url()).pathname==='/api/team/state')teamCalls.push(r.url());});
      await page.goto('/?sandbox='+sandbox+'#'+route.replace('{id}',workspace.id));
      await expect(page.getByRole('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveTitle(/WAO/);
      await expect(page.getByRole('main')).not.toContainText('Loading network…');
      if(route!=='/team')expect(teamCalls).toEqual([]);
      if(route.includes('does-not-exist'))await expect(page.getByRole('heading',{name:/does not exist|not found/i})).toBeVisible();
      const audit=await new AxeBuilder({page}).analyze();
      const violations=audit.violations.filter(v=>['serious','critical'].includes(v.impact));
      expect(violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
    });
  });
}

test.describe('P0 interactions',()=>{
  for(const width of [360,600,768,1280])test(`network navigation remains visible at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:850});await page.goto('/?sandbox=nav-'+width+'#/net');
    const nav=page.getByRole('navigation',{name:'Network',exact:true});
    await expect(nav).toBeVisible();
    for(const name of ['Wisdom Marketplace','Governance','App Registry'])await expect(nav.getByRole('link',{name})).toBeVisible();
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    expect(overflow).toBe(false);
  });
  test('empty identity form shows an accessible blocking error',async({page})=>{
    await page.goto('/?sandbox=identity-validation#/net');
    await page.locator('[data-action="open-identity"]').click();
    await page.locator('[data-action="create-identity"]').click();
    await expect(page.getByRole('alert')).toContainText(/name|display/i);
  });
  test('invalid receipt shows a visible validation error',async({page})=>{
    await page.goto('/?sandbox=receipt-validation#/connect');
    await page.getByLabel('Receipt ID').fill('not-a-uuid');
    await page.getByRole('button',{name:'Check status',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText(/UUID|receipt/i);
  });
});
