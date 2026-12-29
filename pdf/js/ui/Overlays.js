import { appState } from '../core/AppState.js';
import { pdfEngine } from '../core/PdfEngine.js';
import { parseRichText } from '../utils/formatting.js';
import { jumpTo } from '../utils/navigation.js';
import { logger } from '../services/LoggerService.js';
import { t } from '../services/I18nService.js';
import { storageService } from '../services/StorageService.js';
import { SelectionToolbar } from './SelectionToolbar.js';
import { modals } from './Modals.js';
import { EraserController } from './EraserController.js';

function segmentIntersectsRect(start, end, rect) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    let min = 0;
    let max = 1;

    for (const [direction, distance] of [
        [-dx, start.x - rect.left],
        [dx, rect.right - start.x],
        [-dy, start.y - rect.top],
        [dy, rect.bottom - start.y]
    ]) {
        if (direction === 0) {
            if (distance < 0) return false;
            continue;
        }

        const ratio = distance / direction;
        if (direction < 0) min = Math.max(min, ratio);
        else max = Math.min(max, ratio);
        if (min > max) return false;
    }

    return true;
}

function pointSegmentDistance(point, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y);
    const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function segmentsIntersect(a, b, c, d) {
    const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const onSegment = (p, q, r) =>
        q.x >= Math.min(p.x, r.x) && q.x <= Math.max(p.x, r.x) &&
        q.y >= Math.min(p.y, r.y) && q.y <= Math.max(p.y, r.y);
    const abC = cross(a, b, c);
    const abD = cross(a, b, d);
    const cdA = cross(c, d, a);
    const cdB = cross(c, d, b);

    if (abC === 0 && onSegment(a, c, b)) return true;
    if (abD === 0 && onSegment(a, d, b)) return true;
    if (cdA === 0 && onSegment(c, a, d)) return true;
    if (cdB === 0 && onSegment(c, b, d)) return true;
    return (abC > 0) !== (abD > 0) && (cdA > 0) !== (cdB > 0);
}

function segmentDistance(a, b, c, d) {
    if (segmentsIntersect(a, b, c, d)) return 0;
    return Math.min(
        pointSegmentDistance(a, c, d),
        pointSegmentDistance(b, c, d),
        pointSegmentDistance(c, a, b),
        pointSegmentDistance(d, a, b)
    );
}

export class Overlays {
    constructor(state = appState, engine = pdfEngine) {
        this.state = state;
        this.engine = engine;
        this.container = document.getElementById('pages-container');
        this.notesSidebar = document.getElementById('notes-sidebar');

        // Estado do desenho livre
        this.isDrawing = false;
        this.currentPath = [];
        this.activeCanvas = null;
        this.activeCtx = null;
        this.currentDrawingPage = null;
        this.pendingDrawingStrokes = new Map();

        // Caixa de texto ativa e último editor focado (para inserção de símbolos LaTeX)
        this.activeTextBox = null;
        this.lastEditableTarget = null;
        this.selectionToolbar = new SelectionToolbar();
        this.selectedObject = null;
        this.annotationElements = new WeakMap();
        this.eraserController = new EraserController({
            container: this.container,
            isEnabled: () => this.state.eraserActive,
            getHistory: () => this.state.currentSession?.history,
            onError: error => logger.error('Não foi possível aplicar a borracha.', error)
        });
        this.eraserController.registerProvider(this._createAnnotationEraserProvider());
        this.eraserController.registerProvider(this._createDrawingEraserProvider());

        this._initEvents();
    }

    _initEvents() {
        // Escuta quando o PdfEngine termina de renderizar uma página
        window.addEventListener('page-rendered', e => {
            const { pageNum, wrapper } = e.detail;
            this.renderPageOverlays(pageNum, wrapper);
        });

        // Clique na folha para criar Caixas de Texto (se a ferramenta de texto estiver ativa)
        this.container.addEventListener('click', e => this._handlePageClick(e));
        this.container.addEventListener('mousedown', e => {
            this.pointerStart = { x: e.clientX, y: e.clientY };
        });
        this.container.addEventListener('mouseup', e => this._handleModifiedPageClick(e));
        document.addEventListener('pointerdown', e => {
            if (e.target.closest('.pdf-selection-toolbar, .free-text-box, .pdf-bookmark-icon, #latex-view')) return;
            this._clearSelection();
            if (!e.target.closest('.textLayer')) {
                window.getSelection()?.removeAllRanges();
            }
            if (e.target.closest('.sticky-note')) return;
            document.querySelectorAll('.sticky-note.active:not(.pinned)').forEach(note => note.classList.remove('active'));
        });
        window.addEventListener('create-sticky-note', () => this.createStickyNote());
        window.addEventListener('insert-latex-symbol', e => this._handleInsertLatexSymbol(e));
        window.addEventListener('session-changed', () => {
            this.eraserController.cancel();
            this.lastEditableTarget = null;
            document.querySelectorAll('.sticky-note.active:not(.pinned)').forEach(note => note.classList.remove('active'));
        });
        this.state.addEventListener('tools-deactivated', () => this.eraserController.cancel());

        document.addEventListener('mouseup', event => this._handleTextSelection(event));

        // Atualização da régua lateral quando notas ou marcadores mudam
        window.addEventListener('notes-updated', event => {
            if (event.detail?.shouldRefresh) {
                this._refreshPageOverlays('notes').catch(error => logger.error('Não foi possível atualizar as notas visíveis.', error));
            }
            this.updateRulerMarkers().catch(error => logger.error('Não foi possível atualizar a régua de notas.', error));
        });
        window.addEventListener('bookmarks-updated', () => {
            this._refreshPageOverlays('bookmarks').catch(error => logger.error('Não foi possível atualizar os marcadores visíveis.', error));
            this.updateRulerMarkers().catch(error => logger.error('Não foi possível atualizar a régua de marcadores.', error));
        });
        window.addEventListener('textboxes-updated', event => {
            if (event.detail?.shouldRefresh) {
                this._refreshPageOverlays('textboxes').catch(error => logger.error('Não foi possível atualizar as caixas de texto visíveis.', error));
            }
        });
        // event for hiding floating menu when esc clicked
        window.addEventListener('keydown', e => {
            if (e.key === 'Escape' && !this.selectionToolbar.element.hidden) {
                this.selectionToolbar.hide();
            }
        });
    }

    // =========================================================================
    // 1. RENDERIZAÇÃO COMPLETA DAS CAMADAS DE UMA PÁGINA
    // =========================================================================
    async renderPageOverlays(pageNum, wrapper) {
        const session = this.state.currentSession;
        if (!session) return;

        // 1. Carrega Marcadores Visuais da página
        await this._loadBookmarks(pageNum, wrapper);

        // 2. Carrega Sticky Notes
        await this._loadNotes(pageNum, wrapper);

        // 3. Carrega Caixas de Texto Livres
        await this._loadTextBoxes(pageNum, wrapper);

        // 4. Restaura desenhos e anotações persistentes
        await this._loadAnnotations(pageNum, wrapper);
        await this._loadDrawings(pageNum, wrapper);

        // 5. Inicializa o Canvas de Desenho Livre
        this._setupDrawingLayer(pageNum, wrapper);

        // 6. Configura os Botões Flutuantes da Página (Rodar, Apagar, Copiar)
        this._setupPageActionButtons(pageNum, wrapper);

        // 7. Atualiza a régua lateral
        this.updateRulerMarkers();
    }

    async _refreshPageOverlays(layer) {
        const loaders = {
            notes: this._loadNotes.bind(this),
            bookmarks: this._loadBookmarks.bind(this),
            textboxes: this._loadTextBoxes.bind(this)
        };
        const load = loaders[layer];
        if (!load) return;

        const viewportRect = this.engine.viewport?.getBoundingClientRect();
        const wrappers = [...this.container.querySelectorAll('.page-wrapper')].filter(wrapper => {
            if (wrapper.dataset.rendered === 'true') return true;
            if (!viewportRect) return false;
            const rect = wrapper.getBoundingClientRect();
            return rect.bottom > viewportRect.top && rect.top < viewportRect.bottom;
        });
        await Promise.all(wrappers.map(wrapper => load(
            Number(wrapper.dataset.pageNumber),
            wrapper
        )));
    }

    // =========================================================================
    // 2. STICKY NOTES (POST-ITS AMARELOS)
    // =========================================================================
    async _loadNotes(pageNum, wrapper) {
        const overlay = wrapper.querySelector('.notes-overlay');
        if (!overlay || !this.state.currentSession?.notes) return;
        overlay.innerHTML = '';

        const notes = await this.state.currentSession.notes.loadNotesForPage(pageNum);
        notes.forEach(note => this._createStickyNoteDOM(overlay, pageNum, note));
    }

