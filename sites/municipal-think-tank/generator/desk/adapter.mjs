import {resolveZip} from '../assets/resolve.js';
import {normalizeZip} from '../../public/wao-zip.js';

export function project(b) {
  const c=b.chamberWao;
  return {zip:b.zip,slug:b.slug,name:c.chamberName,state:b.claimState,
    primary:c.coverage==='primary' && c.coverageConfirmed===true,
    proposed:c.proposedOnly===true && c.memberProvisioning===false &&
      b.memberTemplate.provisioned===false && b.routes.length===1 && b.routes[0]==='/zip/'+b.zip};
}
export const pilot={zip:'90028',slug:'hollywood',name:'Hollywood Chamber of Commerce',
  state:'unclaimed',primary:true,proposed:true};
const codes={la:'0644000',glendale:'0630000',burbank:'0608954'};
export function candidates(places,profiles,areas,index,bundles=[pilot]) {
  return Object.entries(places).map(([key,p])=>{
    const city=p.authority==='city';
    const id=city?'us:place:'+codes[key]:'us:ca:chamber:'+p.slug;
    const matches=profiles.filter(x=>x.state==='CA' && (x.slug===p.slug ||
      (city ? x.census_code===codes[key] : x.kind==='chamber' && x.name===pilot.name)));
    const [x]=matches;
    const seeds=bundles.filter(b=>b.slug===key || b.name===pilot.name);
    const exact=matches.length===1 && x.draft===true && x.kind===p.authority && x.slug===p.slug &&
      (city ? !!codes[key] && x.census_code===codes[key] && x.name==='City of '+p.name :
        key==='hollywood' && x.name===pilot.name && x.filing_city==='Los Angeles' &&
        seeds.length===1 && Object.keys(pilot).every(k=>seeds[0][k]===pilot[k]));
    const zips=[];
    if (exact) for (const [zip,row] of Object.entries(areas)) {
      if (normalizeZip(zip)!==zip || (city ? !row[3].includes(codes[key]) : zip!==pilot.zip)) continue;
      const result=resolveZip(zip,{z:{[zip]:row}},{CA:{orgs:index,aliases:{},none:{}}});
      const hits=(city?result.governments:result.chambers).filter(o=>o.slug===p.slug && (city || o.confirmed));
      if (hits.length===1) zips.push(zip);
    }
    return {id,key,name:p.name,slug:p.slug,kind:p.authority,filing:city?'':x?.filing_city,
      zips,held:!exact || !zips.length,status:'unclaimed'};
  });
}
