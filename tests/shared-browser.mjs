// 真实浏览器交互回归；仅原生 IPC 使用现有替身，不代表 Rust 或 Windows 原生测试。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const modules = process.env.PROMPT_NOTE_BROWSER_MODULES;
if (!modules) throw new Error('请提供已有 Playwright 的 PROMPT_NOTE_BROWSER_MODULES。');
const require = createRequire(join(resolve(modules), '__shared_browser__.cjs'));
const { chromium, expect } = require('playwright/test');
const browser = await chromium.launch({ executablePath: process.env.PROMPT_NOTE_CHROMIUM, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
await context.addInitScript(() => { window.__promptCount = 0; });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const dialog = page.getByRole('dialog');
const input = page.locator('#prompt-content');
const select = page.locator('#prompt-shared');
const screenshots = join(tmpdir(), 'prompt-note-shared-review');
mkdirSync(screenshots, { recursive: true });
async function check(name, run) { await run(); console.log(`通过：${name}`); }
async function openManager() { await page.locator('.sidebar').getByRole('button', { name: '共享提示词库', exact: true }).click(); }
async function closeDialog() { await dialog.getByRole('button', { name: '关闭', exact: true }).click(); }
async function range(start, end = start) {
  await input.focus();
  await input.evaluate((element, value) => { element.setSelectionRange(value.start, value.end); element.dispatchEvent(new Event('select', { bubbles: true })); }, { start, end });
}
async function createLibrary(name, content) {
  await dialog.getByRole('button', { name: '新建共享库', exact: true }).click();
  await page.locator('#shared-name').fill(name);
  await page.locator('#shared-content').fill(content);
  await dialog.getByRole('button', { name: '保存共享库', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: '共享提示词库', exact: true })).toBeVisible();
}
try {
  await page.goto('http://127.0.0.1:1429');
  await check('共享库创建、取消及空库状态', async () => {
    await openManager();
    await expect(dialog).toContainText('还没有共享库');
    await createLibrary('通用规范', '共享😀');
    await createLibrary('其他规范', '替代规范');
    await expect(dialog.locator('li')).toHaveCount(2);
    await closeDialog();
  });
  await page.locator('.sidebar').getByRole('button', { name: '新建提示词', exact: true }).click();
  await check('选区转换旧前缀、真实中文和表情编辑后完整取消', async () => {
    await input.fill('前文旧规则后文');
    await range(2, 5);
    await select.selectOption({ label: '通用规范' });
    await expect(input).toHaveValue('前文共享😀后文');
    await expect(page.locator('.shared-highlight mark')).toHaveText('共享😀');
    await range(2, 6);
    await page.keyboard.insertText('局部改写😀');
    await expect(page.locator('.shared-highlight mark')).toHaveText('局部改写😀');
    await select.selectOption('');
    await expect(input).toHaveValue('前文后文');
  });
  await check('首次按光标插入，切换库在原共享位置替换', async () => {
    await range(2);
    await select.selectOption({ label: '通用规范' });
    await range(0);
    await select.selectOption({ label: '其他规范' });
    await expect(input).toHaveValue('前文替代规范后文');
    await range(0);
    await select.selectOption({ label: '通用规范' });
    await expect(input).toHaveValue('前文共享😀后文');
    await dialog.getByLabel('产品设计', { exact: true }).check();
    await dialog.getByRole('button', { name: '保存提示词', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const prompts = await page.evaluate(() => window.__testBridge.library.prompts);
    assert.equal(prompts.length, 2);
    assert.notEqual(prompts[0].id, prompts[1].id);
    assert.ok(prompts.every(prompt => prompt.shared.start === 2 && prompt.shared.end === 6));
  });
  await check('重新打开保留引用，单条局部编辑不影响另一个项目', async () => {
    await page.locator('.prompt-card').getByRole('button', { name: '编辑', exact: true }).click();
    await expect(select.locator('option:checked')).toHaveText('通用规范');
    await range(2, 6);
    await page.keyboard.insertText('本地例外');
    await dialog.getByRole('button', { name: '保存提示词', exact: true }).click();
    const contents = await page.evaluate(() => window.__testBridge.library.prompts.map(prompt => prompt.content));
    assert.ok(contents.includes('前文本地例外后文'));
    assert.ok(contents.includes('前文共享😀后文'));
  });
  await check('共享库更新覆盖所有项目的局部修改，预览搜索复制一致', async () => {
    await openManager();
    await dialog.getByRole('button', { name: '编辑 通用规范', exact: true }).click();
    await page.locator('#shared-content').fill('最新统一规范😀');
    await dialog.getByRole('button', { name: '保存共享库', exact: true }).click();
    await expect(dialog.locator('li').first()).toContainText('关联提示词数: 2');
    await closeDialog();
    const prompts = await page.evaluate(() => window.__testBridge.library.prompts);
    assert.ok(prompts.every(prompt => prompt.content === '前文最新统一规范😀后文' && prompt.shared.revision === 2));
    await expect(page.locator('.prompt-text')).toHaveText('前文最新统一规范😀后文');
    await page.getByRole('searchbox').fill('最新统一');
    await expect(page.locator('.prompt-card')).toHaveCount(1);
    await page.locator('.copy-surface').press('Enter');
    assert.equal(await page.evaluate(() => window.__testBridge.clipboard), '前文最新统一规范😀后文');
    await page.getByRole('searchbox').fill('');
  });
  await check('窄屏、200% 缩放与暗色高亮布局', async () => {
    await page.locator('.sidebar').getByRole('button', { name: '切换为暗色主题', exact: true }).click();
    await page.setViewportSize({ width: 800, height: 800 });
    for (let count = 0; count < 10; count++) await page.getByRole('button', { name: '放大页面', exact: true }).click();
    await page.locator('.prompt-card').getByRole('button', { name: '编辑', exact: true }).click();
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 801);
    await expect(page.locator('.shared-highlight mark')).toHaveText('最新统一规范😀');
    await page.screenshot({ path: join(screenshots, 'shared-editor-dark-200.png'), fullPage: true });
    await closeDialog();
    await page.getByRole('button', { name: '重置缩放', exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('.sidebar').getByRole('button', { name: '切换为浅色主题', exact: true }).click();
  });
  await check('全选替换正文解除引用，取消编辑不落库', async () => {
    await page.locator('.prompt-card').getByRole('button', { name: '编辑', exact: true }).click();
    await input.press('Control+a');
    await page.keyboard.insertText('前文全新正文');
    await expect(select).toHaveValue('');
    await expect(page.locator('.shared-highlight mark')).toHaveCount(0);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    assert.ok(await page.evaluate(() => window.__testBridge.library.prompts.every(prompt => prompt.shared !== null)));
  });
  await check('删除确认展示影响范围，保留每条提示词当前正文', async () => {
    await openManager();
    await page.screenshot({ path: join(screenshots, 'shared-library-light.png'), fullPage: true });
    await dialog.getByRole('button', { name: '删除 通用规范', exact: true }).click();
    await expect(dialog).toContainText('关联提示词数: 2');
    await dialog.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect(dialog.locator('li')).toHaveCount(1);
    const prompts = await page.evaluate(() => window.__testBridge.library.prompts);
    assert.ok(prompts.every(prompt => !prompt.shared && prompt.content === '前文最新统一规范😀后文'));
    await closeDialog();
    await page.locator('.copy-surface').press('Enter');
    assert.equal(await page.evaluate(() => window.__testBridge.clipboard), '前文最新统一规范😀后文');
  });
  assert.deepEqual(errors, []);
  console.log(`浏览器回归完成；截图：${screenshots}`);
} finally { await browser.close(); }
