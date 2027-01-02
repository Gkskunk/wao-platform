import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {FIPS_STATE} from './assets/resolve.js';
import {STATE_NAMES, KIND_LABEL} from './template.mjs';
import {parseCsv} from './csv.mjs';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = value => sha(JSON.stringify(value));
const requireThat = (ok, message) => { if (!ok) throw Error(message); };
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const normalized = text => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu,'')
  .toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const site = new URL('../',import.meta.url);
const bytes = path => readFileSync(new URL(path,site));
const lock = JSON.parse(bytes('sources/coverage-lock.json'));
export const files = ['counties.csv','places.csv','population_2020.csv','dotgov_domains.csv','chambers_irs.csv','chambers_verified.json'];

export function snapshot(hashes) {
  const retrieval = bytes('sources/retrieval.json');
  requireThat(sha(retrieval) === lock.retrieval,'Missing or changed upstream provenance');
  const info = JSON.parse(retrieval);
  const inputs = files.map(name => {
    requireThat(hashes[name] === lock.inputs[name] && /^[a-f0-9]{64}$/.test(hashes[name]),'Missing or unreviewed input: '+name);
    return {name,sha256:hashes[name]};
  });
  const shards = readdirSync(new URL('public/data/zip/',site)).filter(n=>/^\d\d\.json$/.test(n)).sort()
    .map(name=>[name,sha(bytes('public/data/zip/'+name))]);
  requireThat(digest(shards) === lock.zip,'ZIP source drift');
  const sources = {version:1, retrieved:info.retrieved, inputs, retrieval:lock.retrieval, upstream:info.files,
    recordLocator:'One-based data record, excluding CSV headers. JSON array positions also start at one.',
    sourceFiles:Object.fromEntries(['counties','places','census','registry','irs','websiteReview'].map((k,i)=>[k,files[i]])),
    geography:{asOf:'2026-12-28',projection:sha(bytes('generator/project-geography.mjs')),rawIncluded:false},
    zip:{sha256:lock.zip,shards:shards.length,vintage:2020}};
  return {...sources,id:digest(sources)};
}

export function identity(p) {
  requireThat(Object.hasOwn(STATE_NAMES,p.state) && Object.hasOwn(KIND_LABEL,p.kind),'Invalid geography or kind');
  if (p.kind==='chamber') {
    const key=[p.state,normalized(p.name_as_filed),normalized(p.filing_city)];
    requireThat(!p.census_code && key.every(Boolean),'Missing chamber provenance');
    return 'us:chamber:v1:'+p.state.toLowerCase()+':'+digest(key).slice(0,32);
  }
  const code=p.census_code;
  requireThat(typeof code==='string' && /^(\d{5}|\d{7})$/.test(code) && FIPS_STATE[code.slice(0,2)]===p.state &&
    (p.kind==='consolidated' || (p.kind==='city' ? code.length===7 : code.length===5)), 'Invalid jurisdiction code');
  return 'us:'+(code.length===5?'county':'place')+':'+code;
}

const increment = (o,k) => { o[k]=(o[k]||0)+1; };
export function summarize(rows) {
  const out={candidates:0,unclaimed:0,verifiedOrganizations:0,conflicts:0,missingWebsite:0,missingPopulation:0,
    missingTopics:0,unmatchedFilingCity:0,types:{},sources:{},byTypeSource:{}};
  for (const row of rows) {
    out.candidates++; out.unclaimed++;
    increment(out.types,row.kind);
    const bucket=out.byTypeSource[row.kind] ??= {};
    for (const source of row.sources) { increment(out.sources,source); increment(bucket,source); }
    if (row.holds.length) out.conflicts++;
    if (row.website==='none') out.missingWebsite++;
    if (row.kind!=='chamber' && !row.sources.includes('census')) out.missingPopulation++;
    if (!row.topics) out.missingTopics++;
    if (row.kind==='chamber' && !row.filingPlace) out.unmatchedFilingCity++;
  }
  return out;
}

