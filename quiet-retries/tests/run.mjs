import { spawnSync } from 'node:child_process';

// The RC.1 SDK contains TS constructor properties. Node 26 removed the native
// transform mode; DSH's Node 24 can still compile the published sources.
const sdk = Boolean(process.env.DSH_SDK_ROOT);
const executable = !sdk || process.versions.node.startsWith('24.') ? process.execPath
  : process.env.DSH_TEST_NODE24 || process.env.DSH_NODE_EXECUTABLE;
if (!executable) throw new Error('Set DSH_TEST_NODE24 to a Node 24 executable for SDK regressions');
const files = ['projection-lifetime.test.mjs'];
if (sdk) files.push('tests/*.test.mjs');
else console.log('Skipping native integration tests: set DSH_SDK_ROOT for the RC.1 SDK');
const result = spawnSync(executable, ['--test', ...files], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
