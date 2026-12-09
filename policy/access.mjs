import { lookup } from '../catalog/shape.mjs';
import { inspectValue } from './values.mjs';

function rejected(reason, origin) {
  return { allowed: false, reason, origin };
}

export function authorizePage(edition, nodeId, viewId) {
  const node = edition.node(nodeId);
  if (node.status !== 'found') {
    return rejected('node-' + node.status, nodeId);
  }
  if (node.item.visibility !== 'public') {
    return rejected('node-withheld', nodeId);
  }
  const view = edition.view(viewId);
  if (view.status !== 'found') {
    return rejected('view-' + view.status, viewId);
  }
  if (view.item.schema !== node.item.schema) {
    return rejected('schema-mismatch', viewId);
  }
  return {
    allowed: true,
    node: node.item,
    view: view.item
  };
}

export function authorizeField(edition, node, binding) {
  const definition = edition.definition(node.schema, binding.field);
  if (definition.status !== 'found') {
    return rejected('definition-' + definition.status, binding.field);
  }
  if (definition.item.visibility !== 'public') {
    return rejected('definition-withheld', binding.field);
  }
  const match = lookup(node.values, binding.field);
  if (match.status !== 'found') {
    return rejected('value-' + match.status, binding.field);
  }
  if (match.item.visibility !== 'public') {
    return rejected('value-withheld', binding.field);
  }
  const kind = definition.item.kind;
  const checked = inspectValue(kind, match.item.value);
  if (!checked.ok) {
    return rejected('value-' + checked.reason, binding.field);
  }
  return {
    allowed: true,
    cell: {
      key: binding.as,
      label: definition.item.label,
      kind,
      value: checked.value
    }
  };
}

export function authorizeLinks(node, binding) {
  const links = node.links.get(binding.slot) ?? [];
  const targets = new Map();
  for (const link of links) {
    targets.set(link.target, (targets.get(link.target) ?? 0) + 1);
  }
  return links.map(link => {
    if (targets.get(link.target) > 1) {
      return rejected('link-ambiguous', link.target);
    }
    if (link.visibility !== 'public') {
      return rejected('link-withheld', link.target);
    }
    return { allowed: true, target: link.target };
  });
}
