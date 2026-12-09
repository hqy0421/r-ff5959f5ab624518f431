import { textValue } from '../policy/values.mjs';
import { listCells } from '../projection/walk.mjs';

function byAddress(document) {
  const map = new Map();
  for (const row of listCells(document)) {
    const address = row.position.map(step => step.key + '[' + step.index + ']');
    address.push(row.cell.key);
    map.set(address.join('/'), row);
  }
  return map;
}

function changed(before, after) {
  if (!before) {
    return 'added';
  }
  if (!after) {
    return 'removed';
  }
  if (before.kind !== after.kind) {
    return 'retyped';
  }
  if (JSON.stringify(before.value) !== JSON.stringify(after.value)) {
    return 'edited';
  }
  if (before.label !== after.label) {
    return 'relabeled';
  }
  return 'same';
}

function excerpt(cell) {
  if (!cell) {
    return null;
  }
  return {
    kind: cell.kind,
    label: cell.label,
    text: textValue(cell)
  };
}

export function compareDocuments(previous, next) {
  const left = byAddress(previous);
  const right = byAddress(next);
  const addresses = new Set([...left.keys(), ...right.keys()]);
  const totals = {
    same: 0,
    added: 0,
    removed: 0,
    retyped: 0,
    edited: 0,
    relabeled: 0
  };
  const changes = [];
  for (const address of addresses) {
    const before = left.get(address)?.cell;
    const after = right.get(address)?.cell;
    const type = changed(before, after);
    totals[type] += 1;
    if (type !== 'same') {
      changes.push({
        address,
        type,
        before: excerpt(before),
        after: excerpt(after)
      });
    }
  }
  return {
    previous: previous.title,
    next: next.title,
    totals,
    changes
  };
}
