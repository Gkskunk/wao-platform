import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import './rules.js';
import {candidates} from './adapter.mjs';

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
  const files = Object.fromEntries(['index.html','desk.css','rules.js','app.js','records.json','review.js','studio.js','studio.css']
    .map(name => [name,read(name)]));
  // Classic scripts work under file:// without fetch, CORS exceptions or a server.
  files['snapshot.js'] = 'const snapshot = ' + JSON.stringify({...data,catalog}) + ';\n';
  files['SHA256SUMS'] = Object.entries(files).map(([name,body]) =>
    createHash('sha256').update(body).digest('hex') + '  ' + name + '\n').join('');
  return files;
}
