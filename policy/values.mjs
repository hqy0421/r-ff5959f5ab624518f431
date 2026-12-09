export function inspectValue(kind, input) {
  switch (kind) {
    case 'text': {
      if (typeof input !== 'string') {
        return { ok: false, reason: 'type' };
      }
      if (!input.trim().length) {
        return { ok: false, reason: 'blank' };
      }
      if (input.length > 2000) {
        return { ok: false, reason: 'size' };
      }
      return { ok: true, value: input };
    }
    case 'number': {
      if (!Number.isFinite(input)) {
        return { ok: false, reason: 'type' };
      }
      return { ok: true, value: Object.is(input, -0) ? 0 : input };
    }
    case 'flag': {
      if (typeof input !== 'boolean') {
        return { ok: false, reason: 'type' };
      }
      return { ok: true, value: input };
    }
    case 'lines': {
      if (!Array.isArray(input)) {
        return { ok: false, reason: 'type' };
      }
      if (!input.length) {
        return { ok: false, reason: 'blank' };
      }
      if (input.length > 40) {
        return { ok: false, reason: 'size' };
      }
      const value = [];
      for (const line of input) {
        const checked = inspectValue('text', line);
        if (!checked.ok) {
          return checked;
        }
        value.push(checked.value);
      }
      return { ok: true, value };
    }
    case 'range': {
      if (!Array.isArray(input) || input.length !== 2) {
        return { ok: false, reason: 'type' };
      }
      const [low, high] = input;
      if (!Number.isFinite(low) || !Number.isFinite(high) || low > high) {
        return { ok: false, reason: 'type' };
      }
      return {
        ok: true,
        value: [Object.is(low, -0) ? 0 : low, Object.is(high, -0) ? 0 : high]
      };
    }
    default:
      return { ok: false, reason: 'type' };
  }
}

export function formatRange(value) {
  return value[0] + '–' + value[1];
}

export function textValue(cell) {
  if (cell.kind === 'flag') {
    return cell.value ? '是' : '否';
  }
  if (cell.kind === 'lines') {
    return cell.value.join(' · ');
  }
  if (cell.kind === 'range') {
    return formatRange(cell.value);
  }
  return String(cell.value);
}
