import { resolveZip, statesFor } from './resolve.js';
const plain = v => v.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
let current, names;
async function data(path, signal) {
  const res = await fetch(path, { signal });
  if (!res.ok) throw Error('Index unavailable');
  return res.json();
}

const form = document.getElementById('zip-form'), out = document.getElementById('zip-result');
const el = (tag, text) => { const n = document.createElement(tag); if (text) n.textContent = text; return n; };
function links(title, items, note) {
  const box = el('div');
  box.append(el('h2', title));
  if (note) { const p = el('p', note); p.className = 'note'; box.append(p); }
  const ul = el('ul');
  for (const i of items) {
    if (!/^[A-Z]{2}$/.test(i.state) || !/^[a-z0-9-]+$/.test(i.slug)) throw Error('Invalid destination');
    const li = el('li'), a = el('a', i.name + ', ' + i.state);
    a.href = '../' + i.state.toLowerCase() + '/' + i.slug + '/index.html';
    li.append(a);
    if (i.confirmed) li.append(' (ZIP from a reviewed website)');
    ul.append(li);
  }
  box.append(ul);
  return box;
}
async function search(value) {
  current?.abort();
  current = new AbortController();
  const { signal } = current;
  const zip = /^(\d{5})(?:-\d{4})?$/.exec(value.trim())?.[1];
  const q = plain(value);
  if (!zip && (q.length < 2 || !/[a-z]/.test(q))) {
    out.replaceChildren(el('p', 'Enter a five-digit ZIP or at least two characters of a name.'));
    return;
  }
  out.replaceChildren(el('p', 'Searching.'));
  try {
    if (!zip) {
      names ??= (await data('names.json', signal)).map(([state,slug,name,kind,city]) =>
        ({state,slug,name,key:plain([name,city,state,kind].join(' '))}));
      if (signal.aborted) return;
      const terms = q.split(' ');
      const hits = names.filter(n => terms.every(t => n.key.includes(t)));
      out.replaceChildren(hits.length ? links(hits.length.toLocaleString('en-US') + ' candidates', hits.slice(0,50),
        hits.length > 50 ? 'First 50 shown. Add the state abbreviation or more of the name.' : '') :
        el('p','No matching candidates. Try a shorter name or browse by state.'));
      return;
    }
    const shard = await data('../data/zip/' + zip.slice(0,2) + '.json', signal);
    const indexes = Object.fromEntries(await Promise.all(statesFor(zip, shard).map(async s => {
      const res = await fetch(`data/${s.toLowerCase()}.json`, { signal });
      if (!res.ok) throw new Error('State index not found');
      return [s, await res.json()];
    })));
    if (signal.aborted) return;
    const r = resolveZip(zip, shard, indexes);
    if (!r.ok) { out.replaceChildren(el('p', r.error)); return; }
    const parts = [];
    if (r.governments.length) parts.push(links(`Governments touching ${zip}`, r.governments));
    else parts.push(el('p', `No incorporated city or county government page for ${zip}.`));
    if (r.chambers.length) parts.push(links('Chambers', r.chambers, 'Matched by IRS filing city unless marked. Service areas are not confirmed.'));
    else parts.push(el('p', 'No chamber of commerce found for this ZIP yet.'));
    for (const n of r.notes) parts.push(el('p', n));
    out.replaceChildren(...parts);
  } catch {
    if (!signal.aborted) out.replaceChildren(el('p', 'Search data unavailable for this area. Browse the included states below.'));
  }
}
form.hidden = false;
form.addEventListener('submit', e => { e.preventDefault(); search(form.zip.value); });
const start = new URLSearchParams(location.search).get('zip');
if (start) { form.zip.value = start; search(start); }
