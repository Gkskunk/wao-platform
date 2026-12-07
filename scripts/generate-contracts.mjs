#!/usr/bin/env node
// Build-time only: downloadable cli/wao.mjs remains one dependency-free file.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoveryDocuments } from '../team/discovery.mjs';
import { commandSchema, mcpTools } from '../team/capabilities.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const start = '// BEGIN GENERATED CAPABILITY REGISTRY';
const end = '// END GENERATED CAPABILITY REGISTRY';
export async function generatedArtifacts(baseDir = root) {
  const registry = await readFile(join(baseDir, 'team/capabilities.mjs'), 'utf8');
  const cli = await readFile(join(baseDir, 'cli/wao.mjs'), 'utf8');
  const from = cli.indexOf(start), to = cli.indexOf(end);
  if (from < 0 || to < from) throw new Error('CLI generated registry markers are missing.');
  const embedded = registry.replace(/^export /gm, '');
  const expectedCli = cli.slice(0, from) + start + '\n// Generated from team/capabilities.mjs. Do not edit inside this block.\n' + embedded.trimEnd() + '\n' + cli.slice(to);
  const contracts = { schemaVersion: '2020-12', origin: 'https://wao-platform-team.pages.dev', documents: discoveryDocuments(), cliSchema: commandSchema(), networkTools: mcpTools() };
  return new Map([[join(baseDir, 'cli/wao.mjs'), expectedCli], [join(baseDir, 'cli/contracts.json'), JSON.stringify(contracts, null, 2) + '\n']]);
}
export async function generate({ check = false, baseDir = root } = {}) {
  const artifacts = await generatedArtifacts(baseDir); const drift = [];
  for (const [path, content] of artifacts) {
    const previous = await readFile(path, 'utf8').catch(() => null);
    if (previous !== content) { if (check) drift.push(path); else await writeFile(path, content); }
  }
  if (drift.length) throw new Error('Generated capability contracts drifted. Run node scripts/generate-contracts.mjs.\n' + drift.join('\n'));
  return [...artifacts.keys()];
}
if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(new URL('file://' + process.argv[1]))) {
  generate({ check: process.argv.includes('--check') }).then(paths => console.log((process.argv.includes('--check') ? 'Contracts match: ' : 'Generated: ') + paths.map(p => p.slice(root.length + 1)).join(', '))).catch(e => { console.error(e.message); process.exitCode = 1; });
}