    _createStickyNoteDOM(overlay, pageNum, note) {
        const el = document.createElement('div');
        el.className = 'sticky-note';
        el.dataset.noteId = note.id;
        if (note.isPinned) { el.classList.add('active', 'pinned'); }
        if (note.isLocked) el.classList.add('locked');
        if (!note.isExportable) el.classList.add('ghost-note');

        el.style.left = `${note.x}%`;
        el.style.top = `${note.y}%`;

        el.innerHTML = `
            <div class="note-popup">
                <div class="note-header">
                    <button class="eye-btn" title="${note.isExportable ? t('note_public', 'Pública') : t('note_private', 'Privada')}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                    </button>
                    <button class="copy-btn" title="${t('note_copy', 'Copiar')}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    </button>
                    <button class="lock-btn" title="${t('note_lock', 'Trancar')}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                    </button>
                    <button class="pin-btn" title="${t('note_pin', 'Fixar')}">
                        <svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>
                    </button>
                    <button class="del-btn" title="${t('note_delete', 'Apagar')}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    </button>
                </div>
                <div class="note-editor" contenteditable="${!note.isLocked}"></div>
            </div>
        `;

        const editor = el.querySelector('.note-editor');
        editor.dataset.raw = note.text;
        editor.innerHTML = note.text ? parseRichText(note.text) : '';
        if (note.width) editor.style.width = note.width;
        if (note.height) editor.style.height = note.height;

        this._bindStickyNoteEvents(el, editor, pageNum, note, overlay);
        overlay.appendChild(el);
    }

    _bindStickyNoteEvents(el, editor, pageNum, note, overlay) {
        const manager = this.state.currentSession.notes;

        // Alternar Abertura / Fecho
        el.onclick = e => {
            e.stopPropagation();
            document.querySelectorAll('.sticky-note.active:not(.pinned)').forEach(n => {
                if (n !== el) n.classList.remove('active');
            });
            el.classList.add('active');
        };

        // Edição de Texto e Rich Text
        const rememberNoteTarget = () => {
            if (note.isLocked) return;
            const { start, end } = this._getContentEditableSelectionOffsets(editor);
            this.lastEditableTarget = {
                type: 'note',
                el,
                editor,
                pageNum,
                note,
                caretStart: start,
                caretEnd: end
            };
        };

        editor.onfocus = () => {
            if (!note.isLocked) {
                editor.innerText = editor.dataset.raw;
                rememberNoteTarget();
            }
        };
        editor.addEventListener('input', () => {
            if (note.isLocked) return;
            editor.dataset.raw = editor.innerText;
            rememberNoteTarget();
        });
        editor.addEventListener('keyup', rememberNoteTarget);
        editor.addEventListener('mouseup', rememberNoteTarget);
        editor.onblur = () => {
            if (note.isLocked) return;
            rememberNoteTarget();
            editor.dataset.raw = editor.innerText;
            editor.innerHTML = parseRichText(editor.dataset.raw);
            manager.updateNote(pageNum, note.id, n => {
                n.text = editor.dataset.raw;
                n.width = editor.style.width;
                n.height = editor.style.height;
            });
        };
        editor.addEventListener('paste', e => {
            e.preventDefault();
            const text = e.clipboardData?.getData('text/plain') || '';
            document.execCommand('insertText', false, text);
        });
        editor.addEventListener('keydown', e => {
            if (e.key === 'Escape') {
                if (!note.isPinned) el.classList.remove('active');
                editor.blur();
            }
            if (e.ctrlKey && (e.key === 'Delete' || e.key === 'Backspace')) {
                e.preventDefault();
                el.querySelector('.del-btn').click();
            }
        });

        // Botões de Ação
        el.querySelector('.eye-btn').onclick = e => {
            e.stopPropagation();
            const exportable = note.toggleExportable();
            el.classList.toggle('ghost-note', !exportable);
            e.currentTarget.title = exportable ? t('note_public', 'Pública') : t('note_private', 'Privada');
            manager.updateNote(pageNum, note.id, n => n.isExportable = exportable);
        };

        el.querySelector('.lock-btn').onclick = e => {
            e.stopPropagation();
            const locked = note.toggleLock();
            el.classList.toggle('locked', locked);
            editor.contentEditable = !locked;
            if (locked) editor.blur();
            manager.updateNote(pageNum, note.id, n => n.isLocked = locked);
        };

        el.querySelector('.pin-btn').onclick = e => {
            e.stopPropagation();
            const pinned = note.togglePin();
            el.classList.toggle('pinned', pinned);
            manager.updateNote(pageNum, note.id, n => n.isPinned = pinned);
        };

        el.querySelector('.del-btn').onclick = async e => {
            e.stopPropagation();
            try {
                if (await manager.deleteNote(note.id, pageNum)) el.remove();
            } catch (error) {
                logger.error('Não foi possível apagar a nota.', error);
            }
        };

        // Copiar Texto (Clique: Formatado, Shift+Clique: RAW)
        el.querySelector('.copy-btn').onclick = async e => {
            e.stopPropagation();
            const isRaw = e.shiftKey;
            const textToCopy = isRaw ? editor.dataset.raw : editor.innerText;
            try {
                await navigator.clipboard.writeText(textToCopy);
                logger.success(isRaw ? t('copied_raw', 'Copiado (Markdown)!') : t('copied_text', 'Copiado!'));
            } catch (error) {
                logger.error(t('note_copy_failed', 'Não foi possível copiar o conteúdo da nota.'), error);
            }
        };

        // Arrasto do Post-it
        this._makeDraggable(el, overlay, (newX, newY) => {
            note.x = newX;
            note.y = newY;
            manager.updateNote(pageNum, note.id, n => { n.x = newX; n.y = newY; });
        });
    }

    // =========================================================================
    // 3. CAIXAS DE TEXTO LIVRE E WIDGETS
    // =========================================================================
    async _loadTextBoxes(pageNum, wrapper) {
        const overlay = wrapper.querySelector('.textboxes-overlay');
        if (!overlay || !this.state.currentSession?.notes) return;
        if (this.selectedObject && overlay.contains(this.selectedObject)) this._clearSelection();
        overlay.innerHTML = '';

        const boxes = await this.state.currentSession.notes.loadTextBoxesForPage(pageNum);
        boxes.forEach(box => this._createTextBoxDOM(overlay, pageNum, box));
    }

    _createTextBoxDOM(overlay, pageNum, box, startEditing = false) {
        const el = document.createElement('div');
        el.className = 'free-text-box';
        el.dataset.textboxId = box.id;
        el.tabIndex = 0;
        el.style.left = `${box.x}%`;
        el.style.top = `${box.y}%`;
        el.style.width = box.width;
        el.style.height = box.height;
        el.style.setProperty('--saved-font-size', `${box.size}px`);

        if (box.isWidget) el.classList.add('is-widget');

        // 1. Rich Text / LaTeX layer
        const display = document.createElement('div');
        display.className = 'free-text-display';
        display.style.color = box.color;
        display.style.textAlign = box.align;
        display.innerHTML = box.text ? parseRichText(box.text) : '';

        // 2. Writing layer (Textarea)
        const textarea = document.createElement('textarea');
        textarea.className = 'free-text-input';
        textarea.value = box.text;
        textarea.style.color = box.color;
        textarea.style.textAlign = box.align;
        textarea.placeholder = box.isWidget ? t('widget_placeholder', 'Campo de Formulário') : t('write_placeholder', 'Escreve...');

        // if widget, only textarea
        if (!box.isWidget) {
            el.appendChild(display);
        }
        el.appendChild(textarea);
        overlay.appendChild(el);

        let saveQueue = Promise.resolve();
        const save = () => {
            box.text = textarea.value;
            box.width = el.style.width;
            box.height = el.style.height;
            if (!box.isWidget) {
                display.innerHTML = box.text ? parseRichText(box.text) : '';
            }
            saveQueue = saveQueue.then(async () => {
                const manager = this.state.currentSession?.notes;
                if (!manager) return;
                const boxes = await manager.loadTextBoxesForPage(pageNum);
                if (!boxes.some(item => item.id === box.id)) boxes.push(box);
                await manager.saveTextBoxes(pageNum, boxes);
            }).catch(error => {
                logger.error('Não foi possível guardar a caixa de texto.', error);
            });
            return saveQueue;
        };

        const rememberTextBoxTarget = () => {
            this.lastEditableTarget = {
                type: 'textbox',
                el,
                textarea,
                selectionStart: textarea.selectionStart ?? textarea.value.length,
                selectionEnd: textarea.selectionEnd ?? textarea.value.length
            };
        };

        textarea.addEventListener('focus', rememberTextBoxTarget);
        textarea.addEventListener('keyup', rememberTextBoxTarget);
        textarea.addEventListener('mouseup', rememberTextBoxTarget);
        textarea.addEventListener('input', () => {
            rememberTextBoxTarget();
            save();
        });
        const resizeObserver = new ResizeObserver(() => save());
        resizeObserver.observe(el);

        const showSelectionToolbar = () => {
            this._clearSelection();
            this.selectedObject = el;
            el.classList.add('is-selected');
            el.focus({ preventScroll: true });
            this.selectionToolbar.show(el, [
                {
                    label: t('selection_edit', 'Editar'),
                    icon: 'edit',
                    onClick: () => {
                        this.selectionToolbar.hide();
                        startTextEditing();
                    }
                },
                {
                    label: t('selection_delete', 'Apagar'),
                    icon: 'delete',
                    onClick: async () => {
                        await saveQueue;
                        const deleted = await this._removeTextBox(pageNum, box.id);
                        if (!deleted) return;
                        this._clearSelection();
                        el.remove();
                        resizeObserver.disconnect();
                    }
                }
            ]);
        };

        const startTextEditing = () => {
            showSelectionToolbar();
            this.selectionToolbar.hide();
            el.classList.add('is-editing');
            textarea.style.display = 'block';
            textarea.focus();
            textarea.select();
        };

        el.ondblclick = startTextEditing;

        el.onkeydown = async e => {
            if (e.key === 'Enter' && !el.classList.contains('is-editing')) {
                e.preventDefault();
                startTextEditing();
                return;
            }
            if ((e.key === 'Delete' || e.key === 'Backspace') && !el.classList.contains('is-editing')) {
                e.preventDefault();
                await saveQueue;
                const deleted = await this._removeTextBox(pageNum, box.id);
                if (!deleted) return;
                this._clearSelection();
                el.remove();
                resizeObserver.disconnect();
            }
        };

        textarea.onblur = async () => {
            rememberTextBoxTarget();
            el.classList.remove('is-editing');
            if (!box.isWidget) {
                display.innerHTML = box.text ? parseRichText(box.text) : '';
            }

            if (textarea.value.trim() === '' && !box.isWidget) {
                this._clearSelection();
                el.remove();
                resizeObserver.disconnect();
                await saveQueue;
                await this._removeTextBox(pageNum, box.id);
            }
        };

        this._makeDraggable(el, overlay, (newX, newY) => {
            box.x = newX;
            box.y = newY;
            save();
        }, showSelectionToolbar);

        if (startEditing) startTextEditing();
    }

