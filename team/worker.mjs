import { CAPABILITIES, matchCapability } from './capabilities.mjs';
import { discoveryResponse } from './discovery.mjs';
import { networkMcp } from './network-mcp.mjs';
import { withSafety } from './safety.mjs';
import { isNetworkPath, networkApi } from './network.mjs';
import { authApi, isAuthPath } from './oauth.mjs';
import { sites } from './sites.mjs';
import { ensure, json, hash, field, artifactUrl, bodyOf, corsHeaders, problemResponse } from './http.mjs';
import { workspaceApi, workspaceMcp, isWorkspaceMcpPath } from './workspaces.mjs';
import { publicParticipation, moderateContribution, managePublicWAO, isParticipationPath } from './participation.mjs';
import { credit as ledgerCredit } from './ledger.mjs';
import { mcpOAuthEnabled, mcpOAuthIntercept, isMcpOAuthPath } from './mcp-oauth.mjs';

const cookieName = '__Host-wao-team';
const tokenPattern = /^[0-9a-f]{64}$/;
const week = 7 * 24 * 60 * 60;
const siteIds = new Set(sites.map((site) => site.id));
const profileQuery = "SELECT id,title,audience FROM team_proposals WHERE kind='wao' AND status='accepted'";

function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sessionCookie(value, age) {
  return `${cookieName}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`;
}

