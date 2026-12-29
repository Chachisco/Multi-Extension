import { test, expect } from './fixtures/viewer.mjs';

test.describe('Annotations, Undo/Redo History & Horizontal Panning', () => {
    test('supports Undo (Ctrl+Z) and Redo (Ctrl+Y / Ctrl+Shift+Z) for sticky notes and text boxes', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();

        // Criar uma nota via NotesManager (regista no HistoryManager) e atualizar o overlay da página
        await page.evaluate(async () => {
            const session = window.pdfViewerState.currentSession;
            await session.notes.addNote(1, { x: 25, y: 25, text: 'Nota de teste Undo', isPinned: true });
            window.dispatchEvent(new CustomEvent('notes-updated', { detail: { shouldRefresh: true } }));
        });
        await expect(page.locator('#page-wrapper-1 .sticky-note')).toHaveCount(1);

        // Undo com Ctrl+Z remove a nota da página e do storage
        await page.keyboard.press('Control+z');
        await expect(page.locator('#page-wrapper-1 .sticky-note')).toHaveCount(0);

        // Redo com Ctrl+Y restaura a nota
        await page.keyboard.press('Control+y');
        await expect(page.locator('#page-wrapper-1 .sticky-note')).toHaveCount(1);

        // Undo novamente e Redo com Ctrl+Shift+Z
        await page.keyboard.press('Control+z');
        await expect(page.locator('#page-wrapper-1 .sticky-note')).toHaveCount(0);
        await page.keyboard.press('Control+Shift+Z');
        await expect(page.locator('#page-wrapper-1 .sticky-note')).toHaveCount(1);

        viewer.assertNoErrors();
    });

    test('shifts PDF pages horizontally with the lateral slider', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();

        const slider = page.locator('#lateral-slider');
        await slider.evaluate((el) => {
            el.value = '-15';
            el.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const transform = await page.locator('#pages-container').evaluate((el) => el.style.transform);
        expect(transform).toBe('translateX(-150px)');

        viewer.assertNoErrors();
    });
});
