import { test, expect } from './fixtures/viewer.mjs';

test.describe('Notes, LaTeX Palette & Text Formatting', () => {
    test('handles formatting insertion (middle-caret & wrapping), clipboard fallback, and arrow keys while typing', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();
        await viewer.openSidebar('latex');

        // Espiar navigator.clipboard.writeText
        await page.evaluate(() => {
            window.__clipboardWrites = [];
            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: {
                    writeText: async (text) => {
                        window.__clipboardWrites.push(text);
                    }
                }
            });
        });

        // 1. Sem editor ativo: botão de formatação mostra toast informativo e NÃO toca no clipboard
        await page.click('.latex-symbol-btn[data-item-id="fmt_bold"]');
        await expect(page.locator('.cmd-msg').first()).toBeVisible();
        expect(await page.evaluate(() => window.__clipboardWrites.length)).toBe(0);

        // Sem editor ativo: clicar num símbolo LaTeX copia para o clipboard
        await page.click('.latex-symbol-btn[data-item-id="alpha"]');
        expect(await page.evaluate(() => window.__clipboardWrites)).toContain('α');

        // 2. Criar uma nota aberta e testar cursor no meio (**|** e _{|})
        await page.evaluate(async () => {
            const session = window.pdfViewerState.currentSession;
            await session.notes.addNote(1, { x: 20, y: 20, text: '', isPinned: true });
            window.dispatchEvent(new CustomEvent('page-rendered', {
                detail: { pageNum: 1, wrapper: document.getElementById('page-wrapper-1') }
            }));
        });

        const editor = page.locator('#page-wrapper-1 .note-editor').first();
        await expect(editor).toBeVisible();
        await editor.click();

        await page.click('.latex-symbol-btn[data-item-id="fmt_bold"]');
        await page.keyboard.type('Importante');

        // Garantir que ArrowDown dentro da nota NÃO muda de página do PDF!
        const pageBeforeArrow = await page.locator('#page-input').inputValue();
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(150);
        expect(await page.locator('#page-input').inputValue()).toBe(pageBeforeArrow);

        // Selecionar texto, focar #latex-search, e envolver a seleção com Itálico
        await editor.evaluate((el) => {
            el.focus();
            el.textContent = 'texto alvo';
            const range = document.createRange();
            range.selectNodeContents(el);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            document.dispatchEvent(new Event('selectionchange'));
        });
        await page.fill('#latex-search', 'italico');
        await page.click('.latex-symbol-btn[data-item-id="fmt_italic"]');

        const rawAfterWrap = await editor.evaluate((el) => el.dataset.raw || el.textContent);
        expect(rawAfterWrap).toContain('*texto alvo*');

        viewer.assertNoErrors();
    });

    test('persists Spacious/Compact density and Symbol/Code insert mode (+ Shift+Click inversion)', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();
        await viewer.openSidebar('settings');

        // Alternar para Compacta + Código (\alpha)
        await page.click('[data-pref-value="compact"]');
        await page.click('[data-pref-value="cmd"]');

        await viewer.openSidebar('latex');
        await expect(page.locator('#latex-view')).toHaveClass(/latex-compact/);
        await expect(page.locator('.latex-symbol-cmd').first()).toBeHidden();

        // Recarregar e confirmar persistência
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('#page-wrapper-1[data-rendered="true"]');
        await viewer.openSidebar('latex');
        await expect(page.locator('#latex-view')).toHaveClass(/latex-compact/);

        // Testar modo 'cmd' normal vs Shift+Click (inverte para 'α')
        await page.evaluate(() => {
            window.__clipboardWrites = [];
            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: { writeText: async (text) => window.__clipboardWrites.push(text) }
            });
        });

        await page.click('.latex-symbol-btn[data-item-id="alpha"]');
        await page.click('.latex-symbol-btn[data-item-id="alpha"]', { modifiers: ['Shift'] });
        expect(await page.evaluate(() => window.__clipboardWrites)).toEqual(['\\alpha', 'α']);

        viewer.assertNoErrors();
    });
});
