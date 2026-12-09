import { cliMain } from '../workbench/cli.mjs';

process.exitCode = await cliMain(
  process.argv.slice(2), new URL('../samples/', import.meta.url), process.stdout, process.stderr
);
