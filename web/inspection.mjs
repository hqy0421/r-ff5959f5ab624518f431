import {
  element, externalLink, heading, pageKey, paragraph, pathLabel,
  request, resource, selectField, table
} from './dom.mjs';

function auditRows(events) {
  return events.map(event => [
    event.occurrence.join(' / ') || '封面',
    pathLabel(event.path),
    event.origin,
    event.reason
  ]);
}

export function renderJournal(review) {
  const section = element('section', 'card');
  section.append(heading(2, '装订记录'));
  const reasons = new Map(review.journal.reasons.map(entry => [entry.code, entry.description]));
  reasons.set('public', '已采用的公开取值');
  const options = [
    { id: 'all', label: '所有记录' },
    ...[...reasons.entries()].map(([id, label]) => ({ id, label }))
  ];
  const input = element('input');
  input.type = 'search';
  input.placeholder = '按栏目、底稿或来源查找';
  input.setAttribute('aria-label', '搜索装订记录');
  const results = element('div');
  const footer = element('div', 'actions');
  let reason = 'all';
  let offset = 0;
  const pageSize = 30;
  const render = () => {
    const term = input.value.trim().toLowerCase();
    const filtered = review.journal.events.filter(event => {
      if (reason !== 'all' && event.reason !== reason) {
        return false;
      }
      const search = [event.page, event.origin, ...event.path, ...event.occurrence];
      return !term || search.some(part => part.toLowerCase().includes(term));
    });
    const page = filtered.slice(offset, offset + pageSize);
    results.replaceChildren(table(['装订页位', '读者路径', '底稿来源', '处理原因'], auditRows(page), '没有匹配记录。'));
    const previous = element('button', 'secondary', '上一页');
    const next = element('button', 'secondary', '下一页');
    previous.disabled = offset === 0;
    next.disabled = offset + pageSize >= filtered.length;
    previous.onclick = () => {
      offset = Math.max(0, offset - pageSize);
      render();
    };
    next.onclick = () => {
      offset += pageSize;
      render();
    };
    const count = page.length ? (offset + 1) + '–' + (offset + page.length) : '0';
    footer.replaceChildren(previous, paragraph(count + ' / ' + filtered.length), next);
  };
  input.addEventListener('input', () => {
    offset = 0;
    render();
  });
  const picker = selectField('处理原因', options, reason, id => {
    reason = id;
    offset = 0;
    render();
  });
  section.append(picker, input, results, footer);
  render();
  return section;
}

function previewCells(page) {
  const rows = page.cells.map(cell => {
    let value = cell.value;
    if (cell.kind === 'lines') {
      const list = element('ul');
      for (const line of cell.value) {
        list.append(element('li', '', line));
      }
      value = list;
    } else if (cell.kind === 'flag') {
      value = cell.value ? '是' : '否';
    } else if (cell.kind === 'range') {
      value = cell.value[0] + '–' + cell.value[1];
    }
    return [cell.label, value];
  });
  return table(['公开栏名', '读者所见'], rows, '本页仅装入下级展区。');
}

export function renderPages(review, selection) {
  const panel = element('section', 'card');
  panel.append(heading(2, '公开分页校样'));
  if (!review.outline.length) {
    panel.append(paragraph('本次装订没有公开页面。', 'empty'));
    return panel;
  }
  const options = review.outline.map(item => ({
    id: pageKey(item.position),
    label: '　'.repeat(item.position.length) + item.title
  }));
  const content = element('div');
  let latest = 0;
  const activate = async position => {
    const ticket = ++latest;
    content.replaceChildren(paragraph('正在读取公开页…'));
    try {
      const page = await request(resource('/api/page', selection, { page: position }));
      if (ticket !== latest) {
        return;
      }
      const groups = page.groups.map(group => [group.label, group.pages]);
      content.replaceChildren(previewCells(page));
      if (groups.length) {
        content.append(table(['下级展区', '页数'], groups, ''));
      }
    } catch (error) {
      if (ticket === latest) {
        content.replaceChildren(paragraph(error.message, 'error'));
      }
    }
  };
  const picker = selectField('页位', options, options[0].id, activate);
  panel.append(picker, content);
  activate(options[0].id);
  return panel;
}

export function currentPageLinks(review, selection) {
  const container = element('section', 'card');
  container.append(heading(3, '读者页位'));
  if (!review.matchesCurrent) {
    container.append(paragraph('签发与当前校样一致的版本后可从此打开对应页位。', 'empty'));
    return container;
  }
  const list = element('ul', 'page-list');
  for (const page of review.outline) {
    const li = element('li');
    const url = resource('/read/page', selection, { page: pageKey(page.position) });
    li.append(externalLink(page.title, url));
    list.append(li);
  }
  container.append(list);
  return container;
}
