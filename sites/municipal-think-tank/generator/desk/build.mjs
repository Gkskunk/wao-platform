import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import './rules.js';
import './film-contract.js';
import {candidates} from './adapter.mjs';
import {editions,permit} from './editions.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const data = JSON.parse(read('records.json'));
export function deskFor(profile) {
  if (profile.state !== 'CA') return '';
  return Object.keys(data.places).find(key => {
    const place = data.places[key];
    return place.slug === profile.slug && place.authority === profile.kind;
  }) || '';
}

export function deskFiles(profiles=[],areas={},index=[]) {
  const catalog=candidates(data.places,profiles,areas,index);
  CivicRules.validate(data);
  const files = Object.fromEntries(['index.html','desk.css','rules.js','app.js','records.json','review.js','studio.js','studio.css',
    'explore.html','explore.css','explore.js','evidence.js',
    'tabletop.html','tabletop.css','continuity.js','tabletop.js','film-contract.js','film-review.js','film-review.css']
    .map(name => [name,read(name)]));
  // Classic scripts work under file:// without fetch, CORS exceptions or a server.
  CivicRules.validate({...data,records:[...data.records,permit]});
  const sourceRoot=createHash('sha256').update(FilmContract.sourceBytes({...data,permit})).digest('hex');
  for(const place of Object.keys(data.places)) FilmContract.select({...data,permit},place);
  Object.assign(files,editions(data,JSON.parse(read('permit.json')),sourceRoot),{'editions.css':read('editions.css')});
  files['snapshot.js'] = 'const snapshot = ' + JSON.stringify({...data,catalog,permit}) + ';\n';
  files['SHA256SUMS'] = Object.entries(files).map(([name,body]) =>
    createHash('sha256').update(body).digest('hex') + '  ' + name + '\n').join('');
  return files;
}
