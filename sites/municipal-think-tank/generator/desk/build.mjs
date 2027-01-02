import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import './rules.js';
import './watch-policy.js';
import './film-contract.js';
import {candidates} from './adapter.mjs';
import {editions,permit} from './editions.mjs';
import {regionalProfile,loadRegions,pin,identities} from './regional.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const data = JSON.parse(read('records.json'));
export function deskFor(profile) {
  const region=regionalProfile(profile);
  if(region) return region;
  if (profile.state !== 'CA') return '';
  return Object.keys(data.places).find(key => {
    const place = data.places[key];
    return place.slug === profile.slug && place.authority === profile.kind;
  }) || '';
}

export function deskFiles(profiles=[],areas={},index=[],includeRegions=true) {
  const catalog=candidates(data.places,profiles,areas,index);
  const regional=includeRegions?loadRegions():null;
  CivicRules.validate(data);
  const files = Object.fromEntries(['index.html','desk.css','rules.js','app.js','records.json','review.js','studio.js','studio.css',
    'watch.css','watch.js','watch-policy.js',
    'explore.html','explore.css','explore.js','evidence.js',
    'tabletop.html','tabletop.css','continuity.js','tabletop.js','film-contract.js','film-review.js','film-review.css']
    .map(name => [name,read(name)]));
  const watch=read('watch.json');
  if(createHash('sha256').update(watch).digest('hex')!==WatchPolicy.pin) throw Error('Unverified opportunity snapshot');
  files['watch.html']=read('watch.html').replace('WATCH_BYTES',Buffer.from(watch).toString('base64'));
  // Classic scripts work under file:// without fetch, CORS exceptions or a server.
  CivicRules.validate({...data,records:[...data.records,permit]});
  const sourceRoot=createHash('sha256').update(FilmContract.sourceBytes({...data,permit})).digest('hex');
  for(const place of Object.keys(data.places)) FilmContract.select({...data,permit},place);
  const available=profiles.map(regionalProfile).filter(Boolean);
  if(regional) {
    CivicRules.validate(regional);
    for(const key of Object.keys(identities)) FilmContract.select({regional},key);
    files['regional.json']=read('regional.json');
  }
  const regionalRoot=regional?createHash('sha256').update(FilmContract.sourceBytes({regional},'oxnard')).digest('hex'):null;
  files['regional-manifest.json']=JSON.stringify({schema:'wao.regional-snapshot.v1',status:regional?'present':'unavailable',
    sha256:regional?pin:null,sourceSnapshot:regionalRoot,profiles:available,mediaIncluded:false,release:'HOLD'},null,2)+'\n';
  Object.assign(files,editions(data,JSON.parse(read('permit.json')),sourceRoot,regional,regionalRoot),{'editions.css':read('editions.css')});
  files['snapshot.js'] = 'const snapshot = ' + JSON.stringify({...data,catalog,permit,regional,available}) + ';\n';
  files['SHA256SUMS'] = Object.entries(files).map(([name,body]) =>
    createHash('sha256').update(body).digest('hex') + '  ' + name + '\n').join('');
  return files;
}
