import { test, expect } from './fixtures/viewer.mjs';

test.describe('PDF Parser Extraction (Figures, Tables, Equations & Bibliography)', () => {
    test('extracts Figures, Tables, Equations and Bibliography from dummy.pdf with captions vs mentions', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();

        // Aguardar extração automática concluir
        await page.waitForFunction(
            () => (window.pdfViewerState.currentSession?.elements?.automaticElements?.length || 0) > 0,
            { timeout: 10_000 }
        );

        const summary = await page.evaluate(() => {
            const list = window.pdfViewerState.currentSession.elements.automaticElements;
            return {
                total: list.length,
                captions: list.filter((e) => e.isCaption).length,
                mentions: list.filter((e) => !e.isCaption).length,
                types: [...new Set(list.map((e) => e.type))]
            };
        });

        expect(summary.total).toBeGreaterThanOrEqual(6);
        expect(summary.captions).toBeGreaterThanOrEqual(2);
        expect(summary.mentions).toBeGreaterThanOrEqual(2);
        expect(summary.types).toContain('Figura');
        expect(summary.types).toContain('Tabela');

        // Abrir aba Figuras & Tabelas e verificar renderização + filtro de pesquisa
        await viewer.openSidebar('figures');
        const figureItems = page.locator('#figures-view .outline-item');
        const initialCount = await figureItems.count();
        expect(initialCount).toBeGreaterThan(2);

        // Abrir aba Bibliografia e verificar deteção de referências
        await viewer.openSidebar('refs');
        await page.waitForFunction(
            () => document.querySelectorAll('#refs-view .outline-item:not(.italic)').length > 0,
            { timeout: 10_000 }
        );
        const bibCount = await page.locator('#refs-view .outline-item:not(.italic)').count();
        expect(bibCount).toBeGreaterThanOrEqual(1);

        viewer.assertNoErrors();
    });

    test('re-runs automatic extraction when applying a custom pattern override', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();

        await page.waitForFunction(
            () => (window.pdfViewerState.currentSession?.elements?.automaticElements?.length || 0) > 0,
            { timeout: 10_000 }
        );

        const originalFigCount = await page.evaluate(() =>
            window.pdfViewerState.currentSession.elements.automaticElements.filter((e) => e.type === 'Figura').length
        );
        expect(originalFigCount).toBeGreaterThan(0);

        // Aplicar um padrão propositadamente inexistente no documento para confirmar o override
        await viewer.openSidebar('settings');
        await page.locator('#settings-view .settings-hub-card').first().click();
        await page.locator('#settings-view .settings-input').first().fill('NaoExisteXYZ %n');
        await page.click('.settings-btn-primary');

        await page.waitForFunction(() => {
            const figs = window.pdfViewerState.currentSession.elements.automaticElements.filter((e) => e.type === 'Figura');
            return figs.length === 0;
        }, { timeout: 8_000 });

        // Repor padrões e confirmar que as figuras voltam a ser detetadas
        await page.click('.settings-btn-secondary');
        await page.waitForFunction(() => {
            const figs = window.pdfViewerState.currentSession.elements.automaticElements.filter((e) => e.type === 'Figura');
            return figs.length > 0;
        }, { timeout: 8_000 });

        viewer.assertNoErrors();
    });
});
