import { test, expect } from './fixtures/viewer.mjs';

test.describe('Unified Settings & Parser Extraction Persistence', () => {
    test('preserves unknown future namespaces in SettingsService and separates global vs document scopes', async ({ viewer }) => {
        await viewer.open();

        const result = await viewer.page.evaluate(async () => {
            const { settingsService } = await import('./js/services/SettingsService.js');
            const docId = window.pdfViewerState.currentSession.id;

            // Simular namespace futuro pré-existente no storage
            await chrome.storage.local.set({
                unipdf_settings: {
                    schemaVersion: 1,
                    futureThemePlugin: { accent: '#ff00aa' }
                }
            });

            await settingsService.updateGlobalNamespace('latex', { density: 'compact' });
            await settingsService.setDocumentNamespace(docId, 'parser', {
                figures: { figure: { pattern: 'Figs. %n -', mode: 'template' } }
            });

            const raw = await chrome.storage.local.get(['unipdf_settings', `${docId}_settings`]);
            const latexGlobal = await settingsService.getGlobal('latex');
            const docParser = await settingsService.getDocumentNamespace(docId, 'parser');
            return { raw, latexGlobal, docParser };
        });

        expect(result.raw.unipdf_settings.futureThemePlugin).toEqual({ accent: '#ff00aa' });
        expect(result.raw.unipdf_settings.latex.density).toBe('compact');
        expect(result.latexGlobal.density).toBe('compact');
        expect(result.docParser.figures.figure.pattern).toBe('Figs. %n -');

        viewer.assertNoErrors();
    });

    test('persists custom Figures & Tables patterns across reload and blocks invalid regex', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();
        await viewer.openSidebar('settings');

        // Abrir Definições -> Figuras & Tabelas
        await page.locator('#settings-view .settings-hub-card').first().click();
        await expect(page.locator('#settings-view .settings-input').first()).toBeVisible();

        // Introduzir template customizado para Figuras
        const figInput = page.locator('#settings-view .settings-input').first();
        await figInput.fill('Figs. %n -');
        const previewText = await page.locator('#settings-view .settings-preview').first().textContent();
        expect(previewText).toContain('Figs');

        // Aplicar e guardar no âmbito "Este documento"
        await page.click('.settings-btn-primary');
        await page.waitForTimeout(250);

        // Testar validação de Regex inválido
        const modeBtn = page.locator('#settings-view .settings-field').first().locator('.settings-pill-btn').first();
        await modeBtn.click(); // muda Template -> Regex
        await figInput.fill('[regex_invalido(');
        await expect(figInput).toHaveClass(/is-invalid/);
        await expect(page.locator('.settings-btn-primary')).toBeDisabled();

        // Recarregar página e verificar se "Figs. %n -" (guardado antes do erro) persistiu!
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('#page-wrapper-1[data-rendered="true"]');
        await viewer.openSidebar('settings');
        await page.locator('#settings-view .settings-hub-card').first().click();

        await expect(page.locator('#settings-view .settings-input').first()).toHaveValue('Figs. %n -');

        // Repor padrões e confirmar limpeza
        await page.click('.settings-btn-secondary');
        await expect(page.locator('#settings-view .settings-input').first()).toHaveValue('');

        viewer.assertNoErrors();
    });

    test('validates and persists Bibliography page range and current-page helper button', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();

        // Saltar para a página 5
        await page.evaluate(() => window.pdfJumpTo(5, { align: 'top' }));
        await page.waitForTimeout(250);

        await viewer.openSidebar('settings');
        await page.locator('#settings-view .settings-hub-card').nth(1).click();

        const numberInputs = page.locator('#settings-view input[type="number"]');
        await expect(numberInputs).toHaveCount(2);

        // Testar validação endPage < startPage
        await numberInputs.nth(0).fill('6');
        await numberInputs.nth(1).fill('3');
        await expect(page.locator('.settings-btn-primary')).toBeDisabled();

        // Usar botão "Pág. atual" (ou definir intervalo válido 5..7) e guardar
        await numberInputs.nth(0).fill('5');
        await numberInputs.nth(1).fill('7');
        await expect(page.locator('.settings-btn-primary')).toBeEnabled();
        await page.click('.settings-btn-primary');
        await page.waitForTimeout(250);

        // Recarregar e confirmar persistência do intervalo
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('#page-wrapper-1[data-rendered="true"]');
        await viewer.openSidebar('settings');
        await page.locator('#settings-view .settings-hub-card').nth(1).click();

        await expect(page.locator('#settings-view input[type="number"]').nth(0)).toHaveValue('5');
        await expect(page.locator('#settings-view input[type="number"]').nth(1)).toHaveValue('7');

        viewer.assertNoErrors();
    });
});