function cookie(request) {
  return request.headers.get('Cookie')?.split(';').map((chunk) => chunk.trim())
    .find((chunk) => chunk.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? '';
}

async function knownSite(db, id) {
  if (typeof id !== 'string' || id.length > 80) return false;
  return siteIds.has(id) || !!(await db.prepare(profileQuery + ' AND id=?').bind(id).first());
}

const proposalDetails = `
 SELECT p.*, proposer.name AS proposer_name, proposer.home AS proposer_home,
   contributor.name AS contributor_name, contributor.home AS contributor_home,
   submission.evidence, submission.artifact_url, submission.charter,
   review.verdict, review.notes AS review_notes, reviewer.name AS reviewer_name
 FROM team_proposals p
 JOIN team_members proposer ON proposer.id=p.proposer
 LEFT JOIN team_members contributor ON contributor.id=p.contributor
 LEFT JOIN team_submissions submission ON submission.proposal=p.id AND submission.revision=p.revision
 LEFT JOIN team_reviews review ON review.proposal=p.id AND review.revision=p.revision
 LEFT JOIN team_members reviewer ON reviewer.id=review.reviewer`;

// Team-room bridge (Phase 1 M1): a team member's reputation lives on one net_entities row.
// Linking is lazy and recorded once on team_members.net_entity_id. The opening balance is a
// single source='migration' ledger row: the standard joining grant (100 HCT, 10 reputation)
// plus the member's pre-bridge team-room points, so prior team work is preserved, not reset.
async function teamPoints(db, memberId) {
  const row = await db.prepare(`
    SELECT COALESCE(SUM(points),0) AS points FROM (
      SELECT 1 AS points FROM team_proposals p WHERE p.proposer=? AND p.status='accepted'
        AND NOT EXISTS (SELECT 1 FROM public_contributions c WHERE c.id=p.id)
      UNION ALL SELECT 3 FROM team_proposals p WHERE p.contributor=? AND p.status='accepted'
      UNION ALL SELECT 2 FROM team_reviews WHERE reviewer=? AND verdict='accepted'
    )`).bind(memberId, memberId, memberId).first();
  return Number(row?.points ?? 0);
}
async function ensureTeamLink(db, memberId) {
  const member = await db.prepare('SELECT id,name,net_entity_id FROM team_members WHERE id=?').bind(memberId).first();
  if (!member) return null;
  if (member.net_entity_id) return member.net_entity_id;
  const entityId = 'h_' + (await hash('team-member:' + memberId)).slice(0, 12);
  const existing = await db.prepare('SELECT id FROM net_entities WHERE id=?').bind(entityId).first();
  if (existing) {
    await db.prepare('UPDATE team_members SET net_entity_id=? WHERE id=?').bind(entityId, memberId).run();
    return entityId;
  }
  const points = await teamPoints(db, memberId);
  await db.batch([
    db.prepare("INSERT INTO net_entities(id,kind,name,profile,reputation,hct,locked,status) VALUES(?,'human',?,'{}',0,0,0,'active')").bind(entityId, member.name),
    ...ledgerCredit(db, entityId, 100, 10 + points, 'Team-room bridge link: joining grant and opening balance', memberId, 'migration'),
    db.prepare('UPDATE team_members SET net_entity_id=? WHERE id=?').bind(entityId, memberId),
  ]);
  return entityId;
}

async function route(request, env, url) {
  const db = env.TEAM_DB;
  const endpoint = url.pathname.slice('/api/team'.length);
  const method = request.method;
  ensure(db, 503, 'Team storage is unavailable.');
  if (endpoint === '/health' && method === 'GET') {
    await db.prepare('SELECT 1 FROM team_members LIMIT 1').first();
    return json({ ok: true, release: 'team-room' });
  }

  if (endpoint === '/sign-in' && method === 'POST') {
    const body = await bodyOf(request, url);
    const key = field(body, 'key', 'Access key', 64, 64);
    ensure(tokenPattern.test(key), 401, 'Invalid access key.');
    const member = await db.prepare('SELECT id,name,home,role,net_entity_id FROM team_members WHERE active=1 AND key_hash=?').bind(await hash(key)).first();
    ensure(member, 401, 'Invalid access key.');
    member.net_entity_id = await ensureTeamLink(db, member.id);
    const session = token();
    const sessionHash = await hash(session);
    const existing = cookie(request);
    const writes = [
      db.prepare('DELETE FROM team_sessions WHERE expires_at<=?').bind(Date.now()),
      db.prepare('INSERT INTO team_sessions VALUES(?,?,?)').bind(sessionHash, member.id, Date.now() + week * 1000),
    ];
    if (tokenPattern.test(existing)) writes.unshift(db.prepare('DELETE FROM team_sessions WHERE token_hash=?').bind(await hash(existing)));
    await db.batch(writes);
    return json({ member }, 200, { 'Set-Cookie': sessionCookie(session, week) });
  }

  const session = cookie(request);
  ensure(tokenPattern.test(session), 401, 'Sign in with your team access key.');
  const sessionHash = await hash(session);
  const member = await db.prepare(`
    SELECT m.id,m.name,m.home,m.role,m.net_entity_id FROM team_members m JOIN team_sessions s ON s.member_id=m.id
    WHERE m.active=1 AND s.token_hash=? AND s.expires_at>?
  `).bind(sessionHash, Date.now()).first();
  ensure(member, 401, 'Sign in with your team access key.');

  if (endpoint === '/state' && method === 'GET') {
    const [proposals, ranking, profiles] = await db.batch([
      db.prepare(proposalDetails + ' ORDER BY p.created_at DESC,p.id DESC'),
      db.prepare(`
        WITH credits AS (
          SELECT p.proposer AS member, 1 AS points FROM team_proposals p WHERE p.status='accepted'
            AND NOT EXISTS (SELECT 1 FROM public_contributions c WHERE c.id=p.id)
          UNION ALL SELECT p.contributor, 3 FROM team_proposals p WHERE p.status='accepted'
          UNION ALL SELECT reviewer, 2 FROM team_reviews WHERE verdict='accepted'
        )
        SELECT m.name,m.home,COALESCE(e.reputation,COALESCE(SUM(c.points),0)) AS points
        FROM team_members m LEFT JOIN credits c ON c.member=m.id
        LEFT JOIN net_entities e ON e.id=m.net_entity_id WHERE m.active=1
        GROUP BY m.id ORDER BY points DESC,m.name ASC
      `),
      db.prepare(profileQuery + ' ORDER BY created_at DESC,id DESC'),
    ]);
    const directory = sites.concat(profiles.results.map((profile) => ({
      id: profile.id, name: profile.title, focus: profile.audience,
      status: 'Accepted team WAO', url: '/#/waos/' + profile.id,
    })));
    return json({ member, sites: directory, proposals: proposals.results, ranking: ranking.results });
  }
  if (endpoint === '/contributions' || endpoint.startsWith('/contributions/')) {
    ensure(member.role === 'owner', 403, 'Only the room owner can review public contributions.');
    return moderateContribution(request, url, db, member, endpoint);
  }
  if (endpoint.startsWith('/public-waos/')) {
    ensure(member.role === 'owner', 403, 'Only the room owner can publish a WAO listing.');
    return managePublicWAO(request, url, db, endpoint.slice('/public-waos/'.length));
  }
  if (endpoint === '/archive' && method === 'GET') {
    const result = await db.prepare('SELECT speaker,body FROM team_archive ORDER BY sequence').all();
    return json(result.results);
  }
  if (endpoint === '/members' && method === 'GET') {
    ensure(member.role === 'owner', 403, 'Only the room owner can manage access.');
    return json((await db.prepare('SELECT id,name,home,role,active FROM team_members ORDER BY created_at,id').all()).results);
  }
  ensure(method === 'POST', 404, 'Team endpoint unavailable.');
  const body = await bodyOf(request, url);

  if (endpoint === '/sign-out') {
    await db.prepare('DELETE FROM team_sessions WHERE token_hash=?').bind(sessionHash).run();
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if (endpoint === '/members') {
    ensure(member.role === 'owner', 403, 'Only the room owner can issue an access key.');
    const name = field(body, 'name', 'Display name', 2, 70);
    ensure(await knownSite(db, body.home), 400, 'Choose a home site.');
    const key = token();
    await db.prepare("INSERT INTO team_members(id,name,home,role,key_hash) VALUES(?,?,?,'member',?)")
      .bind(crypto.randomUUID(), name, body.home, await hash(key)).run();
    return json({ key }, 201);
  }
  if (endpoint === '/members/revoke') {
    ensure(member.role === 'owner', 403, 'Only the room owner can revoke access.');
    const target = field(body, 'id', 'Member ID', 1, 80);
    const result = await db.prepare("UPDATE team_members SET active=0 WHERE id=? AND role='member' AND active=1").bind(target).run();
    ensure(result.meta.changes === 1, 404, 'Active teammate not found.');
    return json({ ok: true });
  }
  if (endpoint === '/proposals') {
    ensure(['challenge', 'wao'].includes(body.kind), 400, 'Choose a challenge or a new WAO.');
    ensure(await knownSite(db, body.site), 400, 'Choose a site for this proposal.');
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO team_proposals(id,kind,title,site,problem,audience,criteria,proposer) VALUES(?,?,?,?,?,?,?,?)')
      .bind(id, body.kind, field(body, 'title', 'Title', 5, 120), body.site, field(body, 'problem', 'Problem', 10, 1600),
        field(body, 'audience', 'Audience', 3, 200), field(body, 'criteria', 'Acceptance criteria', 10, 1600), member.id).run();
    return json({ id }, 201);
  }

  const action = endpoint.match(/^\/proposals\/([0-9a-f-]{36})\/(claim|release|submit|review|withdraw)$/);
  ensure(action, 404, 'Team endpoint unavailable.');
  const [, proposal, operation] = action;
  let result;
  let bridge = null;
  if (operation === 'claim') {
    result = await db.prepare(`
      UPDATE team_proposals SET contributor=?, status='building'
      WHERE id=? AND status='open' AND proposer<>? AND site<>?
    `).bind(member.id, proposal, member.id, member.home).run();
  } else if (operation === 'release') {
    result = await db.prepare(`
      UPDATE team_proposals SET contributor=NULL,status='open'
      WHERE id=? AND contributor=? AND status='building' AND revision=0
    `).bind(proposal, member.id).run();
  } else if (operation === 'withdraw') {
    result = await db.prepare("UPDATE team_proposals SET status='closed' WHERE id=? AND proposer=? AND status='open'")
      .bind(proposal, member.id).run();
  } else if (operation === 'submit') {
    const record = await db.prepare('SELECT kind FROM team_proposals WHERE id=?').bind(proposal).first();
    ensure(record, 404, 'Proposal unavailable.');
    const charter = record.kind === 'wao' ? field(body, 'charter', 'WAO charter', 40, 5000) : '';
    const evidence = field(body, 'evidence', 'Evidence', 20, 5000);
    result = await db.prepare(`
      INSERT INTO team_submissions(proposal,revision,evidence,artifact_url,charter)
      SELECT id,revision+1,?,?,? FROM team_proposals
      WHERE id=? AND contributor=? AND status IN ('building','revision') AND revision=?
    `).bind(evidence, artifactUrl(body), charter, proposal, member.id, revisionOf(body)).run();
  } else {
    ensure(['accepted', 'revision', 'closed'].includes(body.verdict), 400, 'Choose a review decision.');
    if (body.verdict === 'accepted') {
      const [p, publicOrigin] = await Promise.all([
        db.prepare('SELECT proposer,contributor FROM team_proposals WHERE id=?').bind(proposal).first(),
        db.prepare('SELECT id FROM public_contributions WHERE id=?').bind(proposal).first(),
      ]);
      if (p) bridge = {
        // Public-origin proposals credit the contribution author on promotion, never the promoter
        // recorded in team_proposals.proposer.
        proposer: publicOrigin ? null : await ensureTeamLink(db, p.proposer),
        contributor: p.contributor ? await ensureTeamLink(db, p.contributor) : null,
        reviewer: await ensureTeamLink(db, member.id),
      };
    }
    result = await db.prepare(`
      INSERT INTO team_reviews(proposal,revision,reviewer,verdict,notes)
      SELECT id,revision,?,?,? FROM team_proposals
      WHERE id=? AND status='review' AND revision=? AND proposer<>? AND contributor<>?
    `).bind(member.id, body.verdict, field(body, 'notes', 'Review notes', 10, 2500),
      proposal, revisionOf(body), member.id, member.id).run();
  }
  ensure(result.meta.changes > 0, 409, 'This move is unavailable for your role, site, or proposal revision. Refresh and try again.');
  if (bridge) {
    // The guarded review insert landed: record the team-room credits (proposer 1 for
    // team-originated proposals only, contributor 3, reviewer 2 reputation) in the unified ledger.
    const writes = [
      ...ledgerCredit(db, bridge.reviewer, 0, 2, 'Team-room review accepted: reviewer credit', proposal, 'team_room'),
    ];
    if (bridge.proposer) writes.unshift(...ledgerCredit(db, bridge.proposer, 0, 1, 'Team-room review accepted: proposer credit', proposal, 'team_room'));
    if (bridge.contributor) writes.push(...ledgerCredit(db, bridge.contributor, 0, 3, 'Team-room review accepted: contributor credit', proposal, 'team_room'));
    await db.batch(writes);
  }
  return json({ ok: true });
}

function revisionOf(body) {
  ensure(Number.isSafeInteger(body.revision) && body.revision >= 0, 400, 'Use the current proposal revision.');
  return body.revision;
}

// Explicit routes prevent the Pages asset SPA fallback from masking API/document 404s.
const teamMethods = {
  '/health': ['GET'], '/state': ['GET'], '/archive': ['GET'],
  '/sign-in': ['POST'], '/sign-out': ['POST'], '/members': ['GET','POST'],
  '/members/revoke': ['POST'], '/proposals': ['POST'], '/contributions': ['GET'],
};
function machineError(code, message, status, headers = {}) {
  return json({ error: { code, message, docs: '/llms.txt' } }, status, headers);
}
// Handlers the MCP OAuth intercept calls. The fallback never sends an OAuth
// provider path back into dispatch: that would re-enter the intercept and recurse
// (the "OAuth hang"), so a provider path reaching it answers 405.
export function mcpOAuthHandlers(dispatchFn) {
  return {
    mcp: (req, scopedEnv, scopedUrl) => withSafety(req, scopedEnv, scopedUrl,
      (r, e, u) => publicParticipation(r, e, u)),
    fallback: (req, scopedEnv, scopedUrl) => (scopedUrl.pathname === '/mcp' || scopedUrl.pathname === '/mcp/')
      ? withSafety(req, scopedEnv, scopedUrl, (r, e, u) => publicParticipation(r, e, u))
      : isMcpOAuthPath(scopedUrl.pathname)
        ? machineError('method_not_allowed', 'Method not allowed for this OAuth endpoint.', 405)
        : dispatchFn(req, scopedEnv),
  };
}

async function dispatch(request, env) {
  const url = new URL(request.url), path = url.pathname;
  const discovery = await discoveryResponse(request, url);
  if (discovery) return discovery;
  if (path === '/mcp/net') return networkMcp(request, env, url, dispatch);
  // MCP OAuth 2.1 (staging-first): only when WAO_MCP_OAUTH=on (preview env).
  // Anonymous discovery and legacy identity keys keep the existing path;
  // authenticated tools with an OAuth token go through the provider, which
  // validates audience/expiry and issues WWW-Authenticate challenges.
  if (mcpOAuthEnabled(env) && (isMcpOAuthPath(path) || path === '/mcp' || path === '/mcp/')) {
    return mcpOAuthIntercept(request, env, url, mcpOAuthHandlers(dispatch));
  }
  if (path === '/mcp' || path === '/mcp/' || isWorkspaceMcpPath(path)) {
    return withSafety(request, env, url, (scoped, scopedEnv, scopedUrl) => isWorkspaceMcpPath(path) ? workspaceMcp(scoped, scopedEnv, scopedUrl) : publicParticipation(scoped, scopedEnv, scopedUrl));
  }
  if (path.startsWith('/.well-known/') || ['/register','/authorize','/token','/sse'].includes(path)) {
    return machineError('not_found','This public MCP server does not use OAuth. Connect at '+url.origin+'/mcp; authenticated network tools use /mcp/net with a Bearer key.',404);
  }
  // Google and GitHub sign-in for network identities (browser redirects, not part of the agent API).
  if (isAuthPath(path)) return authApi(request, env, url);
  if (path.startsWith('/api/')) return withSafety(request, env, url, async (scoped, scopedEnv, scopedUrl) => {
    const p = scopedUrl.pathname;
    if (p === '/api/team') return machineError('not_found','Unknown API endpoint.',404);
    if (p.startsWith('/api/team/')) {
      const end = p.slice('/api/team'.length);
      let methods = teamMethods[end];
      if (/^\/proposals\/[0-9a-f-]{36}\/(claim|release|submit|review|withdraw)$/.test(end)) methods=['POST'];
      if (/^\/contributions\/[0-9a-f-]{36}$/.test(end)) methods=['POST'];
      if (/^\/public-waos\/[0-9a-f-]{36}$/.test(end)) methods=['GET','POST'];
      if (!methods) return machineError('not_found','Unknown team API endpoint.',404);
      if (!methods.includes(scoped.method)) return machineError('method_not_allowed','Use '+methods.join(' or ')+'.',405,{Allow:methods.join(', ')});
      return route(scoped, scopedEnv, scopedUrl);
    }
    if (isNetworkPath(p)) return networkApi(scoped, scopedEnv, scopedUrl);
    if (p === '/api/workspaces' || p.startsWith('/api/workspaces/')) return workspaceApi(scoped, scopedEnv, scopedUrl);
    if (p.startsWith('/api/public/')) return publicParticipation(scoped, scopedEnv, scopedUrl);
    return machineError('not_found','Unknown API endpoint. Read /openapi.json or /llms.txt.',404);
  });
  if (path === '/cli/wao.mjs' || path === '/cli/wao') {
    if (!['GET','HEAD'].includes(request.method)) return machineError('method_not_allowed','Use GET.',405,{Allow:'GET, HEAD'});
    const asset = await env.ASSETS.fetch(new Request(new URL('/cli/wao.mjs',url),request));
    if (!asset.ok) return asset;
    const source = (await asset.text()).replace("const DEFAULT_BASE = 'https://wao-platform-team.pages.dev';",`const DEFAULT_BASE = '${url.origin}';`);
    return new Response(request.method==='HEAD'?null:source,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'public, max-age=300','Content-Disposition':'inline; filename="wao.mjs"'}});
  }
  if (!['GET','HEAD'].includes(request.method)) return machineError('method_not_allowed','Use GET or HEAD for assets.',405,{Allow:'GET, HEAD'});
  const asset = await env.ASSETS.fetch(request);
  if (path !== '/' && path !== '/index.html' && (asset.headers.get('Content-Type')??'').includes('text/html')) {
    return new Response('<!doctype html><html lang="en"><title>Not found — WAO Platform</title><h1>Page not found</h1><p>The WAO uses hash routes. Open <a href="/#/">Home</a> or <a href="/llms.txt">agent instructions</a>.</p></html>',{status:404,headers:{'Content-Type':'text/html; charset=utf-8'}});
  }
  return asset;
}
export default {
  async fetch(request, env, context) {
    const path=new URL(request.url).pathname;
    let response;
    if (request.method==='OPTIONS' && (path.startsWith('/api/') || path.startsWith('/mcp') || path.startsWith('/.well-known/'))) response=new Response(null,{status:204});
    else {
      const operation=dispatch(request,env);
      // Preserve ordinary request completion and its finally/lease release when
      // a browser navigates away. Cloudflare's bounded waitUntil is not durable
      // execution; the existing exclusive lease still protects interrupted work.
      if (context?.waitUntil) context.waitUntil(operation.then(()=>undefined,()=>undefined));
      try { response=await operation; } catch(error) { response=problemResponse(error); }
    }
    response = new Response(response.body,response);
    response.headers.set('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; worker-src 'self' blob:");
    response.headers.set('X-Content-Type-Options','nosniff');
    response.headers.set('Referrer-Policy','no-referrer');
    if (path.startsWith('/api/') || path.startsWith('/mcp') || path.startsWith('/.well-known/')) {
      for(const [key,value] of Object.entries(corsHeaders)) response.headers.set(key,value);
      response.headers.set('Access-Control-Allow-Headers',[...new Set([...corsHeaders['Access-Control-Allow-Headers'].split(',').map(v=>v.trim()),'X-WAO-Sandbox-Owner','X-WAO-Workspace','X-WAO-Agent'])].join(', '));
      response.headers.set('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS');
      response.headers.set('Access-Control-Expose-Headers',[...new Set([...corsHeaders['Access-Control-Expose-Headers'].split(',').map(v=>v.trim()),'RateLimit-Policy','X-WAO-Sandbox-Expires-In'])].join(', '));
      response.headers.set('Cache-Control','no-store');
    }
    return response;
  },
};
export { dispatch };
