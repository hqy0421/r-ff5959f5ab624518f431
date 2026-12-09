import { InputError } from '../catalog/shape.mjs';
import { evaluateContract } from '../contract/gate.mjs';
import { decodeDocument, encodeDocument, fingerprint } from './codec.mjs';
import { renderStatic } from './static.mjs';

export function assemblePacket(document) {
  const json = encodeDocument(document);
  const html = renderStatic(decodeDocument(json));
  return {
    json,
    html,
    digest: fingerprint(json, html),
    sizes: {
      json: Buffer.byteLength(json),
      html: Buffer.byteLength(html)
    }
  };
}

export function inspectPacket(contract, reference, packet) {
  const results = [];
  const parsed = decodeDocument(packet.json);
  const encoded = encodeDocument(parsed);
  const referenceJson = encodeDocument(reference);
  results.push({
    check: 'content',
    label: '读者字段与本次公开视图一致',
    pass: referenceJson === encoded
  });
  results.push({
    check: 'encoding',
    label: '读者 JSON 使用标准发行格式',
    pass: encoded === packet.json
  });
  results.push({
    check: 'static',
    label: '静态页面只使用本份读者文件',
    pass: packet.html === renderStatic(parsed)
  });
  results.push({
    check: 'digest',
    label: '两份文件与包指纹一致',
    pass: packet.digest === fingerprint(packet.json, packet.html)
  });
  results.push({
    check: 'contract',
    label: '文件属本合同',
    pass: parsed.contract === contract.id
  });
  return { parsed, results, pass: results.every(item => item.pass) };
}

export function acceptPacket(contract, reference, packet) {
  const inspected = inspectPacket(contract, reference, packet);
  if (!inspected.pass) {
    const labels = inspected.results.filter(item => !item.pass).map(item => item.label);
    throw new InputError('packet', labels.join('、'));
  }
  // 包接收只做工件完整性校验；合同满足与否由编辑预检（evaluateContract）
  // 与签发前的 ContractFailure 守卫负责。读者文件可以是区间投影后的版本，
  // 不再用逐件票值的供给条款反向否决读者包。
  return {
    document: inspected.parsed,
    checks: inspected.results,
    assessment: evaluateContract(contract, inspected.parsed)
  };
}
