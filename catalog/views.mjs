import { identifier, plainText, readRows } from './shape.mjs';

function readField(row, location) {
  return {
    type: 'field',
    field: identifier(row.field, location + '.field'),
    as: identifier(row.as, location + '.as')
  };
}

function readBranch(row, location) {
  return {
    type: 'branch',
    slot: identifier(row.slot, location + '.slot'),
    view: identifier(row.view, location + '.view'),
    as: identifier(row.as, location + '.as'),
    label: plainText(row.label, location + '.label', 100)
  };
}

export function readViews(raw) {
  return readRows(raw, 'views', (row, location) => {
    const fields = readRows(row.fields, location + '.fields', readField, 100);
    const children = readRows(row.children, location + '.children', readBranch, 40);
    return {
      id: identifier(row.id, location + '.id'),
      schema: identifier(row.schema, location + '.schema'),
      fields,
      children
    };
  }, 200);
}

export function occupiedNames(view) {
  const counts = new Map();
  for (const item of [...view.fields, ...view.children]) {
    counts.set(item.as, (counts.get(item.as) ?? 0) + 1);
  }
  return counts;
}

export function describeViewTree(edition, viewId) {
  const entries = [];
  const walk = (id, path, ancestors) => {
    const result = edition.view(id);
    if (result.status !== 'found' || ancestors.includes(id)) {
      entries.push({
        path, type: 'unresolved', view: id,
        reason: result.status === 'found' ? 'recursive' : result.status
      });
      return;
    }
    const view = result.item;
    const counts = occupiedNames(view);
    for (const item of [...view.fields, ...view.children]) {
      if (entries.length >= 300) {
        return;
      }
      const next = [...path, item.as];
      const entry = {
        path: next,
        type: item.type,
        view: id,
        schema: view.schema,
        ambiguous: counts.get(item.as) !== 1
      };
      if (item.type === 'field') {
        entry.field = item.field;
        const definition = edition.definition(view.schema, item.field);
        entry.definition = definition.status;
        if (definition.status === 'found') {
          entry.kind = definition.item.kind;
          entry.permission = definition.item.visibility;
        }
      } else {
        entry.target = item.view;
      }
      entries.push(entry);
      if (item.type === 'branch' && !entry.ambiguous && path.length < 15) {
        walk(item.view, next, [...ancestors, id]);
      }
    }
  };
  walk(viewId, [], []);
  return entries;
}
