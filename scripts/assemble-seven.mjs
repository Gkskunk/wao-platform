import {execFileSync as exec} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,renameSync,lstatSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {projectSeven,validateSeven,revision,tree,packageHash} from './civic-seven.mjs';
if(process.argv.length!==3) throw Error('Supply one local repository with the exact #77 Git object.');
const repo=resolve(process.argv[2]);
const git=(...args)=>exec('git',['--no-replace-objects','-C',repo,...args],{maxBuffer:128*1024*1024});
if(git('rev-parse',revision+'^{tree}').toString().trim()!==tree) throw Error('Wrong #77 tree');
const root=resolve('.wao-preview');
mkdirSync(root,{recursive:true});
if(!lstatSync(root).isDirectory()) throw Error('Local directory required');
const stage=mkdtempSync(join(root,'source-005-'));
try {
  const site='sites/municipal-think-tank';
  exec('tar',['-xf','-','-C',stage],{input:git('archive',revision,site)});
  const cwd=join(stage,site);
  exec(process.execPath,['generator/generate.mjs','--date','2027-01-01'],{cwd});
  exec(process.execPath,['generator/replay.mjs','build'],{cwd});
  const packet=projectSeven(join(cwd,'build/public/desk'));
  const data=validateSeven(packet);
  writeFileSync(join(stage,'checked.json'),packet,{flag:'wx',mode:0o600});
  renameSync(join(stage,'checked.json'),join(root,'civic-005.json'));
  console.log('Pinned seven-edition preview',revision,packageHash,data.cards.map(c=>c.key));
}finally{rmSync(stage,{recursive:true,force:true});}
