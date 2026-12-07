#!/usr/bin/env node
import {mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createD1,seedD1} from '../tests/helpers/d1.mjs';
const args=process.argv.slice(2);const value=flag=>args[args.indexOf(flag)+1];
const branch=args.includes('--branch')?value('--branch'):'audit-hardening';
if(!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(branch))throw new Error('Branch must use 1–40 lowercase letters, digits, hyphens or underscores.');
const dir=resolve('.wao-preview',branch);const path=resolve(dir,'preview.sqlite');
await mkdir(dir,{recursive:true});
if(args.includes('--reset')) {if(!args.includes('--yes'))throw new Error('Local reset requires --yes and deletes only '+path);await rm(path,{force:true});}
const db=createD1(path);
try{
 const initialized=await db.prepare("SELECT name FROM sqlite_master WHERE name='net_entities'").first();
 if(!initialized)await seedD1(db);
 console.log(JSON.stringify({branch,path,seeded:!initialized,reset:args.includes('--reset'),productionTouched:false,remote:false},null,2));
}finally{db.close()}
