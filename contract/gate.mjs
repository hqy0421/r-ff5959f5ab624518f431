import { Inventory } from './inventory.mjs';

function supplyCheck(inventory, rule) {
  const actual = inventory.supplied(rule);
  return {
    type: 'supply',
    path: [...rule.path],
    kind: rule.kind,
    actual,
    limit: rule.minimum,
    pass: actual >= rule.minimum,
    label: rule.path.join(' / ') + ' · ' + rule.kind
  };
}

function ceiling(type, actual, limit, label) {
  return {
    type,
    label,
    actual,
    limit,
    pass: actual <= limit
  };
}

export function evaluateContract(contract, document) {
  const inventory = new Inventory(document);
  const checks = [
    {
      type: 'identity',
      label: '公开资料所属合同',
      actual: document.contract,
      limit: contract.id,
      pass: document.contract === contract.id
    },
    {
      type: 'nonempty',
      label: '至少一项可读内容',
      actual: inventory.cells,
      limit: 1,
      pass: inventory.cells > 0
    },
    ceiling('cells', inventory.cells, contract.limits.cells, '全刊披露格数'),
    ceiling('depth', inventory.depth, contract.limits.depth, '嵌套展区层数')
  ];
  for (const rule of contract.requirements) {
    checks.push(supplyCheck(inventory, rule));
  }
  const failed = checks.filter(check => !check.pass);
  return {
    eligible: failed.length === 0,
    failed: failed.length,
    checks,
    inventory: inventory.summary()
  };
}

export class ContractFailure extends Error {
  constructor(assessment) {
    const failures = assessment.checks.filter(check => !check.pass);
    super('发布合同未满足 · ' + failures.map(check => check.label).join('、'));
    this.name = 'ContractFailure';
    this.status = 409;
    this.checks = failures;
  }
}

export function requireEligible(contract, document) {
  const assessment = evaluateContract(contract, document);
  if (!assessment.eligible) {
    throw new ContractFailure(assessment);
  }
  return assessment;
}
