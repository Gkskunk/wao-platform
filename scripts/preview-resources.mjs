#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';

// Configuration generation only: this script has no Cloudflare/network client.
const flags = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, x) => v.startsWith('--') ? [...a, [v.slice(2), x[i + 1]]] : a, []));
const branch = flags.branch;
const id = flags['d1-id'];
const name = flags['d1-name'];
const project = flags['project-name'] ?? 'wao-preview-' + (branch ?? '').replace(/_/g, '-');
const protectedIds = new Set(['67c8120a-c60b-4acd-9d85-25914debdd3e', 'b382c535-76d7-4fc5-92ae-4ff1896a366d']);
if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(branch ?? '') ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id ?? '') ||
    !/^wao-preview-[a-z0-9_-]+$/.test(name ?? '') || protectedIds.has(id) ||
    !/^wao-preview-[a-z0-9-]+$/.test(project) || project.length > 63) {
  console.error('Usage: node scripts/preview-resources.mjs --branch <safe-branch> --d1-id <dedicated-preview-UUID> --d1-name wao-preview-<branch> [--project-name wao-preview-<branch>] [--output <local-config>] [--live-ai true]');
  console.error('Production/shared staging D1 and existing production Pages project names are forbidden. Provision a NEW separate preview project; do not change shared preview bindings. This command only writes configuration.');
  process.exit(2);
}
const output = resolve(flags.output ?? '.wao-preview/' + branch + '/wrangler.json');
const liveAiBinding = flags['live-ai'] === 'true';
const config = {
  name: project,
  compatibility_date: '2026-12-01',
  pages_build_output_dir: resolve('dist/team'),
  d1_databases: [{ binding: 'TEAM_DB', database_name: name, database_id: id, preview_database_id: id }],
  ...(liveAiBinding ? { ai: { binding: 'AI' } } : {}),
};
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(config, null, 2) + '\n');
console.log(JSON.stringify({ configuration: output, branch, project, database: name, id, liveAiBinding, provisioned: false, deployed: false, productionTouched: false }, null, 2));
