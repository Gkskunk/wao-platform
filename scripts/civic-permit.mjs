// Offline compiler check. Browser consumes only a small, reproducible projection.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'permit-'));
const src='sites/municipal-think-tank/generator/desk/permit';
try {
  const test=join(dir,'test'), wasm=join(dir,'permit.wasm');
  execFileSync('rustc',['--test',src+'.rs','-o',test]);
  execFileSync(test,[],{stdio:'inherit'});
  execFileSync('rustc',['--target','wasm32-unknown-unknown','--crate-type=cdylib','-O',src+'.rs','-o',wasm]);
  const {instance}=await WebAssembly.instantiate(readFileSync(wasm));
  const {shortfall}=instance.exports;
  for(let i=-100;i<=100;i++) for(const type of [-1,0,1,2])
    assert.equal(shortfall(i,type),i<0||type<0||type>1?-1:Math.max(0,3+2*type-i));
  const output=JSON.stringify([4,5].map(days=>({days,missing:shortfall(days,1)})))+'\n';
  if(process.argv[2]==='--write') writeFileSync(src+'.json',output);
  assert.equal(readFileSync(src+'.json','utf8'),output);
  console.log('WASM: 804 input pairs; offline projection matches.');
} finally { rmSync(dir,{recursive:true,force:true}); }
