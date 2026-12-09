import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { InputError, identifier } from '../catalog/shape.mjs';
import { Library, sampleLibrary } from './library.mjs';
import { FileSession } from './session.mjs';
import { deliverHandoff, issueEdition, reviewEdition } from './review.mjs';
import { auditDelivery, publishDirectory } from '../publication/offline.mjs';

const commands = new Map([
  ['review', { required: ['draft', 'contract'], optional: ['details'] }],
  ['issue', { required: ['session', 'edition', 'contract'], optional: ['samples'] }],
  ['handoff', { required: ['session', 'edition', 'contract', 'output'], optional: ['samples', 'number'] }],
  ['audit', { required: ['directory'], optional: ['draft', 'contract'] }]
]);

const help = [
  'preview-disclosure review --draft FILE --contract ID [--details yes]',
  'preview-disclosure issue --session FILE --edition ID@REV --contract ID [--samples DIRECTORY]',
  'preview-disclosure handoff --session FILE --edition ID@REV --contract ID --output NEW_DIRECTORY [--number N]',
  'preview-disclosure audit --directory DIRECTORY [--draft FILE --contract ID]'
].join('\n');

function parseArguments(args) {
  const [command, ...tail] = args;
  if (command === undefined || command === '--help') {
    return { command: 'help', options: {} };
  }
  const spec = commands.get(command);
  if (!spec || tail.length % 2) {
    throw new InputError('command', '使用 --help 查看命令与成对选项');
  }
  const options = Object.create(null);
  for (let cursor = 0; cursor < tail.length; cursor += 2) {
    const flag = tail[cursor];
    const value = tail[cursor + 1];
    const name = flag.slice(2);
    const allowed = spec.required.includes(name) || spec.optional.includes(name);
    if (!flag.startsWith('--') || !value || !allowed || Object.hasOwn(options, name)) {
      throw new InputError('command', '选项未声明、缺值或重复 · ' + flag);
    }
    options[name] = value;
  }
  for (const name of spec.required) {
    if (!Object.hasOwn(options, name)) {
      throw new InputError('command', '缺少 --' + name);
    }
  }
  if (command === 'audit' && Boolean(options.draft) !== Boolean(options.contract)) {
    throw new InputError('command', '对照底稿时需一并指定合同');
  }
  if (options.details && options.details !== 'yes') {
    throw new InputError('command', '--details 的值只能是 yes');
  }
  return { command, options };
}

async function loadDraft(file) {
  const text = await readFile(file, 'utf8');
  if (Buffer.byteLength(text) > 1500000) {
    throw new InputError('draft', '请使用不超过 1.5 MB 的底稿');
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InputError('draft', '底稿不是可读取的 JSON');
  }
  const library = new Library();
  const { key } = library.add(raw);
  return { library, key };
}

function condensed(review) {
  return {
    draft: review.edition.id + '@' + review.edition.revision,
    contract: review.contract.id,
    eligible: review.assessment.eligible,
    checks: review.assessment.checks,
    ranges: review.ranges,
    gaps: review.gaps,
    files: review.packet,
    current: review.timeline.current
  };
}

async function openSession(options, defaultSamples) {
  let directory = defaultSamples;
  if (options.samples) {
    const { pathToFileURL } = await import('node:url');
    const { sep } = await import('node:path');
    directory = pathToFileURL(resolve(options.samples) + sep);
  }
  const samples = await sampleLibrary(directory);
  return FileSession.load(resolve(options.session), samples);
}

function requestedIssue(raw) {
  if (raw === undefined) {
    return undefined;
  }
  const number = Number(raw);
  if (String(number) !== raw || !Number.isInteger(number) || number < 1 || number > 200) {
    throw new InputError('number', '期次应为 1 至 200 的整数');
  }
  return number;
}

export async function runCli(args, defaultSamples) {
  const { command, options } = parseArguments(args);
  const contractId = options.contract ? identifier(options.contract, 'contract') : undefined;
  if (command === 'help') {
    return { status: 0, text: help };
  }
  if (command === 'review') {
    const { library, key } = await loadDraft(options.draft);
    const review = reviewEdition(library, key, contractId);
    const result = options.details ? review : condensed(review);
    return { status: review.assessment.eligible ? 0 : 2, result };
  }
  if (command === 'audit') {
    let reference;
    if (options.draft) {
      const { library, key } = await loadDraft(options.draft);
      reference = {
        draft: library.get(key),
        contract: library.get(key).contract(contractId)
      };
    }
    const result = await auditDelivery(resolve(options.directory), reference);
    return { status: 0, result };
  }
  const session = await openSession(options, defaultSamples);
  if (command === 'issue') {
    const result = await session.mutate(library => {
      const review = reviewEdition(library, options.edition, contractId);
      return issueEdition(library, options.edition, contractId, review.token);
    });
    return { status: 0, result };
  }
  const bundle = deliverHandoff(
    session.read(), options.edition, contractId, requestedIssue(options.number)
  );
  const result = await publishDirectory(resolve(options.output), bundle);
  return { status: 0, result };
}

export async function cliMain(args, samples, output, errors) {
  try {
    const response = await runCli(args, samples);
    output.write((response.text ?? JSON.stringify(response.result, null, 2)) + '\n');
    return response.status;
  } catch (error) {
    const detail = {
      error: error.message,
      location: error.location,
      checks: error.checks
    };
    errors.write(JSON.stringify(detail) + '\n');
    return error.status === 409 ? 2 : 1;
  }
}
