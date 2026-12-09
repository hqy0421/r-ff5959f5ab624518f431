import { InputError } from '../catalog/shape.mjs';
import { occupiedNames } from '../catalog/views.mjs';
import { authorizeField, authorizeLinks, authorizePage } from '../policy/access.mjs';
import { Journal } from './journal.mjs';

function rootContext(edition, contract) {
  return {
    nodeId: edition.root,
    viewId: contract.view,
    path: [],
    occurrence: [],
    ancestors: new Set()
  };
}

function readCells(edition, node, view, counts, context, journal) {
  const cells = [];
  for (const binding of view.fields) {
    if (counts.get(binding.as) > 1) {
      journal.record('hold', context, binding.as, binding.field, 'name-conflict');
      continue;
    }
    const result = authorizeField(edition, node, binding);
    if (!result.allowed) {
      journal.rejected(context, binding.as, result);
      continue;
    }
    cells.push(result.cell);
    journal.record('allow', context, binding.as, binding.field, 'public');
  }
  return cells;
}

export function composeDocument(edition, contract) {
  const journal = new Journal();
  let visited = 0;
  const visit = context => {
    visited += 1;
    if (visited > 2500 || context.path.length > 16 || journal.events.length > 20000) {
      throw new InputError('composition', '本次装订超过本机单期审查容量');
    }
    const pair = context.nodeId + '/' + context.viewId;
    if (context.ancestors.has(pair)) {
      journal.record('hold', context, undefined, context.nodeId, 'cycle');
      return null;
    }
    const access = authorizePage(edition, context.nodeId, context.viewId);
    if (!access.allowed) {
      journal.rejected(context, undefined, access);
      return null;
    }
    const { node, view } = access;
    const counts = occupiedNames(view);
    const cells = readCells(edition, node, view, counts, context, journal);
    const groups = [];
    const ancestors = new Set(context.ancestors).add(pair);
    journal.unselected(node, view, context);
    for (const binding of view.children) {
      if (counts.get(binding.as) > 1) {
        journal.record('hold', context, binding.as, binding.slot, 'name-conflict');
        continue;
      }
      const pages = [];
      const decisions = authorizeLinks(node, binding);
      for (const [index, decision] of decisions.entries()) {
        if (!decision.allowed) {
          journal.rejected(context, binding.as, decision);
          continue;
        }
        const child = visit({
          nodeId: decision.target,
          viewId: binding.view,
          path: [...context.path, binding.as],
          occurrence: [...context.occurrence, binding.as + '@' + index],
          ancestors
        });
        if (child) {
          pages.push(child);
        }
      }
      if (pages.length) {
        groups.push({
          key: binding.as,
          label: binding.label,
          pages
        });
      }
    }
    if (!cells.length && !groups.length) {
      journal.record('hold', context, undefined, node.id, 'empty-page');
      return null;
    }
    return { cells, groups };
  };
  const root = visit(rootContext(edition, contract));
  return {
    document: {
      format: 'disclosure/1',
      contract: contract.id,
      title: contract.label,
      root
    },
    journal: journal.report()
  };
}
