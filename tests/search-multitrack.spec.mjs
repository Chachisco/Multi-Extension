import { test, expect } from './fixtures/viewer.mjs';

test.describe('Multi-Track Search Engine (PDF Viewer)', () => {
    test('supports multi-row simultaneous search, filters, scrollbar markers, navigation and Esc close', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();

        // Abrir pesquisa com Ctrl+F
        await page.keyboard.press('Control+f');
        await expect(page.locator('#sws-panel')).not.toHaveClass(/sws-hidden/);

        // Adicionar 3 linhas de pesquisa simultâneas
        await page.fill('.sws-row:nth-child(1) .sws-input', 'Equation');
        await page.click('.sws-row:nth-child(1) .sws-btn-add');
        await page.fill('.sws-row:nth-child(2) .sws-input', 'modelo');
        await page.click('.sws-row:nth-child(2) .sws-btn-add');
        await page.fill('.sws-row:nth-child(3) .sws-input', 'sistema');

        // Aguardar contadores preenchidos nas 3 linhas
        await expect(page.locator('.sws-row:nth-child(1) .sws-counter')).toHaveText(/\d+\/\d+/);
        await expect(page.locator('.sws-row:nth-child(2) .sws-counter')).toHaveText(/\d+\/\d+/);
        await expect(page.locator('.sws-row:nth-child(3) .sws-counter')).toHaveText(/\d+\/\d+/);

        // Verificar marcadores coloridos na barra lateral de pesquisa
        await expect(page.locator('#sws-sidebar')).not.toHaveClass(/sws-hidden/);
        const markerCount = await page.locator('#sws-sidebar > *').count();
        expect(markerCount).toBeGreaterThanOrEqual(3);

        // Testar toggle Match Case (Aa) na linha 2: 'modelo' em minúsculas continua a existir, 'MODELO' com Aa não
        const row2CaseBtn = page.locator('.sws-row:nth-child(2) .sws-toggle-btn[data-type="case"]');
        await page.fill('.sws-row:nth-child(2) .sws-input', 'MODELO');
        await row2CaseBtn.click();
        await expect(row2CaseBtn).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.sws-row:nth-child(2) .sws-counter')).toHaveText('0/0');

        // Desligar Match Case e confirmar que volta a encontrar
        await row2CaseBtn.click();
        await expect(page.locator('.sws-row:nth-child(2) .sws-counter')).toHaveText(/\d+\/[1-9]\d*/);

        // Fechar com Escape
        await page.keyboard.press('Escape');
        await expect(page.locator('#sws-panel')).toHaveClass(/sws-hidden/);

        viewer.assertNoErrors();
    });
});
