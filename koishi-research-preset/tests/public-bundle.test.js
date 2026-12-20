import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';

const file = name => new URL(`../${name}`, import.meta.url);
const read = name => readFile(file(name), 'utf8');
const patch = await read('cordis.patch.yml');
const marker = '    - id: preset-koishi-manuscript\n';
const boundary = patch.indexOf(marker);
const start = patch.indexOf('    - id: preset-koishi-research\n');
const reviewer = patch.slice(0, start);
const research = patch.slice(start, boundary);
const manuscript = patch.slice(boundary);
const pkg = JSON.parse(await read('package.json'));

test('public presets share active capabilities but keep separate identity and evidence', () => {
  assert.equal((patch.match(/^    - id: preset-/gm) ?? []).length, 3);
  assert.match(reviewer, /enabled: false/);
  assert.doesNotMatch(reviewer, /provider:|model:|reviewer:|sessionOverrides:|research-tools|skill-filesystem/);
  assert.match(research, /researchCompletionReview: true/);
  assert.match(research, /dsh-research-preset\/review-goal-tool/);
  assert.doesNotMatch(manuscript, /completion-review|review-goal-tool/);
  assert.match(manuscript, /@deepseek-ai\/dsh-tool-goal/);
  assert.match(research, /id: koishi-research\n        name: research/);
  assert.match(manuscript, /id: koishi-manuscript\n        name: manuscript/);
  assert.match(research, /'research-results'\)/);
  assert.match(manuscript, /'manuscript-results'\)/);
  assert.doesNotMatch(research, /summaryProfile:/);
  assert.match(manuscript, /summaryProfile: manuscript/);
  for (const preset of [research, manuscript]) {
    for (const row of ['research-tools', 'tool-registry-native', 'command-compact', 'tool-goal', 'tool-subagent', 'math-results']) {
      assert.equal(preset.split(`- id: ${row}\n`).length, 2, row);
    }
    for (const option of ['skills: true', 'spillStore: true', 'compaction: true', 'toolResultPruner: true', 'includeDefaultRoots: false']) {
      assert.equal(preset.split(option).length, 2, option);
    }
    assert.match(preset, /prefix: >-\n/);
    assert.match(preset, /applyPatch: false/);
    assert.match(preset, /provider: spawn\s+toolName: subagent\s+modelSelection: true\s+maxDepth: 1/);
    assert.doesNotMatch(preset, /persona\.md|writing-skills|manuscript-policy|modelPolicies:|tool-executor-native|tool-subagent-fork/);
  }
});

test('public skill catalog contains four generic skills and no private prompt assets', async () => {
  const names = (await readdir(file('skills'), { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  assert.deepEqual(names, ['latex', 'math-computation', 'paper-reading', 'scientific-writing']);
  const skill = await read('skills/scientific-writing/SKILL.md');
  assert.match(skill, /^---\nname: scientific-writing\ndescription:/);
  assert.match(manuscript, /Load scientific-writing/);
  assert.match(skill, /without changing the source/);
  assert.match(skill, /keep|preserve their language, format, notation and build chain/);
  for (const path of ['persona.md', 'manuscript/persona.md', 'manuscript/writing-skills', 'manuscript/skills', 'VERIFICATION.md']) {
    await assert.rejects(access(file(path)), { code: 'ENOENT' });
  }
});

test('manifest ships only public runtime resources and has no lifecycle install hooks', async () => {
  assert.equal(pkg.name, '@koishi/dsh-research-preset');
  assert.equal(pkg.version, '0.7.3-public.1');
  assert.equal(pkg.license, 'SEE LICENSE IN LICENSE');
  assert.equal(pkg.engines.dsh, '0.3.0-rc.1');
  assert.equal(pkg.exports['./icon'], './icon.png');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.ok(pkg.files.includes('tool-allowlist.js') && pkg.files.includes('manuscript/summary-policy.js'));
  assert.ok(pkg.files.includes('native-view.js'));
  assert.ok(!pkg.files.some(path => /tests|persona|VERIFICATION|writing-skills/.test(path)));
  for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepack']) assert.equal(pkg.scripts[hook], undefined);
  for (const lang of ['en', 'zh']) assert.ok(JSON.parse(await read(`locale/${lang}.json`)).meta.description.length > 20);
  for (const key of ['review-goal-tool', 'completion-review', 'review-settings', 'reviewer']) {
    assert.equal(pkg.exports[`./${key}`], `./${key}.js`);
    assert.equal(pkg.exports[`./${key}/icon`], './icon.png');
    assert.equal(pkg.exports[`./${key}/locale/*.json`], `./locale/${key}/*.json`);
    for (const lang of ['en', 'zh']) {
      const { meta } = JSON.parse(await read(`locale/${key}/${lang}.json`));
      assert.ok(meta.title.trim() && meta.description.trim());
    }
  }
  assert.ok(pkg.files.includes('prompts/research-reviewer.md'));
  for (const helper of ['completion-review', 'review-input', 'review-goal-tool', 'review-settings', 'reviewer']) {
    assert.ok(pkg.files.includes(`${helper}.js`));
    const code = await read(`${helper}.js`);
    assert.doesNotMatch(code, /node:child_process|DSH_PROFILE_DIR|review-compute|review-repair|node:fs\/promises/);
  }
});
