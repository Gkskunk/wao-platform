import { normalizeZip, loadShard } from '../wao-zip.js';
import { resolveZip, statesFor } from './resolve.js';

const form = document.getElementById('zip-form'), out = document.getElementById('zip-result');
const el = (tag, text) => { const n = document.createElement(tag); if (text) n.textContent = text; return n; };
function links(title, items, note) {
  const box = el('div');
  box.append(el('h2', title));
  if (note) { const p = el('p', note); p.className = 'note'; box.append(p); }
  const ul = el('ul');
  for (const i of items) { const li = el('li'), a = el('a', i.name); a.href = i.href; li.append(a); if (i.confirmed) li.append(' (address confirmed in this ZIP)'); ul.append(li); }
  box.append(ul);
  return box;
}
async function search(value) {
  const zip = normalizeZip(value);
  if (!zip) { out.replaceChildren(el('p', 'Enter a 5 digit US ZIP code.')); return; }
  out.replaceChildren(el('p', 'Searching.'));
  try {
    const shard = await loadShard(zip, '../data/zip/');
    const indexes = Object.fromEntries(await Promise.all(statesFor(zip, shard).map(async s => {
      const res = await fetch(`data/${s.toLowerCase()}.json`);
      if (!res.ok) throw new Error('State index not found');
      return [s, await res.json()];
    })));
    const r = resolveZip(zip, shard, indexes);
    if (!r.ok) { out.replaceChildren(el('p', r.error)); return; }
    const parts = [];
    if (r.governments.length) parts.push(links(`Governments touching ${zip}`, r.governments));
    else parts.push(el('p', `No incorporated city or county government page for ${zip}.`));
    if (r.chambers.length) parts.push(links('Chambers', r.chambers, 'Matched by IRS filing city unless marked. Service areas are not confirmed.'));
    else parts.push(el('p', 'No chamber of commerce found for this ZIP yet.'));
    for (const n of r.notes) parts.push(el('p', n));
    out.replaceChildren(...parts);
    history.replaceState(null, '', `?zip=${zip}`);
  } catch {
    out.replaceChildren(el('p', 'ZIP data did not load. Check the ZIP code, or browse by state below.'));
  }
}
form.addEventListener('submit', e => { e.preventDefault(); search(form.zip.value); });
const start = new URLSearchParams(location.search).get('zip');
if (start) { form.zip.value = start; search(start); }
