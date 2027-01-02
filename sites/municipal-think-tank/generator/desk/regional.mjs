import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export const pin='ead759fb94f5b3af5398d3520f6ec26996480553a6aaa3909f446e6f28c5d09d';
export const identities={oxnard:['CA','0654652','city-of-oxnard-ca'],duluth:['MN','2717000','city-of-duluth-mn'],
  'santa-fe':['NM','3570500','city-of-santa-fe-nm']};
export function regionalProfile(p) {
  if(p.kind!=='city'||p.draft!==true) return '';
  return Object.keys(identities).find(key=>{
    const [state,code,slug]=identities[key];
    return p.state===state && p.census_code===code && p.slug===slug;
  })||'';
}
export function loadRegions(file=new URL('regional.json',import.meta.url)) {
  if(file===null) return null;
  let raw;
  try { raw=readFileSync(file); }
  catch(e){ if(e.code==='ENOENT') return null; throw e; }
  if(createHash('sha256').update(raw).digest('hex')!==pin) throw Error('Regional evidence changed. Recheck primary sources before repinning.');
  return JSON.parse(raw);
}
