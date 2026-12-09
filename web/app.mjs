import { button, element, paragraph, request, resource, selectField } from './dom.mjs';
import { renderGaps, renderLayout, renderReview } from './review-panel.mjs';
import { renderJournal, renderPages } from './inspection.mjs';
import { renderShelf } from './shelf-panel.mjs';

const controls = document.querySelector('#controls');
const messages = document.querySelector('#messages');
const body = document.querySelector('#panel');
const nav = document.querySelector('#navigation');
const tabs = new Map([
  ['review', '合同预检'],
  ['pages', '分页校样'],
  ['inspection', '装订审查'],
  ['shelf', '签发版库']
]);
const session = {
  editions: [],
  key: '',
  contract: '',
  tab: 'review',
  review: null,
  requestId: 0,
  busy: false
};

function notice(text, bad = false) {
  messages.className = bad ? 'notice error' : 'notice';
  messages.textContent = text;
}

function selection() {
  return { key: session.key, contract: session.contract };
}

function renderNav() {
  const items = [];
  for (const [id, label] of tabs) {
    const item = button(label, () => {
      session.tab = id;
      renderNav();
      renderPanel();
    }, 'tab');
    item.id = 'tab-' + id;
    item.setAttribute('aria-current', id === session.tab ? 'page' : 'false');
    items.push(item);
  }
  nav.replaceChildren(...items);
}

function renderPanel() {
  if (!session.review) {
    body.replaceChildren(paragraph('正在准备本次预检…', 'empty'));
    return;
  }
  const review = session.review;
  switch (session.tab) {
    case 'review':
      body.replaceChildren(renderReview(review, selection()), renderGaps(review));
      break;
    case 'inspection':
      body.replaceChildren(renderJournal(review), renderLayout(review));
      break;
    case 'pages':
      body.replaceChildren(renderPages(review, selection()));
      break;
    case 'shelf':
      body.replaceChildren(renderShelf(review, selection(), changeShelf, session.busy));
      break;
  }
}

function renderControls() {
  const current = session.editions.find(item => item.key === session.key);
  const editions = session.editions.map(item => ({
    id: item.key,
    label: item.name + ' · 修次 ' + item.revision
  }));
  const contracts = current.contracts.map(item => ({
    id: item.id,
    label: item.label,
    disabled: item.ambiguous
  }));
  controls.replaceChildren(
    selectField('编辑底稿', editions, session.key, key => chooseEdition(key)),
    selectField('发布合同', contracts, session.contract, contract => {
      session.contract = contract;
      reload();
    })
  );
}

function chooseEdition(key) {
  const edition = session.editions.find(item => item.key === key);
  const available = edition.contracts.filter(item => !item.ambiguous);
  session.key = key;
  if (!available.some(item => item.id === session.contract)) {
    session.contract = available[0]?.id ?? '';
  }
  renderControls();
  return reload();
}

async function reload(message) {
  const id = ++session.requestId;
  session.review = null;
  renderPanel();
  if (!session.contract) {
    body.replaceChildren(paragraph('这份修次的合同尚未定稿。'));
    notice('');
    return;
  }
  notice('正在装订…');
  try {
    const review = await request(resource('/api/review', selection()));
    if (id !== session.requestId) {
      return;
    }
    session.review = review;
    renderPanel();
    notice(message ?? '');
    document.documentElement.dataset.ready = String(id);
  } catch (error) {
    if (id === session.requestId) {
      body.replaceChildren(paragraph('无法装订这份底稿。', 'empty'));
      notice(error.message, true);
    }
  }
}

async function changeShelf(operation, payload) {
  if (session.busy) {
    return;
  }
  const selected = selection();
  session.busy = true;
  renderPanel();
  try {
    const result = await request(resource('/api/' + operation, selected), payload);
    if (session.key === selected.key && session.contract === selected.contract) {
      const message = operation === 'issue'
        ? '当前签发为第 ' + result.issue.number + ' 期。'
        : '已撤回所选期次。';
      await reload(message);
    }
  } catch (error) {
    if (session.key === selected.key && session.contract === selected.contract) {
      await reload();
      notice(error.message, true);
    }
  } finally {
    session.busy = false;
    renderPanel();
  }
}

async function importRevision(file) {
  if (!file) {
    return;
  }
  try {
    if (file.size > 1500000) {
      throw new Error('请选择不超过 1.5 MB 的底稿。');
    }
    const raw = JSON.parse(await file.text());
    const added = await request('/api/library', raw);
    session.editions = await request('/api/library');
    await chooseEdition(added.key);
  } catch (error) {
    notice('导入未完成 · ' + error.message, true);
  }
}

async function start() {
  renderNav();
  document.querySelector('#import').addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';
    importRevision(file);
  });
  try {
    session.editions = await request('/api/library');
    await chooseEdition(session.editions[0].key);
  } catch (error) {
    notice(error.message, true);
  }
}

start();
