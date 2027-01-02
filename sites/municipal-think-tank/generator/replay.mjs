import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadSources,loadCurated} from './generate.mjs';
import {buildAll} from './build.mjs';
import {snapshot,linkedRoster} from './coverage.mjs';

export function replay(dir) {
  const read = path => JSON.parse(readFileSync(join(dir,path),'utf8'));
  const m=read('manifest.json'), src=loadSources();
  const receipt=snapshot(src.hashes);
  if (m.state && !/^[A-Z]{2}$/.test(m.state)) throw Error('Invalid scope');
  const built=buildAll(src.data,m.date,loadCurated(),src.date);
  const expected=linkedRoster(built.records.filter(r=>!m.state || r.profile.state===m.state),
    built.skipped.filter(r=>!m.state || r.state===m.state),receipt);
  if (!expected.report.rows.length || m.organization_pages!==expected.report.rows.length ||
    m.source_snapshot!==receipt.id || m.roster_sha256!==expected.receipt.rosterSha256 ||
    JSON.stringify(m.input_sha256)!==JSON.stringify(src.hashes) ||
    JSON.stringify(read('public/coverage/receipt.json'))!==JSON.stringify(expected.receipt) ||
    JSON.stringify(read('public/coverage/roster.json'))!==JSON.stringify(expected.report)) throw Error('Coverage replay mismatch');
  return expected;
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length!==3) throw Error('Usage: node generator/replay.mjs BUILD_DIRECTORY');
    const {report,receipt}=replay(process.argv[2]);
    console.log(JSON.stringify({snapshot:receipt.id,roster:receipt.rosterSha256,states:Object.keys(report.byState).length,
      ...report.totals,aliases:report.aliases,excluded:report.exceptions.length-report.aliases}));
  } catch (e) { console.error(e.message); process.exitCode=1; }
}
