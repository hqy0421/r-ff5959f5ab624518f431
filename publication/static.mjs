import { textValue } from '../policy/values.mjs';

function escapeText(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderValue(cell) {
  if (cell.kind === 'lines') {
    const items = cell.value.map(line => '<li>' + escapeText(line) + '</li>');
    return '<ul>' + items.join('') + '</ul>';
  }
  return escapeText(textValue(cell));
}

function renderPage(page, depth) {
  const elements = ['<article class="sheet">'];
  if (page.cells.length) {
    elements.push('<dl>');
    for (const cell of page.cells) {
      elements.push(
        '<div class="entry" data-column="' + escapeText(cell.key) + '">',
        '<dt>' + escapeText(cell.label) + '</dt>',
        '<dd>' + renderValue(cell) + '</dd>',
        '</div>'
      );
    }
    elements.push('</dl>');
  }
  for (const group of page.groups) {
    const level = Math.min(6, depth + 2);
    elements.push(
      '<section>',
      '<h' + level + '>' + escapeText(group.label) + '</h' + level + '>'
    );
    for (const child of group.pages) {
      elements.push(renderPage(child, depth + 1));
    }
    elements.push('</section>');
  }
  elements.push('</article>');
  return elements.join('\n');
}

const readerStyle = `
:root { color-scheme: light; font: 17px/1.65 Georgia, "Microsoft YaHei", serif; color: #253529; }
body { margin: 0; background: #f4f2e9; }
main { margin: auto; max-width: 54rem; padding: 3rem clamp(1rem, 5vw, 4rem); }
h1 { font-size: clamp(2rem, 6vw, 4rem); line-height: 1.12; letter-spacing: -.04em; }
h2, h3, h4 { border-top: 1px solid #bdc9b7; padding-top: .8rem; }
.sheet { margin: .7rem 0; }
section > .sheet { padding: .2rem 1.2rem; border-left: 3px solid #bbcaad; }
.entry { display: grid; grid-template-columns: minmax(6rem, 1fr) 3fr; gap: 1rem; padding: .5rem 0; }
dt { color: #596452; font-size: .9rem; }
dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
ul { padding-left: 1.3rem; margin: 0; }
@media print { body { background: white; } .entry { break-inside: avoid; } }
`.trim();

export function renderStatic(document) {
  const title = escapeText(document.title);
  const content = document.root
    ? renderPage(document.root, 0)
    : '<p>本版暂无可公开的栏目。</p>';
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>' + title + '</title>',
    '<style>' + readerStyle + '</style>',
    '</head>',
    '<body><main>',
    '<h1>' + title + '</h1>',
    content,
    '</main></body>',
    '</html>',
    ''
  ].join('\n');
}
