export class InputError extends Error {
  constructor(location, detail) {
    super(location + ' · ' + detail);
    this.name = 'InputError';
    this.location = location;
    this.detail = detail;
    this.status = 422;
  }
}

export function objectAt(value, location) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new InputError(location, '需要一个对象');
  }
  return value;
}

export function listAt(value, location, limit = 1000) {
  if (!Array.isArray(value)) {
    throw new InputError(location, '需要一组记录');
  }
  if (value.length > limit) {
    throw new InputError(location, '记录超过本地装订规模');
  }
  return value;
}

export function identifier(value, location) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(value)) {
    throw new InputError(location, '标识必须为小写英文、数字或连接号，以字母开头');
  }
  return value;
}

export function plainText(value, location, limit = 240) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new InputError(location, '需要非空文字');
  }
  if (value.length > limit) {
    throw new InputError(location, '文字超过长度上限');
  }
  return value;
}

export function integerAt(value, location, low, high) {
  if (!Number.isSafeInteger(value) || value < low || value > high) {
    throw new InputError(location, '整数应在 ' + low + ' 到 ' + high + ' 之间');
  }
  return value;
}

export function memberAt(value, choices, location) {
  if (!choices.includes(value)) {
    throw new InputError(location, '可选值为 ' + choices.join('、'));
  }
  return value;
}

export function permissionAt(value, location) {
  if (value === undefined) {
    return 'unclassified';
  }
  return memberAt(value, ['public', 'internal', 'unclassified'], location);
}

export function kindAt(value, location) {
  return memberAt(value, ['text', 'number', 'flag', 'lines', 'range'], location);
}

export function readRows(value, location, reader, limit) {
  const rows = listAt(value, location, limit);
  return rows.map((row, index) => {
    const path = location + '[' + index + ']';
    return reader(objectAt(row, path), path);
  });
}

export function pathAt(value, location) {
  const parts = listAt(value, location, 16);
  if (!parts.length) {
    throw new InputError(location, '栏目路径不能为空');
  }
  return parts.map((part, index) => identifier(part, location + '[' + index + ']'));
}

export function uniqueIndex(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const previous = groups.get(key);
    if (previous) {
      previous.push(row);
    } else {
      groups.set(key, [row]);
    }
  }
  return groups;
}

export function lookup(index, key) {
  const matches = index.get(key);
  if (!matches) {
    return { status: 'missing' };
  }
  if (matches.length !== 1) {
    return { status: 'ambiguous', count: matches.length };
  }
  return { status: 'found', item: matches[0] };
}
