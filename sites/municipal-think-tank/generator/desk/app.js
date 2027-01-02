const $ = id => document.getElementById(id);
function node(tag,text,cls) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function line(label,value) {
  const p = node('p');
  p.append(node('strong',label+': '),value);
  return p;
}
const regions=snapshot.regional;
const places={...snapshot.places,...regions?.places};
const records=[...snapshot.records,...(regions?.records||[])];
if(regions) {
  const link=node('a','Regional source snapshot');
  link.href='regional.json';
  $('regional-status').append(link,' · Public resource exercises only. No current availability inferred.');
} else $('regional-status').textContent='HOLD · Regional evidence unavailable. No live lookup.';
const rules = CivicRules;
const games = new Map();

function game(r) {
  const panel = node('details');
  panel.append(node('summary','WAO game · Review this task'),
    node('p','Synthetic roles only. The researcher drafts, a separate checker flags gaps and a mock human decides on the note. No real approval, reputation or external action.'));
  const actions = node('div',null,'actions'), log = node('ol'), status = node('p');
  status.setAttribute('role','status');
  const chain = games.get(r.id) || [];
  games.set(r.id,chain);
  const buttons = rules.roles.map((role,i) => {
    const btn = node('button',['Draft note','Check gaps','Mock human approval'][i]);
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const receipt = await rules.step(r,chain,role);
        chain.push(receipt);
        refresh();
        (buttons[chain.length] || status).focus();
      } catch {
        status.textContent = 'Receipt unavailable. Stop here and use a local secure browser.';
      }
    };
    actions.append(btn);
    return btn;
  });
  status.tabIndex = -1;
  const audit = node('details'), raw = node('code');
  audit.append(node('summary','Receipt JSON'),raw);
  function refresh() {
    raw.textContent = JSON.stringify(chain);
    buttons.forEach((b,i) => b.disabled = i !== chain.length);
    log.replaceChildren(...chain.map((entry,i) => {
      const li = node('li',entry.actor+' · '+entry.result+' · '+[r.task,r.unknown,'Source holds remain in force.'][i]);
      li.append(node('p','SHA-256 '+entry.digest,'meta'));
      return li;
    }));
    status.textContent = ['Waiting for a draft.','Independent checker role required.','Human gate pending.','Simulation complete. Real approval still required.'][chain.length];
  }
  const verify = node('button','Verify receipts');
  verify.onclick = async () => {
    status.textContent = (await rules.verify(r,chain)) ?
      'Chain matches this record. Integrity only, not proof of identity or approval.' : 'No valid chain.';
  };
  refresh();
  panel.append(actions,log,status,verify,audit);
  return panel;
}

function card(r) {
  const place = places[r.place], article = node('article'), flags = rules.holds(r);
  article.id = r.id;
  const meta = node('div',null,'meta');
  meta.append(node('span',flags.length ? 'Hold · '+flags.join(' / ') : 'Research only','mark'),
    place.name+' · '+r.kind+' · '+r.day+' · '+(r.dateKind||((r.time || 'Time not posted')+' · '+(r.zone === 'unconfirmed' ? 'Zone unconfirmed' : 'Pacific'))));
  const grid = node('div',null,'grid'), evidence = node('div'), task = node('div');
  evidence.append(line('Qualification',r.qualification),line('Constraint',r.constraint));
  if (r.conflict) evidence.append(line('Conflict',r.conflict));
  task.append(line('Open question',r.question),line('Evidence gap',r.unknown),line('Suggested task',r.task));
  grid.append(evidence,task);
  const source = node('a',new URL(r.source).hostname+' · checked '+r.checked);
  source.href = r.source;
  source.rel = 'noreferrer';
  article.append(meta,node('h3',r.title),node('p',r.fact),grid,source,game(r));
  return article;
}
for (const [key,p] of Object.entries(places)) $('place').add(new Option(p.name,key));
const initial = new URLSearchParams(location.search).get('place');
const regionalMissing=!regions && ['oxnard','duluth','santa-fe'].includes(initial);
if (Object.hasOwn(places,initial)) $('place').value = initial;
const reasons = [...new Set(records.flatMap(r => rules.holds(r)))];
for (const reason of reasons) $('reason').add(new Option(reason,reason));
const fields = ['query','place','kind','reason'];
function render() {
  const filters = Object.fromEntries(fields.map(k=>[k,$(k).value]));
  const rows = rules.filter({places,records},filters).sort((a,b)=>a.day.localeCompare(b.day));
  const p = places[filters.place];
  $('explore').href = 'explore.html'+(p?'?place='+filters.place:'');
  document.dispatchEvent(new CustomEvent('desk-place',{detail:filters.place}));
  const hasProfile=p && (p.state?snapshot.available.includes(filters.place):snapshot.catalog.some(c=>c.key===filters.place&&!c.held));
  $('profile').href = hasProfile?'../'+(p.state||'CA').toLowerCase()+'/'+p.slug+'/index.html':'../directory/index.html';
  $('profile').textContent = hasProfile?'Organization profile':'Directory';
  $('scope').textContent = (p?.authority === 'chamber' ?
    'Business association, not a city. No chamber budget or public purchasing authority established.' :
    'City records are not county or California state notices. The Hollywood Chamber is a business association.')+
    ' Dates use the California calendar. Unknown zones are not converted.';
  $('results').textContent = rows.length+' of '+records.length+' records · '+rows.filter(r=>r.kind==='Solicitation').length+' solicitations';
  if(p?.state) $('scope').textContent=p.name+', '+p.state+' · Dated evidence only. No service availability, enrollment or city affiliation.';
  if (filters.place === 'burbank') {
    const link = node('a','Burbank Procurement Services');
    link.href = 'https://www.burbankca.gov/web/financial-services/purchasing';
    $('scope').append(' For city bids see ',link,' (checked 2027-01-01). No open call verified here.');
    const info=node('a','Burbank Fire Department guidance');
    info.href='https://www.burbankca.gov/web/fire-department/el-ni%C3%B1o';
    $('scope').append(node('br'),info,' (checked 2027-01-01) lists County 211 for nights, weekends and holidays. Information only, not a referral or availability check. Separate from the forecast.');
  }
  $('list').replaceChildren(...(rows.length ? rows.map(card) : [node('p','No matching records. Reset the filters or try another term.')]));
}
fields.forEach(k => $(k).oninput = render);
$('reset').onclick = () => {
  fields.forEach(k => $(k).value = '');
  render();
  $('place').focus();
};
$('topic').onchange = () => {
  $('guide').textContent = ({
    housing:'First identify the city or county responsible. Check its current housing notices for scope and dates. A proposed housing budget is not an application.',
    access:'Find the clerk’s final agenda, then check the meeting time, access instructions and any cancellation. A forecast is not a posted hearing.',
    business:'For bids, compare the issuing agency, official packet and addenda. For networking, check chamber event terms separately. Neither route requires sharing information here.'
  })[$('topic').value] || '';
};
render();
if(regionalMissing){
  const main=document.querySelector('main');
  const back=node('a','Return to the original civic desk');
  back.href='index.html';
  const title=node('h1','Regional evidence unavailable');
  title.id='results';title.tabIndex=-1;
  main.replaceChildren(title,node('p','HOLD · 2027-01-02 evidence pack missing. No proposal or review started.'),back);
}