    async _removeTextBox(pageNum, boxId) {
        const manager = this.state.currentSession?.notes;
        if (!manager) return false;
        try {
            await manager.deleteTextBox(pageNum, boxId);
            return true;
        } catch (error) {
            logger.error('Não foi possível apagar a caixa de texto.', error);
            return false;
        }
    }

    // =========================================================================
    // 4. CAMADA DE DESENHO LIVRE E BORRACHA
    // =========================================================================
    _setupDrawingLayer(pageNum, wrapper) {
        const canvas = wrapper.querySelector('.drawing-canvas');
        if (!canvas) return;

        const pageCanvas = wrapper.querySelector('canvas:not(.drawing-canvas)');
        canvas.width = pageCanvas.width;
        canvas.height = pageCanvas.height;
        canvas.style.width = pageCanvas.style.width;
        canvas.style.height = pageCanvas.style.height;
        const ctx = canvas.getContext('2d');
        canvas.classList.toggle('active', this.state.freehandActive);

        // Redesenha os traços existentes da página
        this._redrawPageStrokes(
            ctx,
            this.state.drawings[pageNum] || [],
            canvas.width,
            canvas.height,
            this.pendingDrawingStrokes.get(pageNum)
        );

        let startPoint = null;
        let currentPoint = null;

        canvas.onmousedown = e => {
            if (!this.state.freehandActive || e.button !== 0) return;
            this.isDrawing = true;
            this.activeCanvas = canvas;
            this.activeCtx = ctx;
            this.currentDrawingPage = pageNum;

            const rect = canvas.getBoundingClientRect();
            startPoint = {
                x: (e.clientX - rect.left) / rect.width,
                y: (e.clientY - rect.top) / rect.height
            };
            currentPoint = { ...startPoint };

            ctx.strokeStyle = this.state.currentAnnotationColor;
            ctx.lineWidth = this.state.currentAnnotationSize;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            const shapeType = this.state.currentDrawingShape || 'freehand';

            if (shapeType === 'freehand') {
                this.currentPath = [startPoint];
                ctx.beginPath();
                ctx.moveTo(startPoint.x * canvas.width, startPoint.y * canvas.height);
            }
        };

        canvas.onmousemove = e => {
            if (!this.isDrawing || this.activeCanvas !== canvas) return;
            const rect = canvas.getBoundingClientRect();
            currentPoint = {
                x: (e.clientX - rect.left) / rect.width,
                y: (e.clientY - rect.top) / rect.height
            };

            const shapeType = this.state.currentDrawingShape || 'freehand';

            if (shapeType === 'freehand') {
                this.currentPath.push(currentPoint);
                ctx.lineTo(currentPoint.x * canvas.width, currentPoint.y * canvas.height);
                ctx.stroke();
            } else {
                // FORMAS: Limpa o canvas e redesenha o preview em tempo real
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                this._redrawPageStrokes(
                    ctx,
                    this.state.drawings[pageNum] || [],
                    canvas.width,
                    canvas.height,
                    this.pendingDrawingStrokes.get(pageNum)
                );

                // Desenha a forma atual enquanto arrastas o rato
                this._drawSingleShape(
                    ctx,
                    shapeType,
                    startPoint,
                    currentPoint,
                    canvas.width,
                    canvas.height,
                    this.state.currentAnnotationColor,
                    this.state.currentAnnotationSize
                );
            }
        };

        const finish = e => {
            if (!this.isDrawing || !startPoint) return;
            this.isDrawing = false;

            const rect = canvas.getBoundingClientRect();
            const endPoint = e ? {
                x: (e.clientX - rect.left) / rect.width,
                y: (e.clientY - rect.top) / rect.height
            } : currentPoint;

            const shapeType = this.state.currentDrawingShape || 'freehand';

            let stroke = null;
            if (shapeType === 'freehand' && this.currentPath.length >= 2) {
                stroke = {
                    type: 'freehand',
                    path: [...this.currentPath],
                    color: this.state.currentAnnotationColor,
                    size: this.state.currentAnnotationSize
                };
            } else if (shapeType !== 'freehand') {
                // Guarda com os dois pontos: início e fim
                stroke = {
                    type: shapeType,
                    path: [startPoint, endPoint],
                    color: this.state.currentAnnotationColor,
                    size: this.state.currentAnnotationSize
                };
            }

            if (stroke) {
                this._commitDrawing(pageNum, stroke);
            }

            startPoint = null;
            currentPoint = null;
            this.currentPath = [];
        };

        canvas.onmouseup = finish;
        canvas.onmouseleave = finish;
    }

    _commitDrawing(pageNum, stroke) {
        const session = this.state.currentSession;
        if (!session) return;

        this.state.drawings[pageNum] = this.state.drawings[pageNum] || [];
        this.state.drawings[pageNum].push(stroke);

        // Grava no Storage
        storageService.savePageItems(session.id, pageNum, 'drawings', this.state.drawings[pageNum])
            .catch(error => logger.error('Não foi possível guardar o desenho.', error));

        // Regista no Histórico (Undo / Redo funcional para desenhos e formas!)
        if (session.history) {
            session.history.record({
                label: `Desenhar ${stroke.type}`,
                undo: async () => {
                    const list = this.state.drawings[pageNum] || [];
                    this.state.drawings[pageNum] = list.filter(s => s !== stroke);
                    await storageService.savePageItems(session.id, pageNum, 'drawings', this.state.drawings[pageNum]);
                    this._redrawDrawingPage(pageNum);
                },
                redo: async () => {
                    this.state.drawings[pageNum] = this.state.drawings[pageNum] || [];
                    this.state.drawings[pageNum].push(stroke);
                    await storageService.savePageItems(session.id, pageNum, 'drawings', this.state.drawings[pageNum]);
                    this._redrawDrawingPage(pageNum);
                }
            });
        }
    }

    _redrawPageStrokes(ctx, strokes, width, height, pendingStrokes = new Set()) {
        strokes.forEach(s => {
            if (!s.path || s.path.length < 2) return;
            const color = pendingStrokes?.has(s) ? '#888888' : s.color;
            const shape = s.type || 'freehand';

            if (shape === 'freehand') {
                ctx.beginPath();
                ctx.strokeStyle = color;
                ctx.lineWidth = s.size;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.moveTo(s.path[0].x * width, s.path[0].y * height);
                s.path.slice(1).forEach(p => ctx.lineTo(p.x * width, p.y * height));
                ctx.stroke();
            } else {
                this._drawSingleShape(ctx, shape, s.path[0], s.path[1], width, height, color, s.size);
            }
        });
    }

