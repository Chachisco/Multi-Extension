import { test, expect } from './fixtures/viewer.mjs';

test.describe('Burn-in Preview Modal & LaTeX/Rich Formatting Export', () => {
    test('expands LaTeX symbols and rich formatting helpers consistently', async ({ viewer }) => {
        await viewer.open();

        const res = await viewer.page.evaluate(async () => {
            const mod = await import('./js/utils/formatting.js');
            const richHtml = mod.parseRichText('**Teorema** *de* __Gauss__ ==hi== `\\alpha` \\sum_{i=1}^n x_i^2 [x] ok', { silent: true });
            return {
                plainAlpha: mod.formatPlainText('\\alphaα∀\\forall'),
                plainCodeProtected: mod.formatPlainText('\\alpha `\\alpha` x^2 -> \\beta'),
                richAlpha: mod.parseRichText('\\alphaα∀\\forall', { silent: true }),
                hasRichPlain: mod.hasRichFormatting(mod.parseRichText('\\alphaα∀\\forall', { silent: true })),
                hasRichFormatted: mod.hasRichFormatting(richHtml),
                parsedLines: mod.parseHtmlToRichLines(richHtml)
            };
        });

        expect(res.plainAlpha).toBe('αα∀∀');
        expect(res.plainCodeProtected).toBe('α `\\alpha` x^2 → β');
        expect(res.richAlpha).toBe('αα∀∀');
        expect(res.hasRichPlain).toBe(false);
        expect(res.hasRichFormatted).toBe(true);
        expect(res.parsedLines.length).toBe(1);
        expect(res.parsedLines[0].some((r) => r.bold && r.text === 'Teorema')).toBe(true);
        expect(res.parsedLines[0].some((r) => r.code && r.text === '\\alpha')).toBe(true);
        expect(res.parsedLines[0].some((r) => r.sub && r.text === 'i=1')).toBe(true);
        expect(res.parsedLines[0].some((r) => r.sup && r.text === 'n')).toBe(true);

        viewer.assertNoErrors();
    });

    test('renders Burn-in modal cleanly across Native, Drawn and None modes with Unicode & LaTeX', async ({ viewer }) => {
        const { page } = viewer;
        await viewer.open();

        // Criar notas com LaTeX bruto, Unicode e Markdown + caixa de texto
        await page.evaluate(async () => {
            const session = window.pdfViewerState.currentSession;
            await session.notes.addNote(1, { x: 18, y: 18, text: '\\alphaα∀\\forall' });
            await session.notes.addNote(1, {
                x: 18,
                y: 38,
                text: '**Teorema**: \\sum_{i=1}^n \\alpha_i -> \\infty\n==Destaque== `\\alpha` [x] feito'
            });
            await session.notes.addTextBox(1, {
                x: 52,
                y: 18,
                text: 'Integral: \\int \\partial x = \\Omega',
                size: 12,
                color: '#0376db',
                align: 'left'
            });

            // Intercetar Blob PDF gerado para inspecionar anotações nativas
            window.__capturedBurnInBlobs = [];
            const origCreate = URL.createObjectURL.bind(URL);
            URL.createObjectURL = (blob) => {
                if (blob instanceof Blob && blob.type === 'application/pdf') {
                    window.__capturedBurnInBlobs.push(blob);
                }
                return origCreate(blob);
            };
        });

        // 1. Abrir modal de Burn-in (arranca em modo 'native')
        await page.locator('#btn-dl-burn').evaluate((el) => el.click());
        await expect(page.locator('#modal-preview')).not.toHaveClass(/hidden/);
        await page.waitForFunction(() => document.getElementById('preview-iframe').src.startsWith('blob:'));

        // Verificar dimensões saudáveis do modal e iframe (regressão do iframe colapsado)
        const metrics = await page.evaluate(() => {
            const modal = document.querySelector('#modal-preview .large-modal').getBoundingClientRect();
            const iframe = document.getElementById('preview-iframe').getBoundingClientRect();
            const confirmBg = getComputedStyle(document.getElementById('btn-preview-confirm')).backgroundColor;
            return {
                modalHeight: modal.height,
                iframeHeight: iframe.height,
                iframeWidth: iframe.width,
                confirmBg
            };
        });
        expect(metrics.modalHeight).toBeGreaterThan(500);
        expect(metrics.iframeHeight).toBeGreaterThan(400);
        expect(metrics.iframeWidth).toBeGreaterThan(800);
        expect(metrics.confirmBg).toBe('rgb(3, 118, 219)');

        // Validar via pdf.js que no modo Nativo as anotações gravam αα∀∀ (e não \alpha)
        const nativeContents = await page.evaluate(async () => {
            const blob = window.__capturedBurnInBlobs[window.__capturedBurnInBlobs.length - 1];
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const pdfjsLib = await import('./lib/pdf_js/build/pdf.mjs');
            const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
            const p1 = await doc.getPage(1);
            const annots = await p1.getAnnotations();
            return annots.filter((a) => a.subtype === 'Text').map((a) => a.contentsObj?.str ?? a.contents);
        });
        expect(nativeContents).toContain('αα∀∀');

        // 2. Alternar para 'draw' (Caixa amarela com fallback Canvas 3x para Unicode/Markdown)
        const nativeSrc = await page.evaluate(() => document.getElementById('preview-iframe').src);
        await page.check('input[name="note-export-type"][value="draw"]');
        await page.waitForFunction(
            (prev) => {
                const src = document.getElementById('preview-iframe').src;
                return src.startsWith('blob:') && src !== prev;
            },
            nativeSrc
        );
        await expect(page.locator('.cmd-msg.error')).toHaveCount(0);

        // 3. Alternar para 'none'
        const drawnSrc = await page.evaluate(() => document.getElementById('preview-iframe').src);
        await page.check('input[name="note-export-type"][value="none"]');
        await page.waitForFunction(
            (prev) => {
                const src = document.getElementById('preview-iframe').src;
                return src.startsWith('blob:') && src !== prev;
            },
            drawnSrc
        );
        await expect(page.locator('.cmd-msg.error')).toHaveCount(0);

        viewer.assertNoErrors();
    });
});
