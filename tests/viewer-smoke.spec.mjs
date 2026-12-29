import fs from 'node:fs';
import path from 'node:path';
import { test, expect, ROOT_DIR } from './fixtures/viewer.mjs';

test.describe('Viewer Smoke, Locales & Sidebar Navigation', () => {
    test('validates Portuguese and English locale JSON files', () => {
        for (const lang of ['pt', 'en']) {
            const filePath = path.join(ROOT_DIR, '_locales', lang, 'messages.json');
            const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            expect(parsed.sidebar_home?.message).toBeTruthy();
            expect(parsed.tab_latex?.message).toBeTruthy();
            expect(parsed.tab_settings?.message).toBeTruthy();
            expect(parsed.cat_formatting?.message).toBeTruthy();
            expect(parsed.settings_latex_density?.message).toBeTruthy();
            expect(parsed.settings_latex_insert_mode?.message).toBeTruthy();
        }
    });

    test('loads PDF viewer cleanly with all modular CSS files and zero errors', async ({ viewer }) => {
        await viewer.open();

        const expectedCss = [
            'pdf/css/theme.css',
            'pdf/css/layout.css',
            'pdf/css/header.css',
            'pdf/css/layers.css',
            'pdf/css/modals.css',
            'pdf/css/preview.css',
            'pdf/css/console.css',
            'pdf/css/sidebar.css',
            'pdf/css/sidebar/shell.css',
            'pdf/css/sidebar/views.css',
            'pdf/css/sidebar/latex.css',
            'pdf/css/sidebar/settings.css',
            'search/css/content.css'
        ];
        for (const cssPath of expectedCss) {
            expect(viewer.loadedUrls, `Expected CSS file to load: ${cssPath}`).toContain(cssPath);
        }

        await expect(viewer.page.locator('#page-wrapper-1 canvas').first()).toBeVisible();
        viewer.assertNoErrors();
    });

    test('navigates all sidebar tabs via dropdown, docks left/right, and avoids horizontal overflow at 200px', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();
        await viewer.openSidebar();

        // Trocar lado da sidebar esquerda <-> direita
        await expect(page.locator('#pdf-sidebar')).toHaveClass(/pos-left/);
        await page.click('#btn-sidebar-side');
        await expect(page.locator('#pdf-sidebar')).toHaveClass(/pos-right/);
        await page.click('#btn-sidebar-side');
        await expect(page.locator('#pdf-sidebar')).toHaveClass(/pos-left/);

        // Navegar por todas as 8 abas pelo dropdown
        const tabs = ['outline', 'thumbnails', 'figures', 'refs', 'bookmarks', 'latex', 'settings', 'home'];
        for (const tab of tabs) {
            await page.click('#btn-sidebar-dropdown');
            await expect(page.locator('#sidebar-dropdown-menu')).not.toHaveClass(/hidden/);
            await page.click(`#sidebar-dropdown-menu [data-target="${tab}"]`);
            await expect(page.locator(`#${tab}-view`)).not.toHaveClass(/hidden/);
        }

        // Verificar que na largura mínima (200px) não há overflow horizontal em LaTeX nem em Definições
        await page.evaluate(() => document.documentElement.style.setProperty('--sidebar-width', '200px'));

        for (const tab of ['latex', 'settings']) {
            await viewer.openSidebar(tab);
            await page.waitForTimeout(150);
            const overflowX = await page.evaluate(() => {
                const sc = document.querySelector('.sidebar-content');
                return sc.scrollWidth - sc.clientWidth;
            });
            expect(overflowX, `Unexpected horizontal overflow on tab "${tab}" at 200px`).toBeLessThanOrEqual(1);
        }

        viewer.assertNoErrors();
    });
});
