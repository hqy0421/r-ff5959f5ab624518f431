import { InputError, identifier, integerAt, listAt, objectAt } from '../catalog/shape.mjs';

export function editionQuery(params) {
  const key = params.get('edition');
  if (!key || !/^[a-z][a-z0-9-]{0,47}@[1-9]\d{0,6}$/.test(key)) {
    throw new InputError('edition', '请选择本机底稿修次');
  }
  return {
    key,
    contractId: identifier(params.get('contract'), 'contract')
  };
}

export function readNumber(params) {
  const raw = params.get('number');
  if (raw === null) {
    return undefined;
  }
  if (!/^[1-9]\d{0,7}$/.test(raw)) {
    throw new InputError('number', '期次必须是正整数');
  }
  return Number(raw);
}

export function readPosition(params) {
  const text = params.get('page') ?? '';
  if (!text) {
    return [];
  }
  return listAt(text.split('/'), 'page', 16).map(part => {
    const match = /^([a-z][a-z0-9-]{0,47})@(\d{1,3})$/.exec(part);
    if (!match) {
      throw new InputError('page', '分页位置缺少栏目或页序');
    }
    return {
      key: identifier(match[1], 'group'),
      index: integerAt(Number(match[2]), 'index', 0, 149)
    };
  });
}

export function readChange(body) {
  const request = objectAt(body, '签发操作');
  if (typeof request.token !== 'string' || !/^[a-f0-9]{64}$/.test(request.token)) {
    throw new InputError('token', '请选择当前预检版');
  }
  return request.token;
}

export function readWithdrawal(body) {
  const request = objectAt(body, '撤回操作');
  return {
    number: integerAt(request.number, 'number', 1, 100000000),
    generation: integerAt(request.generation, 'generation', 1, 200000000)
  };
}

export function readFormat(params) {
  const type = params.get('format') ?? 'html';
  if (!['json', 'html'].includes(type)) {
    throw new InputError('format', '读者格式限 HTML 或 JSON');
  }
  return type;
}
