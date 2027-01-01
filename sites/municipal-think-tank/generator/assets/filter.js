const input = document.getElementById('filter'), count = document.getElementById('count');
const plain = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const groups = [...document.querySelectorAll('.group')].map(el => ({ el, items: [...el.querySelectorAll('li')].map(li => [li, plain(li.textContent)]) }));
input.closest('label').hidden = false;
input.addEventListener('input', () => {
  const q = plain(input.value.trim());
  let shown = 0;
  for (const g of groups) {
    let n = 0;
    for (const [li, text] of g.items) { li.hidden = !text.includes(q); if (!li.hidden) n++; }
    g.el.hidden = !n; shown += n;
  }
  count.textContent = q ? `${shown.toLocaleString('en-US')} ${shown === 1 ? 'match' : 'matches'}` : '';
});
