import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fingerprint } from '../publication/codec.mjs';
import { sampleLibrary } from '../workbench/library.mjs';
import { prepareEdition } from '../workbench/review.mjs';

const source = new URL('../', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const modules = ['catalog', 'contract', 'policy', 'projection', 'publication', 'web', 'workbench'];
const shipped = [...modules, 'samples'];
const startup = ['scripts/start.mjs', 'scripts/cli.mjs'];
const files = ['package.json', 'package-lock.json', ...startup];

for (const directory of shipped) {
  for (const entry of await readdir(new URL(directory + '/', source), { withFileTypes: true })) {
    if (entry.isFile()) {
      files.push(directory + '/' + entry.name);
    }
  }
}

const library = await sampleLibrary(new URL('samples/', source));
const samples = [];
for (const edition of library.list()) {
  for (const contract of edition.contracts) {
    const result = prepareEdition(library, edition.key, contract.id);
    if (!result.audit.pass) {
      throw new Error('校样装订未通过文件复核 ' + edition.key + ' / ' + contract.id);
    }
    samples.push({
      edition: edition.key,
      contract: contract.id,
      eligible: result.assessment.eligible,
      pages: result.assessment.inventory.pages,
      cells: result.assessment.inventory.cells,
      digest: result.packet.digest
    });
  }
}

const records = [];
for (const file of files.sort()) {
  const input = new URL(file, source);
  if (file.endsWith('.mjs')) {
    const result = spawnSync(process.execPath, ['--check', fileURLToPath(input)], { stdio: 'inherit' });
    if (result.error || result.status !== 0) {
      throw result.error ?? new Error('构建模块未通过本地语法校验 ' + file);
    }
  }
  const contents = await readFile(input, 'utf8');
  records.push({ file, bytes: Buffer.byteLength(contents), digest: fingerprint(contents) });
}
await mkdir(new URL('scripts/', output), { recursive: true });
for (const directory of shipped) {
  await mkdir(new URL(directory + '/', output), { recursive: true });
}
for (const file of files) {
  await cp(new URL(file, source), new URL(file, output));
}
const manifest = { format: 'preview-disclosure-build/1', files: records, samples };
await writeFile(new URL('build-report.json', output), JSON.stringify(manifest, null, 2) + '\n');
console.log('已构建 ' + records.length + ' 个部署文件，复核 ' + samples.length + ' 份样本校样。');
