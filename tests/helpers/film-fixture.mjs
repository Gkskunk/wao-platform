// Only in-memory synthetic bytes. No user film, image, filename or path needed.
import {execFileSync} from 'node:child_process';
import {adapt} from '../../scripts/civic-film-sidecar.mjs';
export async function technical(bytes,profile='preview'){
  const hero=profile==='hero',span=hero?6:5,n=hero?5:2;
  return {file:'synthetic.mp4',sha256:await FilmContract.hash(bytes),profile,decode:'pass',
    seconds:span*n,frames:span*n*24,size:[1920,1080],fps:24,audio:false,release:'HOLD',
    samples:Array.from({length:n},(_,i)=>({file:'synthetic.png',frame:24*(span*i+Math.floor(span/2)),sha256:'0'.repeat(64)}))};
}
export function solid(seconds=10) {
  // A blank test signal, not a technical certification or release candidate.
  return execFileSync('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i','color=c=navy:s=1920x1080:r=24',
    '-t',String(seconds),'-an','-c:v','libx264','-threads','2','-preset','ultrafast','-pix_fmt','yuv420p',
    '-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{maxBuffer:2*1024*1024,timeout:30000});
}
export async function fixture(key,bytes,rights='documented-local-review',profile='preview'){
  return adapt(key,await technical(bytes,profile),rights);
}
