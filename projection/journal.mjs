const descriptions = {
  'node-missing': '引用的底稿不存在',
  'node-ambiguous': '同号底稿有多份',
  'node-withheld': '底稿没有公开许可',
  'view-missing': '子视图缺失',
  'view-ambiguous': '同号视图有多份',
  'schema-mismatch': '底稿类别与栏目不匹配',
  'definition-missing': '字段没有字典条目',
  'definition-ambiguous': '字段字典尚未定稿',
  'definition-withheld': '字段字典限制公开',
  'value-missing': '这份底稿没有该字段',
  'value-ambiguous': '字段有多份取值',
  'value-withheld': '此处取值没有公开许可',
  'value-type': '取值与公开类型不同',
  'value-blank': '取值没有可读内容',
  'value-size': '取值超出单栏容量',
  'link-withheld': '此引用没有公开许可',
  'link-ambiguous': '同一关系重复引用',
  'name-conflict': '多个声明占用同一读者栏目',
  'cycle': '此装订分支形成回环',
  'empty-page': '整页没有可公开内容',
  'unbound-value': '当前视图未选择该字段',
  'unbound-link': '当前视图未选择该关系'
};

export class Journal {
  constructor() {
    this.events = [];
    this.totals = new Map();
    this.withheld = 0;
    this.accepted = 0;
  }

  record(action, context, key, origin, reason) {
    const event = {
      action,
      page: context.nodeId,
      occurrence: [...context.occurrence],
      path: key ? [...context.path, key] : [...context.path],
      origin,
      reason
    };
    this.events.push(event);
    if (action === 'allow') {
      this.accepted += 1;
    } else {
      this.withheld += 1;
      this.totals.set(reason, (this.totals.get(reason) ?? 0) + 1);
    }
  }

  rejected(context, key, decision) {
    this.record('hold', context, key, decision.origin, decision.reason);
  }

  unselected(node, view, context) {
    const selectedFields = new Set(view.fields.map(binding => binding.field));
    for (const key of node.values.keys()) {
      if (!selectedFields.has(key)) {
        this.record('omit', context, undefined, key, 'unbound-value');
      }
    }
    const selectedLinks = new Set(view.children.map(binding => binding.slot));
    for (const key of node.links.keys()) {
      if (!selectedLinks.has(key)) {
        this.record('omit', context, undefined, key, 'unbound-link');
      }
    }
  }

  report() {
    const reasons = Array.from(this.totals, ([code, count]) => ({
      code,
      count,
      description: descriptions[code]
    }));
    reasons.sort((left, right) => right.count - left.count || left.code.localeCompare(right.code));
    return {
      accepted: this.accepted,
      withheld: this.withheld,
      reasons,
      events: this.events.map(event => ({
        ...event,
        path: [...event.path],
        occurrence: [...event.occurrence]
      }))
    };
  }
}
