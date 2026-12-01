import assert from 'node:assert/strict';

// Exercise the mounted React page and the preview's offline CAS endpoint. The facade
// records only settings-page calls and lets the test delay or fail individual reads.
export async function checkSettingsDraft(page) {
  const button = name => page.getByRole('button', { name, exact: true });
  const limit = page.getByRole('spinbutton', { name: '每日整理额度', exact: true });
  await page.evaluate(() => {
    const preview = window.__SMART_PREVIEW__;
    const fixture = window.draftCase = { calls: [], hold: false };
    fixture.remote = async patch => {
      const { revision, settings } = await preview.api('globalSettings');
      await preview.api('updateGlobalSettings', { expectedRevision: revision, settings: { ...settings, ...patch }, confirmed: true });
    };
    fixture.open = () => preview.openSettings(async (op, payload, signal) => {
      fixture.calls.push({ op, payload });
      const value = await preview.api(op, payload, signal);
      if (op === 'models') value.providers.push({ id: 'other', models: [{ id: 'other-model' }] });
      if (op === 'globalSettings' && fixture.hold) {
        fixture.hold = false;
        await new Promise((resolve, reject) => { fixture.pending = { resolve, reject, signal }; });
      }
      return value;
    });
    fixture.open();
  });
  const calls = () => page.evaluate(() => window.draftCase.calls);
  assert.equal(await limit.inputValue(), '50');
  await limit.fill('77');
  await page.evaluate(() => window.draftCase.remote({ dailyLimit: 55, maxGroups: 231, provider: 'other', model: 'other-model' }));
  await button('保存设置').click();
  await page.getByText('设置已在其他位置更新，请重新加载后核对。', { exact: true }).waitFor();
  assert.equal(await limit.inputValue(), '77');
  await page.evaluate(() => { window.draftCase.hold = true; });
  await button('重新加载设置').click();
  await page.waitForFunction(() => window.draftCase.pending);
  assert.equal(await limit.inputValue(), '77');
  assert.equal(await button('保存设置').isDisabled(), true);
  await page.evaluate(() => window.draftCase.pending.reject(new Error('offline')));
  await page.getByText('读取或保存设置未完成，请重新加载后重试。', { exact: true }).waitFor();
  assert.equal(await limit.inputValue(), '77');
  assert.equal(await button('保存设置').isDisabled(), true);
  await button('重新加载设置').click();
  await page.waitForFunction(() => !document.querySelector('[data-smart-action="保存设置"]').disabled);
  assert.equal(await limit.inputValue(), '77');
  await page.getByRole('status').getByText('每日整理额度：最新 55；保留输入 77', { exact: true }).waitFor();
  assert.equal(await button('模型').innerText(), 'other-model');
  assert.deepEqual((await calls()).map(c => c.op), ['globalSettings', 'models', 'updateGlobalSettings', 'globalSettings', 'models', 'globalSettings', 'models']);
  await button('保存设置').click();
  await page.getByText('全局设置已保存。', { exact: true }).waitFor();
  const writes = (await calls()).filter(c => c.op === 'updateGlobalSettings').map(c => c.payload);
  assert.deepEqual(writes.map(p => [p.expectedRevision, p.settings.dailyLimit]), [[0, 77], [1, 77]]);
  const committed = await page.evaluate(() => window.__SMART_PREVIEW__.api('globalSettings'));
  assert.deepEqual([committed.revision, committed.settings.dailyLimit, committed.settings.maxGroups, committed.settings.provider, committed.settings.model], [2, 77, 231, 'other', 'other-model']);
  await limit.fill('89');
  assert.equal(await page.getByText('全局设置已保存。', { exact: true }).count(), 0);
  await button('放弃修改').click();
  assert.equal(await limit.inputValue(), '77');

  // A read which ignores abort cannot paint over a newly opened editor.
  await page.evaluate(() => { window.draftCase.pending = null; window.draftCase.hold = true; });
  await button('重新加载设置').click();
  await page.waitForFunction(() => window.draftCase.pending);
  await button('返回会话').click();
  await page.evaluate(async () => { await window.draftCase.remote({ dailyLimit: 88 }); window.draftCase.open(); });
  assert.equal(await limit.inputValue(), '88');
  assert.equal(await page.evaluate(() => window.draftCase.pending.signal.aborted), true);
  await page.evaluate(async () => { window.draftCase.pending.resolve(); await new Promise(requestAnimationFrame); });
  assert.equal(await limit.inputValue(), '88');
  assert.equal(await button('保存设置').isEnabled(), true);
  assert.equal((await calls()).filter(c => c.op === 'updateGlobalSettings').length, 2);
  assert.ok((await calls()).every(c => ['globalSettings', 'models', 'updateGlobalSettings'].includes(c.op)));
}
