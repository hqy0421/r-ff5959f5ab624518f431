import {
  InputError, identifier, integerAt, kindAt, lookup,
  objectAt, permissionAt, plainText, readRows, uniqueIndex
} from './shape.mjs';
import { readViews } from './views.mjs';
import { readContracts } from './terms.mjs';

function readDefinition(row, location) {
  return {
    schema: identifier(row.schema, location + '.schema'),
    field: identifier(row.field, location + '.field'),
    label: plainText(row.label, location + '.label', 100),
    kind: kindAt(row.kind, location + '.kind'),
    visibility: permissionAt(row.visibility, location + '.visibility')
  };
}

function readValue(row, location) {
  return {
    field: identifier(row.field, location + '.field'),
    visibility: permissionAt(row.visibility, location + '.visibility'),
    value: structuredClone(row.value)
  };
}

function readLink(row, location) {
  return {
    slot: identifier(row.slot, location + '.slot'),
    target: identifier(row.target, location + '.target'),
    visibility: permissionAt(row.visibility, location + '.visibility')
  };
}

function readNode(row, location) {
  const values = readRows(row.values, location + '.values', readValue, 150);
  const links = readRows(row.links, location + '.links', readLink, 150);
  return {
    id: identifier(row.id, location + '.id'),
    schema: identifier(row.schema, location + '.schema'),
    visibility: permissionAt(row.visibility, location + '.visibility'),
    values: uniqueIndex(values, entry => entry.field),
    links: uniqueIndex(links, entry => entry.slot)
  };
}

export class Edition {
  constructor(raw) {
    const input = objectAt(raw, 'edition');
    this.id = identifier(input.id, 'edition.id');
    this.revision = integerAt(input.revision, 'edition.revision', 1, 1000000);
    this.name = plainText(input.name, 'edition.name', 120);
    this.root = identifier(input.root, 'edition.root');
    const definitions = readRows(input.dictionary, 'dictionary', readDefinition);
    const nodes = readRows(input.nodes, 'nodes', readNode);
    const views = readViews(input.views);
    const contracts = readContracts(input.contracts);
    this.definitions = uniqueIndex(definitions, item => item.schema + '/' + item.field);
    this.nodes = uniqueIndex(nodes, item => item.id);
    this.views = uniqueIndex(views, item => item.id);
    this.contracts = uniqueIndex(contracts, item => item.id);
    if (!this.contracts.size) {
      throw new InputError('contracts', '底稿至少需要一份发布合同');
    }
  }

  definition(schema, field) {
    return lookup(this.definitions, schema + '/' + field);
  }

  node(id) {
    return lookup(this.nodes, id);
  }

  view(id) {
    return lookup(this.views, id);
  }

  contract(id) {
    const result = lookup(this.contracts, id);
    if (result.status === 'missing') {
      throw new InputError('contract', '没有指定的合同');
    }
    if (result.status === 'ambiguous') {
      throw new InputError('contract', '同号合同未定稿');
    }
    return result.item;
  }

  summary() {
    const contracts = [];
    for (const [id, group] of this.contracts) {
      const ambiguous = group.length > 1;
      contracts.push({
        id,
        label: ambiguous ? id : group[0].label,
        ambiguous
      });
    }
    return {
      id: this.id,
      name: this.name,
      revision: this.revision,
      nodes: this.nodes.size,
      views: this.views.size,
      contracts
    };
  }
}