// Resolve against the pinned source order, not display rank or the position of a filtered result.
export function locate(report,receipt) {
  const keys={
    counties:r=>r.fips,places:r=>r.geoid,census:r=>r.geoid,registry:r=>r.domain,
    irs:r=>identity({kind:'chamber',state:r.state,name_as_filed:r.name,filing_city:r.city}),
    websiteReview:r=>identity({kind:'chamber',state:r.state,name_as_filed:r.irs_name,filing_city:r.city})
  };
  const indexes={};
  for(const [source,file] of Object.entries(receipt.sourceFiles)){
    const body=bytes('sources/'+file);
    requireThat(sha(body)===lock.inputs[file],'Unreviewed source bytes');
    const records=file.endsWith('.json')?JSON.parse(body):parseCsv(body.toString('utf8'));
    indexes[source]=new Map(records.map((r,i)=>[keys[source](r),i+1]));
    requireThat(indexes[source].size===records.length,'Ambiguous source locator');
  }
  for(const row of report.rows){
    const code=row.id.split(':').at(-1);
    row.records={};
    for(const source of row.sources){
      const key=source==='registry'?row.domain:row.kind==='chamber'?row.id:code;
      const number=indexes[source].get(key);
      requireThat(number,'Unresolved '+source+' record: '+row.id);
      row.records[source]=number;
    }
    delete row.domain;
  }
  return report;
}

export function roster(records, skipped, receipt) {
  requireThat(receipt?.id && receipt.inputs?.length===6,'Missing snapshot provenance');
  const ids=new Set(), paths=new Set(), groups=new Map();
  const rows=records.map(({profile:p,org:o})=>{
    const id=identity(p), chamber=p.kind==='chamber', path=p.state+'/'+p.slug;
    requireThat(!ids.has(id) && !paths.has(path),'Duplicate candidate identity or route');
    ids.add(id); paths.add(path);
    requireThat(p.draft===true && /^[a-z0-9-]+$/.test(p.slug) && p.name?.trim() &&
      Array.isArray(p.sources) && p.sources.every(s=>s.supports && s.name && /^https:\/\//.test(s.url) && /^\d{4}-\d{2}-\d{2}$/.test(s.read_on)), 'Missing record provenance');
    const sources=[chamber?'irs':p.census_code.length===5?'counties':'places'];
    if (chamber) requireThat(p.sources.some(s=>s.url.startsWith('https://www.irs.gov/') && s.read_on===receipt.retrieved),'Missing IRS provenance');
    if (!chamber && p.population_2020!=='') {
      requireThat(p.sources.some(s=>s.url.startsWith('https://tigerweb.geo.census.gov/') && s.url.includes(p.census_code) && s.read_on===receipt.retrieved),'Missing Census provenance');
      sources.push('census');
    }
    if (['registry','lead','shared'].includes(p.website_status)) {
      requireThat(p.sources.some(s=>s.url==='https://github.com/cisagov/dotgov-data'),'Missing registry provenance');
      sources.push('registry');
    }
    if (p.website_status==='verified') {
      requireThat(p.official_site.url && p.sources.some(s=>s.url===p.official_site.source_url && s.read_on===p.official_site.read_on),'Missing website provenance');
      sources.push('websiteReview');
    }
    const row={id,state:p.state,kind:p.kind,slug:p.slug,name:p.name,filingCity:p.filing_city||'',
      domain:sources.includes('registry')?new URL(p.official_site.url || p.website_lead.url).hostname.replace(/^www\./,''):null,
      filingPlace:chamber && o.place ? 'us:place:'+o.place : null,
      entityStatus:'candidate',claimStatus:'unclaimed',sources,
      website:p.website_status==='verified'?'reviewed':p.website_status,
      topics:p.key_pages.filter(k=>k.url).length,holds:p.website_status==='shared'?['shared-domain']:[]};
    if (chamber) {
      const key=p.state+':'+normalized(p.name_as_filed);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    return row;
  }).sort((a,b)=>compare(a.id,b.id));
  for (const group of groups.values()) if (group.length>1) for (const row of group) row.holds.push('same-name');
  const exceptions=skipped.map(s=>{
    const id=identity({state:s.state,kind:'county',census_code:s.code});
    const alias=s.merged_into ? identity({state:s.state,kind:'city',census_code:s.merged_into}) : null;
    requireThat(!ids.has(id) && (!alias || ids.has(alias)) && s.reason,'Duplicate or unresolved geographic exception');
    ids.add(id);
    return {id,state:s.state,name:s.name,alias,reason:s.reason};
  }).sort((a,b)=>compare(a.id,b.id));
  const byState=Object.fromEntries([...Map.groupBy(rows,r=>r.state)].sort(([a],[b])=>compare(a,b)).map(([s,rs])=>[s,summarize(rs)]));
  const report={snapshot:receipt.id,totals:summarize(rows),byState,exceptions,
    aliases:exceptions.filter(x=>x.alias).length,rows};
  return {report,receipt};
}

export function linkedRoster(records,skipped,receipt) {
  const {report}=roster(records,skipped,receipt);
  locate(report,receipt);
  return {report,receipt:{...receipt,rosterSha256:digest(report)}};
}
