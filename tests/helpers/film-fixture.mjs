// Test-only blank signal. See tests/fixtures/README.md for provenance and regeneration.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {adapt} from '../../scripts/civic-film-sidecar.mjs';
export async function technical(bytes,profile='preview'){
  const hero=profile==='hero',span=hero?6:5,n=hero?5:2;
  return {file:'synthetic.mp4',sha256:await FilmContract.hash(bytes),profile,decode:'pass',
    seconds:span*n,frames:span*n*24,size:[1920,1080],fps:24,audio:false,release:'HOLD',
    samples:Array.from({length:n},(_,i)=>({file:'synthetic.png',frame:24*(span*i+Math.floor(span/2)),sha256:'0'.repeat(64)}))};
}
export function solid() {
  const bytes=readFileSync(new URL('../fixtures/civic-blank-10s.mp4',import.meta.url));
  if(bytes.length!==36103 || createHash('sha256').update(bytes).digest('hex')!==
    '5fa60d073ca22613df8ce548c74a103a592920192bdbc23f61e9217239409dbc')
    throw Error('Unexpected civic blank signal; verify the pinned fixture before running film tests.');
  return bytes;
}
export async function fixture(key,bytes,rights='documented-local-review',profile='preview'){
  return adapt(key,await technical(bytes,profile),rights);
}
