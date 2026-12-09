export function element(tag, className, text) {
  const item = document.createElement(tag);
  if (className) {
    item.className = className;
  }
  if (text !== undefined) {
    item.textContent = String(text);
  }
  return item;
}

export function heading(level, title) {
  return element('h' + level, '', title);
}

export function paragraph(message, className = '') {
  return element('p', className, message);
}

export function externalLink(title, url) {
  const link = element('a', 'action-link', title);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

export function button(title, handler, className = 'secondary') {
  const node = element('button', className, title);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

export function selectField(title, values, current, onChange) {
  const label = element('label', 'field');
  const caption = element('span', '', title);
  const select = element('select');
  select.setAttribute('aria-label', title);
  for (const value of values) {
    const option = element('option', '', value.label);
    option.value = value.id;
    option.disabled = Boolean(value.disabled);
    option.selected = value.id === current;
    select.append(option);
  }
  select.addEventListener('change', () => onChange(select.value));
  label.append(caption, select);
  return label;
}

export function table(labels, rows, emptyMessage) {
  if (!rows.length) {
    return paragraph(emptyMessage, 'empty');
  }
  const scroll = element('div', 'table-scroll');
  const node = element('table');
  const head = node.createTHead().insertRow();
  for (const label of labels) {
    const cell = element('th', '', label);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = node.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) {
        cell.append(value);
      } else {
        cell.textContent = String(value);
      }
    }
  }
  scroll.append(node);
  return scroll;
}

export function stat(label, value) {
  const item = element('div', 'stat');
  item.append(element('dt', '', label), element('dd', '', value));
  return item;
}

export function statusBadge(pass, good = '符合', bad = '待处理') {
  return element('span', pass ? 'status good' : 'status bad', pass ? good : bad);
}

export function pathLabel(path) {
  return path.length ? path.join(' / ') : '封面';
}

export function pageKey(position) {
  return position.map(step => step.key + '@' + step.index).join('/');
}

export function resource(path, selection, extra = {}) {
  const params = new URLSearchParams({
    edition: selection.key,
    contract: selection.contract,
    ...extra
  });
  return path + '?' + params;
}

export async function request(url, body) {
  const options = { cache: 'no-store' };
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error ?? '本机请求未完成');
  }
  return result;
}
