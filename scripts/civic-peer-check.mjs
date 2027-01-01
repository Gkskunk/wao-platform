// Optional local contract proof. No remote fetch, merges or peer writes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {project,pilot} from '../sites/municipal-think-tank/generator/desk/adapter.mjs';
const head='b60b11d0dcab19f5e5d51481160f49b5eedd843f';
const read=path=>execFileSync('git',['show',head+':'+path],{encoding:'utf8'});
const src=read('team/chamber/generator.mjs');
const {generateBundle}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const registry=['hollywood','bel-air','beverly-hills'].map(name=>JSON.parse(read('data/chambers/'+name+'.json')));
assert.deepEqual(generateBundle('90028',registry).bundles.map(project),[pilot]);
assert.equal(project(generateBundle('90077',registry).bundles[0]).primary,false);
assert.deepEqual(generateBundle('99999',registry).bundles,[]);
console.log('Pinned #46: Hollywood projection matches; regional fallback and unknown ZIP excluded.');
