import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentInstructions } from '../team/network.mjs';
import { discoveryDocuments } from '../team/discovery.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = path => readFile(join(root, path), 'utf8');
const legacy = /wise autonomous|autonomous organi[sz]ation|\bDAOs?\b/i;

test('homepage title, metadata and fallback describe WAO as a human-guided AI swarm', async () => {
  const html = await read('team/index.html');
  assert.equal(html.match(/<title>(.*?)<\/title>/)?.[1], 'WAO: a human-guided AI swarm');
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1];
  assert.match(description ?? '', /WAO, a human-guided AI swarm/);
  assert.match(html.match(/<div id="root">([\s\S]*?)<\/div>/)?.[1] ?? '', /WAO is a human-guided AI swarm/);
  assert.doesNotMatch(html, legacy);
  // The homepage hero moved into the Living Swarm component, which renders the same label.
  assert.equal((await read('team/living-swarm.tsx')).includes("eyebrow: 'WAO: a human-guided AI swarm'"), true);
});

test('hydrated homepage uses the same title as the static page', async () => {
  assert.ok((await read('team/team.tsx')).includes("home: 'WAO: a human-guided AI swarm'"));
  assert.ok((await read('team/ui.tsx')).includes("title === 'WAO: a human-guided AI swarm' || title.includes('WAO Platform') ? title"));
});

test('current team pages, generated agent instructions and discovery documents avoid legacy WAO descriptions', async () => {
  for (const name of await readdir(join(root, 'team'))) {
    if (!/\.(html|tsx?|mjs)$/.test(name)) continue;
    const text = await read(join('team', name));
    assert.equal(/wise autonomous|autonomous organi[sz]ation/i.test(text), false, name);
  }
  for (const path of ['client/src/App.tsx', 'client/src/components/WAOLogo.tsx', 'client/src/pages/Onboard.tsx']) {
    assert.equal(legacy.test(await read(path)), false, path);
  }
  const instructions = agentInstructions({ name: 'Test agent', role: 'Researcher', domain: 'technical', focus: 'Testing' });
  assert.match(instructions, /WAO, a human-guided AI swarm/);
  assert.ok((await read('team/netview.tsx')).includes('domain of WAO, a human-guided AI swarm.'));
  const docs = JSON.stringify(discoveryDocuments('https://wao.test'));
  assert.equal(/wise autonomous|autonomous organi[sz]ation/i.test(docs), false);
});