    _drawSingleShape(ctx, shape, start, end, width, height, color, size) {
        const x0 = start.x * width;
        const y0 = start.y * height;
        const x1 = end.x * width;
        const y1 = end.y * height;

        ctx.strokeStyle = color;
        ctx.lineWidth = size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();

        if (shape === 'line') {
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();
        } else if (shape === 'rect') {
            ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        } else if (shape === 'circle') {
            const rx = Math.abs(x1 - x0) / 2;
            const ry = Math.abs(y1 - y0) / 2;
            const cx = (x0 + x1) / 2;
            const cy = (y0 + y1) / 2;
            ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
            ctx.stroke();
        } else if (shape === 'arrow') {
            // Linha principal
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();

            // Cabeça da seta
            const headlen = Math.max(10, size * 3);
            const angle = Math.atan2(y1 - y0, x1 - x0);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 - headlen * Math.cos(angle - Math.PI / 6), y1 - headlen * Math.sin(angle - Math.PI / 6));
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 - headlen * Math.cos(angle + Math.PI / 6), y1 - headlen * Math.sin(angle + Math.PI / 6));
            ctx.stroke();
        }
    }

    async _loadDrawings(pageNum, wrapper) {
        const session = this.state.currentSession;
        const canvas = wrapper.querySelector('.drawing-canvas');
        if (!session || !canvas) return;
        this.state.drawings[pageNum] = await session.notes.storage.loadPageItems(
            session.id,
            pageNum,
            'drawings'
        );
    }

    // =========================================================================
    // 5. DESTAQUES E SUBLINHADOS (SELEÇÃO DE TEXTO)
    // =========================================================================
    _handleTextSelection(event) {
        if (this.state.annotationActive) {
            this._applyTextAnnotation();
            return;
        }
        if (!event.target.closest('.textLayer')) return;

        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || !selection.rangeCount) return;

        const range = selection.getRangeAt(0).cloneRange();
        const text = selection.toString().trim();
        const source = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
            ? range.commonAncestorContainer
            : range.commonAncestorContainer.parentElement;
        const wrapper = source?.closest('.page-wrapper');
        if (!text || !wrapper || !wrapper.querySelector('.textLayer')?.contains(range.startContainer)) return;

        const rect = range.getBoundingClientRect();
        const anchor = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
        this._showTextSelectionToolbar(anchor, range, text, wrapper);
    }

    _showTextSelectionToolbar(anchor, range, text, wrapper) {
        const pageNum = Number(wrapper.dataset.pageNumber);
        const addBookmark = async () => {
            const manager = this.state.currentSession?.bookmarks;
            const session = this.state.currentSession;
            if (!manager || !session?.pdfDoc) return;

            const page = await session.pdfDoc.getPage(pageNum);
            const vp = page.getViewport({ scale: this.state.currentScale, rotation: (page.rotate || 0) + this.state.pageRotation });
            const pageRect = wrapper.getBoundingClientRect();

            const cleanLines = mergeClientRects([...range.getClientRects()]);

            const rects = cleanLines.map(r => ({
                x: ((r.left - pageRect.left) / pageRect.width) * 100,
                y: ((r.top - pageRect.top) / pageRect.height) * 100,
                w: (r.width / pageRect.width) * 100,
                h: (r.height / pageRect.height) * 100
            }));

            const clickX = anchor.left - pageRect.left;
            const clickY = anchor.top - pageRect.top;
            const [pdfX, pdfY] = vp.convertToPdfPoint(clickX, clickY);

            const htmlY = Math.max(0, Math.min(100, (clickY / pageRect.height) * 100));

            await manager.addBookmark(pageNum, htmlY, text.slice(0, 30), {
                pdfX,
                pdfY,
                pdfW: anchor.width / this.state.currentScale,
                rects
            });

            this.selectionToolbar.hide();
            window.getSelection()?.removeAllRanges();
        };

        this.selectionToolbar.showAt(anchor, [
            {
                label: t('selection_copy', 'Copiar'),
                icon: 'copy',
                onClick: async () => {
                    await navigator.clipboard.writeText(text);
                    logger.success(t('copied_text', 'Copiado!'));
                    this.selectionToolbar.hide();
                }
            },
            {
                label: t('selection_bookmark', 'Criar marcador'),
                icon: 'bookmark',
                onClick: addBookmark
            },
            {
                label: t('selection_highlight', 'Destacar'),
                icon: 'highlight',
                onClick: () => this._showAnnotationOptions(anchor, range, 'highlight', text, wrapper)
            },
            {
                label: t('selection_underline', 'Sublinhar'),
                icon: 'underline',
                onClick: () => this._showAnnotationOptions(anchor, range, 'underline', text, wrapper)
            }
        ]);
    }

    _showAnnotationOptions(anchor, range, mode, text, wrapper) {
        let selectedColor = this.state.currentAnnotationColor;
        const colorButtons = [
            ['#ffeb3b', t('color_yellow', 'Amarelo')],
            ['#8be28b', t('color_green', 'Verde')],
            ['#80d8ff', t('color_blue', 'Azul')],
            ['#ff9f9f', t('color_red', 'Vermelho')]
        ].map(([value, label]) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'pdf-selection-color';
            button.style.backgroundColor = value;
            button.title = `${t('selection_color', 'Cor')}: ${label}`;
            button.setAttribute('aria-label', button.title);
            button.setAttribute('aria-pressed', String(value === selectedColor));
            button.classList.toggle('active', value === selectedColor);
            button.addEventListener('click', event => {
                event.stopPropagation();
                selectedColor = value;
                this.state.currentAnnotationColor = value;
                window.dispatchEvent(new CustomEvent('annotation-tool-options-changed'));
                colorButtons.forEach(colorButton => {
                    const active = colorButton === button;
                    colorButton.classList.toggle('active', active);
                    colorButton.setAttribute('aria-pressed', String(active));
                });
            });
            return button;
        });

        let selectedSize = this.state.currentAnnotationSize;
        const sizeButtons = [
            ['2', t('size_thin', 'Fina')],
            ['4', t('size_medium', 'Média')],
            ['7', t('size_thick', 'Grossa')]
        ].map(([value, label]) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'pdf-selection-size';
            button.title = `${t('selection_thickness', 'Espessura')}: ${label}`;
            button.setAttribute('aria-label', button.title);
            button.setAttribute('aria-pressed', String(Number(value) === selectedSize));
            button.classList.toggle('active', Number(value) === selectedSize);
            button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="${value}" stroke-linecap="round"/></svg>`;
            button.addEventListener('click', event => {
                event.stopPropagation();
                selectedSize = Number(value);
                this.state.currentAnnotationSize = selectedSize;
                window.dispatchEvent(new CustomEvent('annotation-tool-options-changed'));
                sizeButtons.forEach(sizeButton => {
                    const active = sizeButton === button;
                    sizeButton.classList.toggle('active', active);
                    sizeButton.setAttribute('aria-pressed', String(active));
                });
            });
            return button;
        });

        const divider = document.createElement('div');
        divider.className = 'pdf-selection-divider';
        divider.setAttribute('role', 'separator');

        this.selectionToolbar.showAt(anchor, [
            {
                label: t('selection_apply', 'Aplicar'),
                icon: 'apply',
                onClick: () => {
                    this.state.currentAnnotationColor = selectedColor;
                    this.state.currentAnnotationSize = selectedSize;
                    this._applyTextAnnotation(range, { mode, color: selectedColor, size: selectedSize });
                    this.selectionToolbar.hide();
                }
            },
            {
                label: t('selection_back', 'Voltar'),
                icon: 'back',
                onClick: () => this._showTextSelectionToolbar(anchor, range, text, wrapper)
            }
        ], [...colorButtons, divider, ...sizeButtons]);
    }

    _applyTextAnnotation(rangeOverride = null, options = {}) {
        const sel = window.getSelection();
        if (!rangeOverride && (!sel || sel.isCollapsed || !sel.rangeCount)) return;

        const range = rangeOverride || sel.getRangeAt(0);
        const source = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
            ? range.commonAncestorContainer
            : range.commonAncestorContainer.parentElement;
        const wrapper = source?.closest('.page-wrapper');
        if (!wrapper || !wrapper.querySelector('.textLayer')?.contains(range.startContainer)) return;

        const pageNum = parseInt(wrapper.dataset.pageNumber, 10);
        const layer = wrapper.querySelector('.annotation-layer');
        const wrapperRect = wrapper.getBoundingClientRect();

        const rects = mergeClientRects([...range.getClientRects()]);
        const annotations = this.state.annotations[pageNum] || [];
        const addedAnnotations = [];
        const marks = [];
        rects.forEach(r => {
            const annotation = {
                mode: options.mode || this.state.currentAnnotationMode,
                color: options.color ?? this.state.currentAnnotationColor,
                size: options.size ?? this.state.currentAnnotationSize,
                x: ((r.left - wrapperRect.left) / wrapperRect.width) * 100,
                y: ((r.top - wrapperRect.top) / wrapperRect.height) * 100,
                width: (r.width / wrapperRect.width) * 100,
                height: (r.height / wrapperRect.height) * 100
            };
            const mark = document.createElement('div');
            mark.className = `annotation-mark ${annotation.mode}`;
            this._styleAnnotation(mark, annotation);
            this.annotationElements.set(mark, { pageNum, annotation });
            layer.appendChild(mark);
            annotations.push(annotation);
            addedAnnotations.push(annotation);
            marks.push(mark);
        });

        this.state.annotations[pageNum] = annotations;
        const session = this.state.currentSession;
        if (addedAnnotations.length && session?.history) {
            const addedSet = new Set(addedAnnotations);
            const saveAnnotations = () => session.notes.storage.savePageItems(
                session.id,
                pageNum,
                'annotations',
                this.state.annotations[pageNum] || []
            );
            session.history.record({
                label: options.mode === 'underline' ? 'Sublinhar texto' : 'Destacar texto',
                undo: async () => {
                    this.state.annotations[pageNum] = (this.state.annotations[pageNum] || [])
                        .filter(annotation => !addedSet.has(annotation));
                    marks.forEach(mark => mark.remove());
                    await saveAnnotations();
                },
                redo: async () => {
                    const current = this.state.annotations[pageNum] || [];
                    addedAnnotations.forEach(annotation => {
                        if (!current.includes(annotation)) current.push(annotation);
                    });
                    this.state.annotations[pageNum] = current;
                    marks.forEach(mark => {
                        if (layer.isConnected) layer.appendChild(mark);
                    });
                    await saveAnnotations();
                }
            });
        }
        sel?.removeAllRanges();
        this._saveAnnotations(pageNum);
    }

    _styleAnnotation(mark, annotation) {
        mark.className = `annotation-mark ${annotation.mode}`;
        mark.style.left = `${annotation.x}%`;
        mark.style.top = `${annotation.y}%`;
        mark.style.width = `${annotation.width}%`;
        mark.style.height = `${annotation.height}%`;
        mark.style.backgroundColor = annotation.color;
        mark.style.color = annotation.color;
        mark.style.borderBottomWidth = `${annotation.size}px`;
    }

    async _loadAnnotations(pageNum, wrapper) {
        const session = this.state.currentSession;
        const layer = wrapper.querySelector('.annotation-layer');
        if (!session || !layer) return;

        const annotations = await session.notes.storage.loadPageItems(session.id, pageNum, 'annotations');
        this.state.annotations[pageNum] = annotations;
        layer.innerHTML = '';
        annotations.forEach(annotation => {
            const mark = document.createElement('div');
            this._styleAnnotation(mark, annotation);
            this.annotationElements.set(mark, { pageNum, annotation });
            layer.appendChild(mark);
        });
    }

    _createAnnotationEraserProvider() {
        return {
            getTargets: () => [...this.container.querySelectorAll('.annotation-layer.eraser-active .annotation-mark')]
                .map(element => {
                    const annotation = this.annotationElements.get(element);
                    return annotation ? { id: element, element, ...annotation } : null;
                })
                .filter(Boolean),
            hitTest: (target, start, end) => segmentIntersectsRect(start, end, target.element.getBoundingClientRect()),
            setPending: (target, pending) => target.element.classList.toggle('eraser-pending', pending),
            commit: async targets => {
                const session = this.state.currentSession;
                if (!session) throw new Error('Não há documento ativo para apagar marcações.');
                const removedByPage = new Map();
                targets.forEach(({ pageNum, annotation, element }) => {
                    if (!removedByPage.has(pageNum)) {
                        removedByPage.set(pageNum, {
                            before: [...(this.state.annotations[pageNum] || [])],
                            targets: []
                        });
                    }
                    removedByPage.get(pageNum).targets.push({ annotation, element });
                });

                const persist = (pageNum, annotations) =>
                    session.notes.storage.savePageItems(session.id, pageNum, 'annotations', annotations);
                const afterByPage = new Map([...removedByPage].map(([pageNum, page]) => {
                    const removed = new Set(page.targets.map(target => target.annotation));
                    return [pageNum, page.before.filter(annotation => !removed.has(annotation))];
                }));

                try {
                    await Promise.all([...afterByPage].map(([pageNum, annotations]) => persist(pageNum, annotations)));
                } catch (error) {
                    const rollback = await Promise.allSettled(
                        [...removedByPage].map(([pageNum, page]) => persist(pageNum, page.before))
                    );
                    const rollbackErrors = rollback
                        .filter(result => result.status === 'rejected')
                        .map(result => result.reason);
                    if (rollbackErrors.length) {
                        throw new AggregateError([error, ...rollbackErrors], 'Não foi possível concluir ou reverter a remoção das marcações.');
                    }
                    throw error;
                }

                afterByPage.forEach((annotations, pageNum) => {
                    this.state.annotations[pageNum] = annotations;
                    removedByPage.get(pageNum).targets.forEach(({ element }) => element.remove());
                });

                return {
                    label: 'Apagar marcações',
                    undo: async () => {
                        await Promise.all([...removedByPage].map(([pageNum, page]) => persist(pageNum, page.before)));
                        removedByPage.forEach((page, pageNum) => {
                            this.state.annotations[pageNum] = [...page.before];
                            const layer = this.container.querySelector(`#page-wrapper-${pageNum} .annotation-layer`);
                            [...page.targets]
                                .sort((a, b) => page.before.indexOf(a.annotation) - page.before.indexOf(b.annotation))
                                .forEach(({ element, annotation }) => {
                                    const index = page.before.indexOf(annotation);
                                    layer?.insertBefore(element, layer.children[index] || null);
                                    element.classList.remove('eraser-pending');
                                });
                        });
                    },
                    redo: async () => {
                        await Promise.all([...afterByPage].map(([pageNum, annotations]) => persist(pageNum, annotations)));
                        afterByPage.forEach((annotations, pageNum) => {
                            this.state.annotations[pageNum] = annotations;
                            removedByPage.get(pageNum).targets.forEach(({ element }) => element.remove());
                        });
                    }
                };
            }
        };
    }

    _createDrawingEraserProvider() {
        return {
            getTargets: () => [...this.container.querySelectorAll('.page-wrapper')].flatMap(wrapper => {
                const canvas = wrapper.querySelector('.drawing-canvas');
                const pageNum = Number(wrapper.dataset.pageNumber);
                return (canvas ? this.state.drawings[pageNum] || [] : [])
                    .map(stroke => ({ id: stroke, stroke, canvas, pageNum }));
            }),
            hitTest: (target, start, end) => {
                const rect = target.canvas.getBoundingClientRect();
                const canvasWidth = target.canvas.width || rect.width;
                const radius = 8 + (Math.abs(target.stroke.size) * rect.width / canvasWidth) / 2;

                // Converte coordenadas percentuais para pixels do ecrã
                const toScreen = point => ({
                    x: rect.left + point.x * rect.width,
                    y: rect.top + point.y * rect.height
                });

                const shape = target.stroke.type || 'freehand';
                const path = target.stroke.path;
                if (!path || path.length < 2) return false;

                // 1. RETÂNGULO: apenas o perímetro
                if (shape === 'rect') {
                    const p0 = toScreen(path[0]);
                    const p1 = toScreen(path[1]);
                    const minX = Math.min(p0.x, p1.x);
                    const maxX = Math.max(p0.x, p1.x);
                    const minY = Math.min(p0.y, p1.y);
                    const maxY = Math.max(p0.y, p1.y);

                    const edges = [
                        [{ x: minX, y: minY }, { x: maxX, y: minY }], // Borda Superior
                        [{ x: maxX, y: minY }, { x: maxX, y: maxY }], // Borda Direita
                        [{ x: maxX, y: maxY }, { x: minX, y: maxY }], // Borda Inferior
                        [{ x: minX, y: maxY }, { x: minX, y: minY }]  // Borda Esquerda
                    ];

                    return edges.some(([a, b]) => segmentDistance(start, end, a, b) <= radius);
                }

                // 2. CÍRCULO / ELIPSE: apenas o aro da circunferência
                if (shape === 'circle') {
                    const p0 = toScreen(path[0]);
                    const p1 = toScreen(path[1]);
                    const cx = (p0.x + p1.x) / 2;
                    const cy = (p0.y + p1.y) / 2;
                    const rx = Math.abs(p1.x - p0.x) / 2;
                    const ry = Math.abs(p1.y - p0.y) / 2;

                    const steps = 24;
                    let prevPoint = { x: cx + rx, y: cy };

                    for (let i = 1; i <= steps; i++) {
                        const angle = (i / steps) * Math.PI * 2;
                        const currentPoint = {
                            x: cx + rx * Math.cos(angle),
                            y: cy + ry * Math.sin(angle)
                        };
                        if (segmentDistance(start, end, prevPoint, currentPoint) <= radius) {
                            return true;
                        }
                        prevPoint = currentPoint;
                    }
                    return false;
                }

                // 3. SETA: Testa a linha principal e as duas linhas da ponta
                if (shape === 'arrow') {
                    const p0 = toScreen(path[0]);
                    const p1 = toScreen(path[1]);
                    // Linha principal
                    if (segmentDistance(start, end, p0, p1) <= radius) return true;

                    // Ponta da seta
                    const headlen = Math.max(10, (target.stroke.size || 3) * 3);
                    const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
                    const wing1 = {
                        x: p1.x - headlen * Math.cos(angle - Math.PI / 6),
                        y: p1.y - headlen * Math.sin(angle - Math.PI / 6)
                    };
                    const wing2 = {
                        x: p1.x - headlen * Math.cos(angle + Math.PI / 6),
                        y: p1.y - headlen * Math.sin(angle + Math.PI / 6)
                    };

                    return segmentDistance(start, end, p1, wing1) <= radius ||
                        segmentDistance(start, end, p1, wing2) <= radius;
                }

                // 4. LINHA RETA
                if (shape === 'line') {
                    const p0 = toScreen(path[0]);
                    const p1 = toScreen(path[1]);
                    return segmentDistance(start, end, p0, p1) <= radius;
                }

                // 5. TRAÇO LIVRE (FREEHAND): Comportamento original ponto-a-ponto
                const screenPath = path.map(toScreen);
                if (screenPath.length === 1) return pointSegmentDistance(screenPath[0], start, end) <= radius;
                return screenPath.slice(1).some((point, index) =>
                    segmentDistance(start, end, screenPath[index], point) <= radius
                );
            },
            setPending: (target, pending) => {
                let pendingStrokes = this.pendingDrawingStrokes.get(target.pageNum);
                if (!pendingStrokes) {
                    pendingStrokes = new Set();
                    this.pendingDrawingStrokes.set(target.pageNum, pendingStrokes);
                }
                if (pending) pendingStrokes.add(target.stroke);
                else pendingStrokes.delete(target.stroke);
                if (pendingStrokes.size === 0) this.pendingDrawingStrokes.delete(target.pageNum);
                this._redrawDrawingPage(target.pageNum);
            },
            commit: async targets => {
                const session = this.state.currentSession;
                if (!session) throw new Error('Não há documento ativo para apagar desenhos.');
                const removedByPage = new Map();
                targets.forEach(({ pageNum, stroke }) => {
                    if (!removedByPage.has(pageNum)) {
                        removedByPage.set(pageNum, {
                            before: [...(this.state.drawings[pageNum] || [])],
                            strokes: []
                        });
                    }
                    removedByPage.get(pageNum).strokes.push(stroke);
                });

                const persist = (pageNum, strokes) =>
                    storageService.savePageItems(session.id, pageNum, 'drawings', strokes);
                const afterByPage = new Map([...removedByPage].map(([pageNum, page]) => {
                    const removed = new Set(page.strokes);
                    return [pageNum, page.before.filter(stroke => !removed.has(stroke))];
                }));

                try {
                    await Promise.all([...afterByPage].map(([pageNum, strokes]) => persist(pageNum, strokes)));
                } catch (error) {
                    const rollback = await Promise.allSettled(
                        [...removedByPage].map(([pageNum, page]) => persist(pageNum, page.before))
                    );
                    const rollbackErrors = rollback
                        .filter(result => result.status === 'rejected')
                        .map(result => result.reason);
                    if (rollbackErrors.length) {
                        throw new AggregateError([error, ...rollbackErrors], 'Não foi possível concluir ou reverter a remoção dos desenhos.');
                    }
                    throw error;
                }

                const redraw = pageNum => {
                    this.pendingDrawingStrokes.delete(pageNum);
                    this._redrawDrawingPage(pageNum);
                };
                afterByPage.forEach((strokes, pageNum) => {
                    this.state.drawings[pageNum] = strokes;
                    redraw(pageNum);
                });

                return {
                    label: 'Apagar desenhos',
                    undo: async () => {
                        await Promise.all([...removedByPage].map(([pageNum, page]) => persist(pageNum, page.before)));
                        removedByPage.forEach((page, pageNum) => {
                            this.state.drawings[pageNum] = [...page.before];
                            redraw(pageNum);
                        });
                    },
                    redo: async () => {
                        await Promise.all([...afterByPage].map(([pageNum, strokes]) => persist(pageNum, strokes)));
                        afterByPage.forEach((strokes, pageNum) => {
                            this.state.drawings[pageNum] = strokes;
                            redraw(pageNum);
                        });
                    }
                };
            }
        };
    }

    _redrawDrawingPage(pageNum) {
        const canvas = document.querySelector(`#page-wrapper-${pageNum} .drawing-canvas`);
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        this._redrawPageStrokes(
            ctx,
            this.state.drawings[pageNum] || [],
            canvas.width,
            canvas.height,
            this.pendingDrawingStrokes.get(pageNum)
        );
    }

    _saveAnnotations(pageNum, session = this.state.currentSession) {
        if (!session) return;
        return session.notes.storage.savePageItems(
            session.id,
            pageNum,
            'annotations',
            this.state.annotations[pageNum] || []
        ).catch(error => logger.error('Não foi possível guardar as anotações.', error));
    }

    // =========================================================================
    // 6. BOOKMARKS
    // =========================================================================
    async _loadBookmarks(pageNum, wrapper) {
        const overlay = wrapper.querySelector('.bookmarks-overlay');
        if (!overlay || !this.state.currentSession?.bookmarks) return;
        if (this.selectedObject && overlay.contains(this.selectedObject)) this._clearSelection();
        overlay.innerHTML = '';

        const manager = this.state.currentSession.bookmarks;
        const bookmarks = await manager.loadPageBookmarks(pageNum);
        bookmarks.forEach(bmk => {
            const icon = document.createElement('div');
            icon.className = 'pdf-bookmark-icon';
            icon.style.top = `${bmk.y}%`;
            icon.title = bmk.title;

            icon.onclick = e => {
                e.stopPropagation();
                this._clearSelection();
                this.selectedObject = icon;
                icon.classList.add('is-selected');
                this.selectionToolbar.show(icon, [
                    {
                        label: t('selection_edit', 'Editar'),
                        icon: 'edit',
                        onClick: async () => {
                            const result = await modals.prompt(t('bookmark_rename', 'Nome do marcador:'), bmk.title);
                            if (result?.text) await manager.updateTitle(bmk.id, pageNum, result.text);
                        }
                    },
                    {
                        label: t('selection_delete', 'Apagar'),
                        icon: 'delete',
                        onClick: async () => {
                            const deleted = await manager.removeBookmark(bmk.id, pageNum);
                            if (deleted) this._clearSelection();
                        }
                    }
                ]);
                jumpTo(pageNum, { 
                    pdfX: bmk.pdfX,
                    pdfY: bmk.pdfY,
                    pdfW: bmk.pdfW,
                    htmlY: bmk.y,
                    rects: bmk.rects,
                    align: 'center',
                    origin: 'top'
                });
            };
            overlay.appendChild(icon);
        });
    }

    // =========================================================================
    // 7. BOTÕES DE AÇÃO RÁPIDA DA PÁGINA (RODAR, APAGAR, COPIAR)
    // =========================================================================
    _setupPageActionButtons(pageNum, wrapper) {
        const overlay = wrapper.querySelector('.page-actions-overlay');
        if (!overlay) return;

        overlay.innerHTML = `
            <div class="page-actions-buttons">
                <button class="btn-page-preview" title="${t('open_page_preview', 'Abrir pré-visualização')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
                <button class="btn-page-copy" title="${t('copy_page_text', 'Copiar texto desta página')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                </button>
                <button class="btn-page-rotate" title="${t('btn_rotate_page', 'Rodar Página')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.66-5.65"/></svg>
                </button>
                <button class="btn-page-delete" title="${t('btn_delete_page', 'Apagar Página')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
            </div>
        `;

        overlay.querySelector('.btn-page-preview').onclick = e => {
            e.stopPropagation();
            window.showReferencePreview?.(pageNum, `Pág. ${pageNum}`);
        };
        overlay.querySelector('.btn-page-copy').onclick = async e => {
            e.stopPropagation();
            const textLayer = wrapper.querySelector('.textLayer');
            if (textLayer) {
                const text = [...textLayer.querySelectorAll('span')].map(span => span.textContent).join(' ');
                try {
                    await navigator.clipboard.writeText(text.trim());
                    logger.success(t('page_text_copied', 'Texto da página copiado!'));
                } catch (error) {
                    logger.error(t('page_text_copy_failed', 'Não foi possível copiar o texto da página.'), error);
                }
            }
        };
        overlay.querySelector('.btn-page-rotate').onclick = e => {
            e.stopPropagation();
            window.dispatchEvent(new CustomEvent('page-edit-requested', { detail: { action: 'rotate', pageNum } }));
        };
        overlay.querySelector('.btn-page-delete').onclick = e => {
            e.stopPropagation();
            window.dispatchEvent(new CustomEvent('page-edit-requested', { detail: { action: 'delete', pageNum } }));
        };
    }

    // =========================================================================
    // 8. RÉGUA LATERAL DE NOTAS E MARCADORES (#notes-sidebar)
    // =========================================================================
    async updateRulerMarkers() {
        if (!this.notesSidebar || !this.state.currentSession?.pdfDoc) return;
        this.notesSidebar.innerHTML = '';
        const total = this.state.currentSession.pdfDoc.numPages;

        const notes = await this.state.currentSession.notes.storage.loadAllForDocument(
            this.state.currentSession.id,
            'notes'
        );
        notes.forEach(({ pageNum, data }) => data.forEach(note => {
            const pct = (((pageNum - 1) + (note.y / 100)) / total) * 100;
            const marker = document.createElement('div');
            marker.className = 'note-marker';
            marker.style.top = `${Math.max(0.5, Math.min(99.2, pct))}%`;
            marker.title = `Nota (Pág. ${pageNum})`;
            marker.onclick = () => jumpTo(pageNum, { htmlY: note.y, align: 'center' });
            this.notesSidebar.appendChild(marker);
        }));

        // 1. Marcadores de Leitura na Régua
        if (this.state.currentSession.bookmarks) {
            const bmks = await this.state.currentSession.bookmarks.getAllBookmarks();
            bmks.forEach(b => {
                const pct = (((b.pageNum - 1) + (b.y / 100)) / total) * 100;
                const marker = document.createElement('div');
                marker.className = 'bookmark-marker';
                marker.style.top = `${Math.max(0.5, Math.min(99.2, pct))}%`;
                marker.title = `Marcador (Pág. ${b.pageNum}): ${b.title}`;
                marker.onclick = () => jumpTo(b.pageNum, { 
                    pdfX: b.pdfX,
                    pdfY: b.pdfY,
                    pdfW: b.pdfW,
                    htmlY: b.y, 
                    rects: b.rects,
                    align: 'center',
                    origin: 'top'
                });
                this.notesSidebar.appendChild(marker);
            });
        }
    }

    // =========================================================================
    // 9. AUXILIARES: ARRASTO GENÉRICO E CLIQUE NA PÁGINA
    // =========================================================================
    _handlePageClick(e) {
        if (!this.state.textModeActive || e.ctrlKey || e.metaKey) return;
        const wrapper = e.target.closest('.page-wrapper');
        if (!wrapper || e.target.closest('.free-text-box')) return;

        const rect = wrapper.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        const pageNum = parseInt(wrapper.dataset.pageNumber, 10);

        this.state.currentSession?.notes.addTextBox(pageNum, {
            x, y,
            size: this.state.currentTextSize,
            color: this.state.currentTextColor,
            align: this.state.currentTextAlign,
            isWidget: this.state.currentTextIsWidget
        }).then(box => this._createTextBoxDOM(wrapper.querySelector('.textboxes-overlay'), pageNum, box, true))
            .catch(error => logger.error('Não foi possível criar a caixa de texto.', error));
    }

    async _handleModifiedPageClick(e) {
        if (!this.pointerStart) return;
        const distance = Math.hypot(e.clientX - this.pointerStart.x, e.clientY - this.pointerStart.y);
        this.pointerStart = null;
        if (distance > 5) return;

        const wrapper = e.target.closest('.page-wrapper');
        if (!wrapper || e.target.closest('.sticky-note, .free-text-box, .pdf-links-layer')) return;
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
        e.preventDefault();
        this._showCreationToolbar(e, wrapper);
    }

    _showCreationToolbar(event, wrapper) {
        const pageNum = Number(wrapper.dataset.pageNumber);
        const rect = wrapper.getBoundingClientRect();
        const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
        const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
        const anchor = {
            left: event.clientX,
            top: event.clientY,
            right: event.clientX,
            bottom: event.clientY,
            width: 0,
            height: 0
        };

        this.selectionToolbar.showAt(anchor, [
            {
                label: t('selection_note', 'Criar nota'),
                icon: 'note',
                onClick: async () => {
                    this.selectionToolbar.hide();
                    await this.createStickyNote(pageNum, x, y);
                }
            },
            {
                label: t('selection_bookmark', 'Criar marcador'),
                icon: 'bookmark',
                onClick: async () => {
                    this.selectionToolbar.hide();
                    const manager = this.state.currentSession?.bookmarks;
                    if (!manager) return;
                    await manager.addBookmark(pageNum, y);
                }
            },
            {
                label: t('selection_textbox', 'Criar caixa de texto'),
                icon: 'textbox',
                onClick: async () => {
                    this.selectionToolbar.hide();
                    const manager = this.state.currentSession?.notes;
                    if (!manager) return;
                    const box = await manager.addTextBox(pageNum, {
                        x,
                        y,
                        size: this.state.currentTextSize,
                        color: this.state.currentTextColor,
                        align: this.state.currentTextAlign,
                        isWidget: this.state.currentTextIsWidget
                    });
                    this._createTextBoxDOM(wrapper.querySelector('.textboxes-overlay'), pageNum, box, true);
                }
            }
        ]);
    }

    async createStickyNote(pageNum = null, x = 50, y = 15) {
        const session = this.state.currentSession;
        if (!session?.notes) return;
        const targetPage = pageNum || this._getVisiblePageNumber();
        const wrapper = document.getElementById(`page-wrapper-${targetPage}`);
        const overlay = wrapper?.querySelector('.notes-overlay');
        if (!overlay) return;

        try {
            const note = await session.notes.addNote(targetPage, { x, y });
            await this._loadNotes(targetPage, wrapper);
            const element = overlay.querySelector(`[data-note-id="${CSS.escape(note.id)}"]`);
            element?.classList.add('active');
            element?.querySelector('.note-editor')?.focus();
        } catch (error) {
            logger.error('Não foi possível criar a nota.', error);
        }
    }

    _getVisiblePageNumber() {
        const viewportRect = document.getElementById('viewport').getBoundingClientRect();
        const pages = [...this.container.querySelectorAll('.page-wrapper')];
        const visible = pages.find(wrapper => {
            const rect = wrapper.getBoundingClientRect();
            return rect.bottom > viewportRect.top && rect.top < viewportRect.bottom;
        });
        if (visible) return Number(visible.dataset.pageNumber);
        return Number(this.state.currentSession?.pdfDoc ? 1 : 0);
    }

    _createBookmarkDOM(overlay, pageNum, bookmark) {
        if (!overlay) return;
        const icon = document.createElement('div');
        icon.className = 'pdf-bookmark-icon';
        icon.style.top = `${bookmark.y}%`;
        icon.title = bookmark.title;
        icon.onclick = e => {
            e.stopPropagation();
            jumpTo(pageNum, { htmlY: bookmark.y, align: 'center' });
        };
        overlay.appendChild(icon);
    }

    _clearSelection() {
        this.selectedObject?.classList.remove('is-selected');
        this.selectedObject = null;
        this.selectionToolbar.hide();
    }

    _makeDraggable(el, container, onMoveEnd, onSelect = null) {
        el.onmousedown = e => {
            if (
                el.classList.contains('is-editing') ||
                e.target.closest('.note-popup, textarea, button, input')
            ) return;
            onSelect?.();
            e.preventDefault();

            const startX = e.clientX;
            const startY = e.clientY;
            const startLeft = parseFloat(el.style.left) || 0;
            const startTop = parseFloat(el.style.top) || 0;
            const rect = container.getBoundingClientRect();

            let moved = false;
            const onMouseMove = ev => {
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;
                if (!moved && Math.hypot(dx, dy) <= 4) return;
                moved = true;

                const newX = Math.max(0, Math.min(98, startLeft + (dx / rect.width) * 100));
                const newY = Math.max(0, Math.min(98, startTop + (dy / rect.height) * 100));
                el.style.left = `${newX}%`;
                el.style.top = `${newY}%`;
                this.selectionToolbar.position();
            };

            const onMouseUp = () => {
                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', onMouseUp);
                if (moved && typeof onMoveEnd === 'function') {
                    onMoveEnd(parseFloat(el.style.left), parseFloat(el.style.top));
                }
            };

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        };
    }

    // =========================================================================
    // 10. INSERÇÃO DE SÍMBOLOS LATEX E FORMATAÇÃO EM NOTAS E CAIXAS DE TEXTO
    // =========================================================================
    _handleInsertLatexSymbol(event) {
        const prefix = event.detail?.prefix ?? event.detail?.text ?? '';
        const suffix = event.detail?.suffix ?? '';
        if (!prefix && !suffix) return;

        const active = document.activeElement;

        // 1. Editor de sticky note atualmente focado
        if (active?.classList?.contains('note-editor') && active.isContentEditable) {
            this._insertIntoNoteEditor(active, prefix, suffix, true);
            event.detail.handled = true;
            return;
        }

        // 2. Caixa de texto livre atualmente focada
        if (active?.classList?.contains('free-text-input')) {
            this._insertIntoTextarea(active, prefix, suffix);
            event.detail.handled = true;
            return;
        }

        // 3. Último editor focado (ex: utilizador pesquisou no #latex-search com a nota aberta)
        const target = this.lastEditableTarget;
        if (target?.type === 'note' && target.el?.isConnected && target.el.classList.contains('active') && !target.note?.isLocked) {
            const savedStart = target.caretStart ?? target.editor.innerText.length;
            const savedEnd = target.caretEnd ?? savedStart;
            target.editor.focus();
            this._setContentEditableSelectionOffsets(target.editor, savedStart, savedEnd);
            this._insertIntoNoteEditor(target.editor, prefix, suffix, true);
            event.detail.handled = true;
            return;
        }

        if (target?.type === 'textbox' && target.el?.isConnected &&
            (target.el.classList.contains('is-selected') || target.el.classList.contains('is-editing') || target.el.classList.contains('is-widget'))) {
            target.el.classList.add('is-editing');
            target.textarea.style.display = 'block';
            target.textarea.focus();
            this._insertIntoTextarea(target.textarea, prefix, suffix, target.selectionStart, target.selectionEnd);
            event.detail.handled = true;
            return;
        }

        // 4. Fallback: se existir alguma sticky note aberta e destrancada na página
        const openNoteEl = document.querySelector('.sticky-note.active:not(.locked)');
        const openEditor = openNoteEl?.querySelector('.note-editor');
        if (openEditor && openEditor.isContentEditable) {
            openEditor.focus();
            const endPos = openEditor.innerText.length;
            this._setContentEditableSelectionOffsets(openEditor, endPos, endPos);
            this._insertIntoNoteEditor(openEditor, prefix, suffix, true);
            event.detail.handled = true;
        }
    }

    _insertIntoNoteEditor(editor, prefix, suffix = '', persist = true) {
        const sel = window.getSelection();
        const hasLiveRange = Boolean(sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode));
        const range = hasLiveRange ? sel.getRangeAt(0) : document.createRange();

        let selectedText = '';
        if (hasLiveRange) {
            selectedText = range.toString();
            range.deleteContents();
        } else {
            range.selectNodeContents(editor);
            range.collapse(false);
        }

        const frag = document.createDocumentFragment();
        const prefixNode = document.createTextNode(prefix);
        frag.appendChild(prefixNode);

        let lastNode = prefixNode;
        if (selectedText) {
            const midNode = document.createTextNode(selectedText);
            frag.appendChild(midNode);
            lastNode = midNode;
        }
        if (suffix) {
            const suffixNode = document.createTextNode(suffix);
            frag.appendChild(suffixNode);
            lastNode = suffixNode;
        }

        range.insertNode(frag);

        // Sem texto selecionado e com sufixo (ex: **|** ou _{|}): coloca o cursor no meio!
        const caretAnchor = (!selectedText && suffix) ? prefixNode : lastNode;
        const caretRange = document.createRange();
        caretRange.setStartAfter(caretAnchor);
        caretRange.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(caretRange);

        editor.dataset.raw = editor.innerText;

        const noteEl = editor.closest('.sticky-note');
        const pageWrapper = editor.closest('.page-wrapper');
        const noteId = noteEl?.dataset.noteId;
        const pageNum = Number(pageWrapper?.dataset.pageNumber);
        const manager = this.state.currentSession?.notes;

        if (this.lastEditableTarget?.editor === editor) {
            const { start, end } = this._getContentEditableSelectionOffsets(editor);
            this.lastEditableTarget.caretStart = start;
            this.lastEditableTarget.caretEnd = end;
        }

        if (persist && manager && noteId && Number.isInteger(pageNum) && pageNum > 0) {
            manager.updateNote(pageNum, noteId, n => {
                n.text = editor.dataset.raw;
                n.width = editor.style.width;
                n.height = editor.style.height;
            });
        }
    }

    _insertIntoTextarea(textarea, prefix, suffix = '', forcedStart = null, forcedEnd = null) {
        const start = forcedStart !== null ? forcedStart : (textarea.selectionStart ?? textarea.value.length);
        const end = forcedEnd !== null ? forcedEnd : (textarea.selectionEnd ?? start);
        const selectedText = textarea.value.slice(start, end);
        const combined = `${prefix}${selectedText}${suffix}`;

        textarea.setRangeText(combined, start, end, 'end');
        if (!selectedText && suffix) {
            const midPos = start + prefix.length;
            textarea.setSelectionRange(midPos, midPos);
        }
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }

    _measureRangeOffset(editor, container, containerOffset) {
        const preRange = document.createRange();
        preRange.selectNodeContents(editor);
        preRange.setEnd(container, containerOffset);

        const frag = preRange.cloneContents();
        let offset = 0;
        let seenBlock = false;
        const walk = node => {
            if (node.nodeType === Node.TEXT_NODE) {
                offset += node.nodeValue.length;
                return;
            }
            if (node.nodeType === Node.ELEMENT_NODE) {
                const tag = node.tagName;
                if (tag === 'BR') {
                    offset += 1;
                    return;
                }
                if ((tag === 'DIV' || tag === 'P') && seenBlock) {
                    offset += 1;
                }
                if (tag === 'DIV' || tag === 'P') seenBlock = true;
            }
            node.childNodes.forEach(walk);
        };
        frag.childNodes.forEach(walk);
        return offset;
    }

    _getContentEditableSelectionOffsets(editor) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !editor.contains(sel.anchorNode)) {
            const len = editor.innerText.length;
            return { start: len, end: len };
        }
        const range = sel.getRangeAt(0);
        const start = this._measureRangeOffset(editor, range.startContainer, range.startOffset);
        const end = range.collapsed
            ? start
            : this._measureRangeOffset(editor, range.endContainer, range.endOffset);
        return { start, end };
    }

    _resolveDomPointAtOffset(editor, targetOffset) {
        const maxLen = editor.innerText.length;
        let remaining = Math.max(0, Math.min(Number(targetOffset) || 0, maxLen));
        let found = null;

        const walk = node => {
            if (found) return;
            if (node.nodeType === Node.TEXT_NODE) {
                if (remaining <= node.nodeValue.length) {
                    found = { node, offset: remaining };
                    return;
                }
                remaining -= node.nodeValue.length;
                return;
            }
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
                if (remaining === 0) {
                    const idx = [...node.parentNode.childNodes].indexOf(node);
                    found = { node: node.parentNode, offset: idx };
                    return;
                }
                remaining -= 1;
                return;
            }
            for (const child of node.childNodes) {
                walk(child);
                if (found) return;
            }
        };

        walk(editor);
        return found;
    }

    _setContentEditableSelectionOffsets(editor, startOffset, endOffset = startOffset) {
        const sel = window.getSelection();
        if (!sel) return;

        const range = document.createRange();
        const startPoint = this._resolveDomPointAtOffset(editor, startOffset);
        const endPoint = endOffset === startOffset
            ? startPoint
            : this._resolveDomPointAtOffset(editor, endOffset);

        if (startPoint) {
            range.setStart(startPoint.node, startPoint.offset);
            if (endPoint) range.setEnd(endPoint.node, endPoint.offset);
            else range.collapse(true);
        } else {
            range.selectNodeContents(editor);
            range.collapse(false);
        }

        sel.removeAllRanges();
        sel.addRange(range);
    }
}

