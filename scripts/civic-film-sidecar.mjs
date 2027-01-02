// Pipe the technical verifier's JSON to stdin. Never copy paths or sample names into output.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {permit} from '../sites/municipal-think-tank/generator/desk/editions.mjs';
import {loadRegions} from '../sites/municipal-think-tank/generator/desk/regional.mjs';
import '../sites/municipal-think-tank/generator/desk/film-contract.js';
const records=new URL('../sites/municipal-think-tank/generator/desk/records.json',import.meta.url);
export const data={...JSON.parse(readFileSync(records)),permit,regional:loadRegions()};
const C=FilmContract;
function keys(value,list){
  return value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===list.length && list.every(k=>Object.hasOwn(value,k));
}
export async function adapt(place,r,rights='unknown'){
  const n=r?.profile==='hero'?5:r?.profile==='preview'?2:0,span=n===5?6:5;
  if(!n || !keys(r,['file','sha256','profile','decode','seconds','frames','size','fps','audio','samples','release']) ||
    typeof r.file!=='string' || r.decode!=='pass' || r.seconds!==n*span || r.frames!==24*n*span ||
    JSON.stringify(r.size)!=='[1920,1080]' || r.fps!==24 || r.audio!==false || r.release!=='HOLD' ||
    !Array.isArray(r.samples) || r.samples.length!==n ||
    !r.samples.every((s,i)=>keys(s,['frame','file','sha256']) && typeof s.file==='string' &&
      s.frame===24*(i*span+Math.floor(span/2)) && typeof s.sha256==='string' && /^[a-f0-9]{64}$/.test(s.sha256)))
    throw Error('Expected a #57 HOLD receipt');
  return C.manifest(data,place,r.profile,r.sha256,rights);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const [, ,place,flag]=process.argv;
    if(process.argv.length>4 || (flag!==undefined && flag!=='--documented-local-review')) throw Error();
    const chunks=[];
    let size=0;
    for await(const chunk of process.stdin){
      size+=chunk.length;
      if(size>16384) throw Error();
      chunks.push(chunk);
    }
    const out=await adapt(place,JSON.parse(Buffer.concat(chunks).toString('utf8')),flag?'documented-local-review':'unknown');
    process.stdout.write(C.encode(out));
  } catch {
    console.error('HOLD: expected a bounded #57 receipt, a pilot key and optional --documented-local-review.');
    process.exitCode=1;
  }
}
