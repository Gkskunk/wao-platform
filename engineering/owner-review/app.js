'use strict';
const $ = s => document.querySelector(s);
const modal = $('dialog');
const statusLine = $('#status');
const labels = { approve:'Approve', decline:'Decline', revoke:'Revoke' };
const states = { approve:'Approved', decline:'Declined', revoke:'Revoked' };
let busy = false;
function add(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
async function request(body) {
  const response = await fetch('/fixture', {
    method:'POST', signal:AbortSignal.timeout(5000), body:JSON.stringify(body),
    headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + sessionStorage.getItem('mock') }
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}
function failure(e) {
  statusLine.textContent = e.message + ' Reload to check the latest receipt before retrying.';
  statusLine.focus();
}
async function review(row, choice) {
  if (busy) return;
  busy = true;
  const { id, version, digest, scope, name, action } = row;
  const bound = { id, version, digest, choice };
  try {
    const { nonce } = await request({ op:'challenge', ...bound });
    $('#title').textContent = labels[choice] + ' ' + name + '?';
    $('#summary').textContent = action + ' · v' + version + '. ' + scope + ' SHA-256: ' + digest;
    $('#confirm').textContent = 'Confirm ' + choice;
    modal.returnValue = '';
    const result = new Promise(resolve => modal.addEventListener('close', () => resolve(modal.returnValue), { once:true }));
    modal.showModal();
    if (await result !== 'yes') {
      await request({ op:'cancel', ...bound, nonce });
      statusLine.textContent = 'Cancelled. No decision recorded.';
      return;
    }
    const receipt = await request({ ...bound, op:'confirm', nonce, confirmed:true, key:crypto.randomUUID() });
    await render(name + ': ' + states[receipt.choice] + ' in mock only. Still inactive. ');
    statusLine.focus();
  } catch (e) { failure(e); }
  finally { busy = false; }
}
$('#cancel').onclick = () => modal.close();
$('#confirm').onclick = () => modal.close('yes');
async function render(message = '') {
  const rows = await request({ op:'list' });
  $('#cards').replaceChildren();
  statusLine.textContent = message + rows.filter(r => !r.receipts.length).length + ' awaiting review · Synthetic owner';
  for (const row of rows) {
    const card = add($('#cards'), 'article', '');
    card.dataset.entity = 'proposal';
    card.dataset.id = row.id;
    const last = row.receipts.at(-1);
    add(card, 'small', (last ? states[last.choice] : 'Pending') + ' / Inactive');
    add(card, 'h2', row.name).id = row.id;
    card.setAttribute('aria-labelledby', row.id);
    add(card, 'strong', row.action + ' · v' + row.version);
    add(card, 'p', row.scope);
    add(card, 'small', 'Evidence · synthetic');
    add(card, 'p', row.evidence);
    add(card, 'small', 'Proposal SHA-256');
    add(card, 'code', row.digest);
    const details = add(card, 'details', '');
    add(details, 'summary', 'Exact proposal & receipts (' + row.receipts.length + ')');
    const { receipts, digest, active, reputationChange, ...proposal } = row;
    add(details, 'pre', JSON.stringify(proposal));
    for (const receipt of receipts) add(details, 'pre', JSON.stringify(receipt, null, 2));
    const buttons = add(card, 'div', '');
    for (const choice of !last ? ['approve','decline'] : last.choice === 'approve' ? ['revoke'] : []) {
      const button = add(buttons, 'button', labels[choice]);
      button.dataset.action = choice;
      button.setAttribute('aria-label', labels[choice] + ' ' + row.name);
      if (choice === 'approve') button.className = 'primary';
      button.onclick = () => review(row, choice);
    }
  }
}
async function init() {
  const launch = location.hash.slice(1);
  history.replaceState(null, '', '/');
  if (launch) sessionStorage.setItem('mock', (await request({ op:'open', launch })).session);
  await render();
}
init().catch(failure);