/**
 * Funde múltiplos retângulos de palavras num único retângulo perfeito por cada linha de texto,
 * eliminando costuras, riscas escuras e sobreposições.
 */
function mergeClientRects(rawRects) {
    if (!rawRects || rawRects.length === 0) return [];

    // Converte e ordena do topo para a base
    const rects = rawRects
        .filter(r => r.width > 2 && r.height > 2)
        .map(r => ({
            top: r.top,
            bottom: r.bottom,
            left: r.left,
            right: r.right,
            width: r.width,
            height: r.height
        }))
        .sort((a, b) => a.top - b.top || a.left - b.left);

    const mergedLines = [];

    // 1. Agrupa palavras que pertençam à mesma linha horizontal
    for (const rect of rects) {
        const line = mergedLines.find(l => {
            // Verifica se há sobreposição vertical significativa (pelo menos 40% da altura)
            const overlap = Math.min(l.bottom, rect.bottom) - Math.max(l.top, rect.top);
            return overlap > Math.min(l.height, rect.height) * 0.4;
        });

        if (line) {
            // Expande a linha para englobar a nova palavra
            line.left = Math.min(line.left, rect.left);
            line.right = Math.max(line.right, rect.right);
            line.top = Math.min(line.top, rect.top);
            line.bottom = Math.max(line.bottom, rect.bottom);
            line.width = line.right - line.left;
            line.height = line.bottom - line.top;
        } else {
            mergedLines.push({ ...rect });
        }
    }

    // 2. Elimina sobreposições verticais entre linhas consecutivas
    mergedLines.sort((a, b) => a.top - b.top);
    for (let i = 0; i < mergedLines.length - 1; i++) {
        if (mergedLines[i].bottom > mergedLines[i + 1].top) {
            const mid = (mergedLines[i].bottom + mergedLines[i + 1].top) / 2;
            mergedLines[i].bottom = mid;
            mergedLines[i].height = mergedLines[i].bottom - mergedLines[i].top;
            mergedLines[i + 1].top = mid;
            mergedLines[i + 1].height = mergedLines[i + 1].bottom - mergedLines[i + 1].top;
        }
    }

    return mergedLines;
}