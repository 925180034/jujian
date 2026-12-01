import { expect, type Page } from '@playwright/test';

export async function prepareOffline(page: Page, name: string) {
  const panel = page.locator('.offline-footer details');
  await panel.locator('summary').click();
  await expect(panel.getByText('看房记录和手动合同核对已可离线打开。')).toBeVisible();
  await panel.getByRole('button', { name: '准备 ' + name + ' 离线资源', exact: true }).click();
  await expect(panel.getByText(name + ' 已可离线使用。')).toBeVisible();
  await panel.locator('summary').click();
}
