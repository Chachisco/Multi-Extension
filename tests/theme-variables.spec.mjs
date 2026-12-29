import fs from 'node:fs';
import path from 'node:path';
import { test, expect, ROOT_DIR } from './fixtures/viewer.mjs';

const walkCss = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walkCss(path.join(dir, entry.name)) : [path.join(dir, entry.name)]
    ).filter((file) => file.endsWith('.css'));

const KNOWN_RUNTIME_VARS = new Set([
    '--sidebar-width',
    '--total-scale-factor',
    '--min-font-size',
    '--text-scale-factor',
    '--min-font-size-inv',
    '--scale-x',
    '--rotate',
    '--font-height',
    '--focus-size',
    '--mouse-x',
    '--mouse-y',
    '--saved-font-size'
]);

test.describe('Theme CSS Variables & Dynamic Theming', () => {
    test('verifies every theme.css variable is used and no CSS file references undefined variables', () => {
        const cssDir = path.join(ROOT_DIR, 'pdf', 'css');
        const themePath = path.join(cssDir, 'theme.css');
        const themeCss = fs.readFileSync(themePath, 'utf8');
        const defined = new Set([...themeCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));

        expect(defined.size).toBeGreaterThanOrEqual(15);
        expect(defined.size).toBeLessThanOrEqual(24);

        const used = new Set();
        const unknown = [];

        for (const file of walkCss(cssDir)) {
            const content = fs.readFileSync(file, 'utf8');
            const rel = path.relative(ROOT_DIR, file).replace(/\\/g, '/');
            for (const match of content.matchAll(/var\((--[a-z0-9-]+)/gi)) {
                used.add(match[1]);
                if (!defined.has(match[1]) && !KNOWN_RUNTIME_VARS.has(match[1])) {
                    unknown.push(`${rel}: ${match[1]}`);
                }
            }
        }

        const unused = [...defined].filter((v) => !used.has(v));
        expect(unknown, `Undefined CSS variables: ${unknown.join(', ')}`).toEqual([]);
        expect(unused, `Unused theme.css variables: ${unused.join(', ')}`).toEqual([]);
    });

    test('propagates dynamic :root theme overrides across header, sidebar and modals', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();
        await viewer.openSidebar();

        // Confirmar tema escuro base
        const darkBodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(darkBodyBg).toBe('rgb(50, 54, 57)');

        // Injetar tema claro alternativo sobrescrevendo apenas :root
        await page.addStyleTag({
            content: `:root {
                --bg-app: #e5e7eb;
                --bg-panel: #f3f4f6;
                --bg-surface: #ffffff;
                --bg-control: #d1d5db;
                --text-strong: #111827;
                --accent: #7c3aed;
            }`
        });

        await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(229, 231, 235)');
        await expect(page.locator('#mini-header')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
        await expect(page.locator('#pdf-sidebar')).toHaveCSS('background-color', 'rgb(243, 244, 246)');
        await expect(page.locator('#btn-preview-confirm')).toHaveCSS('background-color', 'rgb(124, 58, 237)');
        await expect(page.locator('#btn-preview-confirm')).toHaveCSS('color', 'rgb(255, 255, 255)');
        await expect(page.locator('#btn-preview-cancel')).toHaveCSS('background-color', 'rgb(209, 213, 219)');
        await expect(page.locator('#btn-preview-cancel')).toHaveCSS('color', 'rgb(17, 24, 39)');

        viewer.assertNoErrors();
    });
});
