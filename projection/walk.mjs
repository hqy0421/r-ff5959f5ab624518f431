export function* walkPages(page, path = [], position = []) {
  if (!page) {
    return;
  }
  yield { page, path, position };
  for (const group of page.groups) {
    for (const [index, child] of group.pages.entries()) {
      const branch = { key: group.key, index };
      yield* walkPages(child, [...path, group.key], [...position, branch]);
    }
  }
}

export function listCells(document) {
  const cells = [];
  for (const { page, path, position } of walkPages(document.root)) {
    for (const cell of page.cells) {
      cells.push({
        cell,
        path: [...path, cell.key],
        position
      });
    }
  }
  return cells;
}

export function pageAt(document, position) {
  let page = document.root;
  for (const { key, index } of position) {
    if (!page || !Number.isSafeInteger(index) || index < 0) {
      return undefined;
    }
    const group = page.groups.find(entry => entry.key === key);
    if (!group || index >= group.pages.length) {
      return undefined;
    }
    page = group.pages[index];
  }
  return page;
}

export function pageOutline(document) {
  const outline = [];
  const visit = (page, position, title) => {
    if (!page) {
      return;
    }
    const local = page.cells.find(cell => cell.kind === 'text');
    outline.push({
      title: local?.value ?? title,
      position,
      cells: page.cells.length,
      sections: page.groups.length
    });
    for (const group of page.groups) {
      for (const [index, entry] of group.pages.entries()) {
        const next = [...position, { key: group.key, index }];
        visit(entry, next, group.label + ' ' + (index + 1));
      }
    }
  };
  visit(document.root, [], document.title);
  return outline;
}
