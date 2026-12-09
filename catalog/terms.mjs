import {
  InputError, identifier, integerAt, kindAt, objectAt, pathAt, plainText, readRows
} from './shape.mjs';

function readMinimum(row, location) {
  return {
    path: pathAt(row.path, location + '.path'),
    kind: kindAt(row.kind, location + '.kind'),
    minimum: integerAt(row.minimum, location + '.minimum', 1, 5000)
  };
}

export function readContracts(raw) {
  return readRows(raw, 'contracts', (row, location) => {
    const limits = objectAt(row.limits, location + '.limits');
    const requirements = readRows(
      row.requirements, location + '.requirements', readMinimum, 80
    );
    const paths = new Set();
    for (const rule of requirements) {
      const key = rule.path.join('/');
      if (paths.has(key)) {
        throw new InputError(location, '同一栏目不能有两项独立最低数量');
      }
      paths.add(key);
    }
    return {
      id: identifier(row.id, location + '.id'),
      label: plainText(row.label, location + '.label', 100),
      view: identifier(row.view, location + '.view'),
      requirements,
      limits: {
        cells: integerAt(limits.cells, location + '.limits.cells', 1, 5000),
        depth: integerAt(limits.depth, location + '.limits.depth', 0, 15)
      }
    };
  }, 100);
}

export function describeContract(contract) {
  return {
    id: contract.id,
    label: contract.label,
    view: contract.view,
    limits: { ...contract.limits },
    requirements: contract.requirements.map(rule => ({
      path: [...rule.path],
      kind: rule.kind,
      minimum: rule.minimum
    }))
  };
}
