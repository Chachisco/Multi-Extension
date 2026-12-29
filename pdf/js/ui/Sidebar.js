import { appState } from '../core/AppState.js';
import { pdfEngine } from '../core/PdfEngine.js';
import { pdfParser } from '../services/PdfParser.js';
import {
    parserSettingsService,
    compileUserPattern
} from '../services/ParserSettingsService.js';
import { settingsService } from '../services/SettingsService.js';
import { SYMBOL_CATEGORIES, LATEX_SYMBOLS, TEXT_FORMATS } from '../utils/symbols.js';
import { jumpTo } from '../utils/navigation.js';
import { logger } from '../services/LoggerService.js';
import { t } from '../services/I18nService.js';

const normalizeSearchText = str => String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const FIGURE_SETTINGS_FIELDS = [
    { key: 'figure',   i18nKey: 'settings_pattern_figure',   fallback: 'Figuras',  color: '#0376db', placeholder: 'Ex: Figs.%n -' },
    { key: 'table',    i18nKey: 'settings_pattern_table',    fallback: 'Tabelas',  color: '#8be28b', placeholder: 'Ex: Tabela %n:' },
    { key: 'equation', i18nKey: 'settings_pattern_equation', fallback: 'Equações', color: '#c678dd', placeholder: 'Ex: Eq. (%n)' },
    { key: 'other',    i18nKey: 'settings_pattern_other',    fallback: 'Outros',   color: '#d68910', placeholder: 'Ex: Anexo %n -' }
];

export class Sidebar {
    constructor(state = appState, engine = pdfEngine) {
        this.state = state;
        this.engine = engine;

        // Elementos DOM principais
        this.sidebarEl = document.getElementById('pdf-sidebar');
        this.btnToggle = document.getElementById('btn-toggle-sidebar');
        this.btnClose = document.getElementById('btn-close-sidebar');
        this.btnSide = document.getElementById('btn-sidebar-side');
        this.btnHome = document.getElementById('btn-sidebar-home');
        this.btnDropdown = document.getElementById('btn-sidebar-dropdown');
        this.dropdownMenu = document.getElementById('sidebar-dropdown-menu');
        this.activeTitle = document.getElementById('sidebar-active-title');

        this._setupSidebarResizer();

        this.viewHome = document.getElementById('home-view');
        this.viewOutline = document.getElementById('outline-view');
        this.viewThumbnails = document.getElementById('thumbnails-view');
        this.viewFigures = document.getElementById('figures-view');
        this.viewRefs = document.getElementById('refs-view');
        this.viewBookmarks = document.getElementById('bookmarks-view');
        this.viewLatex = document.getElementById('latex-view');
        this.viewSettings = document.getElementById('settings-view');

        // Elementos internos das Definições
        this.btnSettingsBack = document.getElementById('btn-settings-back');
        this.settingsContextTitle = document.getElementById('settings-context-title');
        this.settingsBody = document.getElementById('settings-view-body');

        // Elementos internos de Símbolos LaTeX
        this.latexSearchInput = document.getElementById('latex-search');
        this.latexCategorySelect = document.getElementById('latex-category');
        this.latexContainer = document.getElementById('latex-symbols-container');

        this.views = {
            home: {
                el: this.viewHome,
                title: () => t('sidebar_home', 'Menu Principal'),
                load: () => this.renderHomeView()
            },
            outline: {
                el: this.viewOutline,
                title: () => t('tab_outline', 'Índice'),
                load: () => !this.outlineLoaded && this.loadOutline()
            },
            thumbnails: {
                el: this.viewThumbnails,
                title: () => t('tab_thumbnails', 'Miniaturas'),
                load: () => !this.thumbnailsRendered && this.renderThumbnails()
            },
            figures: {
                el: this.viewFigures,
                title: () => t('tab_figures', 'Figuras & Tabelas'),
                load: () => this.renderFiguresList()
            },
            refs: {
                el: this.viewRefs,
                title: () => t('tab_refs', 'Bibliografia'),
                load: () => !this.biblioLoaded && this.loadBibliography()
            },
            bookmarks: {
                el: this.viewBookmarks,
                title: () => t('tab_bookmarks', 'Marcadores'),
                load: () => this.renderBookmarksList()
            },
            latex: {
                el: this.viewLatex,
                title: () => t('tab_latex', 'Símbolos LaTeX'),
                load: () => this.renderLatexSymbols()
            },
            settings: {
                el: this.viewSettings,
                title: () => t('tab_settings', 'Definições'),
                load: () => this.renderSettingsView(this.settingsContext)
            }
        };

        // Estados de Cache e Navegação
        this.thumbnailsRendered = false;
        this.thumbnailObserver = null;
        this.biblioLoaded = false;
        this.outlineLoaded = false;
        this.bookmarksRenderId = 0;
        this.currentTab = 'home';

        // Estado das Definições
        this.settingsContext = 'general'; // 'general' | 'figures' | 'refs'
        this.settingsScope = 'document';  // 'document' | 'global'
        this.settingsReturnStack = [];
        this.settingsRenderId = 0;

        // Estado dos Símbolos LaTeX (sincronizado com SettingsService -> namespace 'latex')
        this.latexDensity = 'spacious'; // 'spacious' | 'compact'
        this.latexInsertMode = 'char';  // 'char' (α) | 'cmd' (\alpha)

        this._initEvents();
        this._loadPreferences();
    }

    async _loadPreferences() {
        try {
            const latexPrefs = await settingsService.getGlobal('latex');
            this._applyLatexPreferences(latexPrefs);
        } catch (error) {
            logger.warn('Não foi possível carregar as preferências guardadas.', error);
        }
    }

    _applyLatexPreferences(latexPrefs = {}) {
        this.latexDensity = latexPrefs.density === 'compact' ? 'compact' : 'spacious';
        this.latexInsertMode = latexPrefs.insertMode === 'cmd' ? 'cmd' : 'char';
        this.viewLatex?.classList.toggle('latex-compact', this.latexDensity === 'compact');
    }

    _initEvents() {
        // 1. Botões de Abrir / Fechar / Trocar de Lado / Home
        if (this.btnToggle) this.btnToggle.onclick = () => this.toggle();
        if (this.btnClose) this.btnClose.onclick = () => this.toggle();
        if (this.btnSide) this.btnSide.onclick = () => this.toggleSide();

        this.btnHome?.addEventListener('click', () => {
            this.settingsReturnStack = [];
            this.openTab('home');
        });

        // 2. Dropdown de Navegação no Cabeçalho
        this._setupHeaderDropdown();

        // 3. Delegação de cliques na Sidebar (engrenagens de definições + cartões/dropdown)
        this.sidebarEl?.addEventListener('click', e => {
            const settingsBtn = e.target.closest('[data-settings-target]');
            if (settingsBtn) {
                e.stopPropagation();
                this.openSettings(settingsBtn.dataset.settingsTarget);
                return;
            }

            const targetEl = e.target.closest('[data-target]');
            if (targetEl) {
                const target = targetEl.dataset.target;
                if (target === 'settings') {
                    this.openSettings('general');
                } else {
                    this.settingsReturnStack = [];
                    this.openTab(target);
                }
            }
        });

        // Acessibilidade por teclado nos cartões do Menu Principal
        this.sidebarEl?.addEventListener('keydown', e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const card = e.target.closest('.home-card[data-target]');
            if (card && e.target === card) {
                e.preventDefault();
                const target = card.dataset.target;
                if (target === 'settings') this.openSettings('general');
                else this.openTab(target);
            }
        });

        // Botão "Voltar" dentro da aba de Definições
        this.btnSettingsBack?.addEventListener('click', () => this._navigateBackFromSettings());

        // 4. Eventos globais da aplicação
        window.addEventListener('pdf-document-loaded', () => this._onNewDocumentLoaded());
        window.addEventListener('page-in-view', e => this._updateActiveThumbnail(e.detail.pageNum));
        window.addEventListener('bookmarks-updated', () => {
            if (this.currentTab === 'bookmarks') this.renderBookmarksList();
        });
        window.addEventListener('elements-updated', () => {
            if (this.currentTab === 'figures') this.renderFiguresList();
        });

        // 5. Sincronização de definições (incluindo alterações feitas noutra aba / futura options.html)
        settingsService.addEventListener('settings-changed', e => {
            if (e.detail?.scope === 'global' && (e.detail.namespace === 'latex' || e.detail.namespace === null)) {
                this._loadPreferences();
            }
        });

        // 6. Recebe o atalho de teclado Alt+Seta vindo do ShortcutManager
        window.addEventListener('sidebar-set-side', e => this.setSide(e.detail));

        this._setupFiguresToolbar();
        this._setupLatexView();
    }

    // =========================================================================
    // NAVEGAÇÃO, DROPDOWN E POSICIONAMENTO DA SIDEBAR
    // =========================================================================
    _setupHeaderDropdown() {
        if (!this.btnDropdown || !this.dropdownMenu) return;

        this.btnDropdown.addEventListener('click', e => {
            e.stopPropagation();
            this._toggleDropdown();
        });

        document.addEventListener('click', e => {
            if (!e.target.closest('.sidebar-dropdown-wrapper')) {
                this._toggleDropdown(false);
            }
        });

        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && !this.dropdownMenu.classList.contains('hidden')) {
                this._toggleDropdown(false);
                this.btnDropdown.focus();
            }
        });
    }

    _toggleDropdown(forceOpen = null) {
        if (!this.btnDropdown || !this.dropdownMenu) return;
        const currentlyOpen = !this.dropdownMenu.classList.contains('hidden');
        const nextOpen = forceOpen === null ? !currentlyOpen : Boolean(forceOpen);

        this.dropdownMenu.classList.toggle('hidden', !nextOpen);
        this.btnDropdown.classList.toggle('is-open', nextOpen);
        this.btnDropdown.setAttribute('aria-expanded', String(nextOpen));
    }

    _syncDropdownActive(targetName) {
        if (!this.dropdownMenu) return;
        this.dropdownMenu.querySelectorAll('.sidebar-dropdown-item').forEach(item => {
            item.classList.toggle('active', item.dataset.target === targetName);
        });
    }

    openTab(targetName) {
        const target = this.views[targetName];
        if (!target) return;

        // 1. Fecha o dropdown caso estivesse aberto
        this._toggleDropdown(false);

        // 2. Esconde todas as vistas e mostra a selecionada
        Object.values(this.views).forEach(v => v.el?.classList.add('hidden'));
        target.el?.classList.remove('hidden');

        // 3. Atualiza título no cabeçalho e item ativo no dropdown
        if (this.activeTitle) {
            this.activeTitle.textContent = typeof target.title === 'function' ? target.title() : target.title;
        }
        this._syncDropdownActive(targetName);

        // 4. Carrega os dados da vista
        this.currentTab = targetName;
        target.load();
    }

    openSettings(context = 'general') {
        const validContext = ['general', 'figures', 'refs'].includes(context) ? context : 'general';

        // Regista de onde o utilizador veio para o botão "Voltar"
        if (this.currentTab === 'settings') {
            if (this.settingsContext !== validContext) {
                this.settingsReturnStack.push({ tab: 'settings', context: this.settingsContext });
            }
        } else {
            this.settingsReturnStack = [{ tab: this.currentTab, context: null }];
        }

        this.settingsContext = validContext;
        if (!this.state.currentSession) {
            this.settingsScope = 'global';
        }

        this.openTab('settings');
    }

    _navigateBackFromSettings() {
        const previous = this.settingsReturnStack.pop();
        if (!previous) {
            this.openTab('home');
            return;
        }
        if (previous.tab === 'settings') {
            this.settingsContext = previous.context || 'general';
            this.openTab('settings');
        } else {
            this.openTab(previous.tab);
        }
    }

    toggle() {
        this.sidebarEl.classList.toggle('closed');
        this._updateViewerLayout();

        if (!this.sidebarEl.classList.contains('closed')) {
            this.views[this.currentTab]?.load();
        } else {
            this._toggleDropdown(false);
        }
    }

    toggleSide() {
        const isLeft = this.sidebarEl.classList.contains('pos-left');
        this.setSide(isLeft ? 'right' : 'left');
    }

    setSide(side) {
        this.sidebarEl.classList.toggle('pos-left', side === 'left');
        this.sidebarEl.classList.toggle('pos-right', side === 'right');
        this._updateViewerLayout();
    }

    _updateViewerLayout() {
        const isOpen = !this.sidebarEl.classList.contains('closed');
        document.body.classList.toggle('sidebar-open-left', isOpen && this.sidebarEl.classList.contains('pos-left'));
        document.body.classList.toggle('sidebar-open-right', isOpen && this.sidebarEl.classList.contains('pos-right'));
    }

    _onNewDocumentLoaded() {
        this.thumbnailsRendered = false;
        this.outlineLoaded = false;
        this.biblioLoaded = false;
        this.thumbnailObserver?.disconnect();

        if (this.viewOutline) this.viewOutline.innerHTML = '';
        if (this.viewThumbnails) this.viewThumbnails.innerHTML = '';
        const refsList = document.getElementById('refs-list');
        const bookmarksList = document.getElementById('bookmarks-list');
        if (refsList) refsList.innerHTML = '';
        if (bookmarksList) bookmarksList.innerHTML = '';

        this.renderHomeView();

        if (this.sidebarEl.classList.contains('closed')) return;
        this.views[this.currentTab]?.load();
    }

    _setupSidebarResizer() {
        const resizer = this.sidebarEl.querySelector('.sidebar-resizer');
        if (!resizer) return;

        let isResizing = false;
        let startX = 0;
        let startWidth = 260;

        resizer.addEventListener('mousedown', e => {
            e.preventDefault();
            isResizing = true;
            startX = e.clientX;
            startWidth = this.sidebarEl.getBoundingClientRect().width;

            resizer.classList.add('is-resizing');
            document.body.style.cursor = 'ew-resize';
            document.body.style.userSelect = 'none';
            this.sidebarEl.style.transition = 'none';
        });

        window.addEventListener('mousemove', e => {
            if (!isResizing) return;

            const isLeft = this.sidebarEl.classList.contains('pos-left');
            const deltaX = isLeft ? (e.clientX - startX) : (startX - e.clientX);

            const newWidth = Math.max(200, Math.min(650, startWidth + deltaX));

            document.documentElement.style.setProperty('--sidebar-width', `${newWidth}px`);
        });

        window.addEventListener('mouseup', () => {
            if (!isResizing) return;
            isResizing = false;

            resizer.classList.remove('is-resizing');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';

            this.sidebarEl.style.transition = 'transform 0.3s ease';
        });
    }

    renderHomeView() {
        const session = this.state.currentSession;
        const titleEl = document.getElementById('home-doc-title');
        const detailsEl = document.getElementById('home-doc-details');

        if (session && titleEl && detailsEl) {
            titleEl.textContent = session.filename || 'Documento';
            const numPages = session.pdfDoc?.numPages || 0;
            detailsEl.textContent = `${numPages} ${t('pages', 'Páginas')}`;
        }
    }

    // =========================================================================
    // 1. SEPARADOR: ÍNDICE NATIVO (OUTLINE)
    // =========================================================================
    async loadOutline() {
        const pdfDoc = this.state.currentSession?.pdfDoc;
        if (!pdfDoc || !this.viewOutline) return;

        try {
            const outline = await pdfDoc.getOutline();
            this.viewOutline.innerHTML = '';

            if (!outline || outline.length === 0) {
                this.viewOutline.innerHTML = `<div class="outline-item italic">${t('no_outline_available', 'Nenhum índice disponível neste PDF.')}</div>`;
                this.outlineLoaded = true;
                return;
            }

            const renderItems = (items, depth = 0, target = this.viewOutline) => {
                items.forEach(item => {
                    const hasChildren = item.items && item.items.length > 0;
                    const group = document.createElement('div');
                    group.className = 'outline-group';

                    const row = document.createElement('div');
                    row.className = 'outline-item';
                    row.style.paddingLeft = `${depth * 14 + 8}px`;

                    const toggleWrapper = document.createElement('div');
                    toggleWrapper.className = 'outline-toggle-wrapper';

                    if (hasChildren) {
                        const toggleBtn = document.createElement('button');
                        toggleBtn.className = 'outline-toggle';
                        toggleBtn.textContent = '-';

                        const children = document.createElement('div');
                        children.className = 'outline-children';

                        toggleBtn.onclick = e => {
                            e.stopPropagation();
                            const collapsed = children.classList.toggle('collapsed');
                            toggleBtn.textContent = collapsed ? '+' : '-';
                        };

                        toggleWrapper.appendChild(toggleBtn);
                        row.appendChild(toggleWrapper);
                        row.insertAdjacentText('beforeend', item.title);
                        group.appendChild(row);

                        renderItems(item.items, depth + 1, children);
                        group.appendChild(children);
                    } else {
                        row.appendChild(toggleWrapper);
                        row.insertAdjacentText('beforeend', item.title);
                        group.appendChild(row);
                    }

                    row.title = item.title;
                    row.onclick = async () => {
                        let dest = item.dest;
                        if (typeof dest === 'string') dest = await pdfDoc.getDestination(dest);
                        if (Array.isArray(dest) && dest[0]) {
                            const pageIndex = await pdfDoc.getPageIndex(dest[0]);
                            jumpTo(pageIndex + 1, { align: 'top' });
                        }
                    };

                    target.appendChild(group);
                });
            };

            renderItems(outline, 0, this.viewOutline);
            this.outlineLoaded = true;

        } catch (e) {
            this.viewOutline.innerHTML = `<div class="outline-item italic">${t('outline_load_failed', 'Não foi possível carregar o índice deste PDF.')}</div>`;
            logger.error('Erro ao carregar índice do PDF', e);
        }
    }

    // =========================================================================
    // 2. SEPARADOR: MINIATURAS (LAZY LOADING + DRAG & DROP)
    // =========================================================================
    async renderThumbnails() {
        const pdfDoc = this.state.currentSession?.pdfDoc;
        if (!pdfDoc || !this.viewThumbnails) return;

        this.thumbnailsRendered = true;
        this.thumbnailObserver?.disconnect();
        this.viewThumbnails.innerHTML = '';

        for (let i = 1; i <= pdfDoc.numPages; i++) {
            const wrapper = document.createElement('div');
            wrapper.className = 'thumbnail-wrapper';
            wrapper.dataset.pageNumber = i;

            const canvas = document.createElement('canvas');
            const label = document.createElement('div');
            label.className = 'thumbnail-label';
            label.textContent = i;

            const actions = document.createElement('div');
            actions.className = 'thumbnail-actions show-right';
            actions.innerHTML = `
                <button class="btn-thumb-preview" title="${t('open_page_preview', 'Abrir pré-visualização')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
                <button class="btn-thumb-rotate" title="${t('btn_rotate_page', 'Rodar Página')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.66-5.65"/></svg>
                </button>
                <button class="btn-thumb-delete" title="${t('btn_delete_page', 'Apagar Página')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
            `;

            this._setupThumbnailDragDrop(wrapper, i);

            wrapper.appendChild(canvas);
            wrapper.appendChild(actions);
            wrapper.appendChild(label);

            wrapper.onclick = () => jumpTo(i, { align: 'top' });
            actions.querySelector('.btn-thumb-preview').onclick = e => {
                e.stopPropagation();
                window.showReferencePreview?.(i, `Pág. ${i}`);
            };
            actions.querySelector('.btn-thumb-rotate').onclick = e => {
                e.stopPropagation();
                window.dispatchEvent(new CustomEvent('page-edit-requested', { detail: { action: 'rotate', pageNum: i } }));
            };
            actions.querySelector('.btn-thumb-delete').onclick = e => {
                e.stopPropagation();
                window.dispatchEvent(new CustomEvent('page-edit-requested', { detail: { action: 'delete', pageNum: i } }));
            };
            this.viewThumbnails.appendChild(wrapper);
        }

        // Observador que só desenha miniaturas visíveis no scroll
        this.thumbnailObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting || entry.target.dataset.rendered === 'true') return;
                this._renderSingleThumbnail(entry.target);
            });
        }, { root: this.viewThumbnails.parentElement, rootMargin: '120px' });

        document.querySelectorAll('.thumbnail-wrapper').forEach(w => this.thumbnailObserver.observe(w));
    }

    async _renderSingleThumbnail(wrapper) {
        const pageNum = Number(wrapper.dataset.pageNumber);
        const page = await this.engine.getPage(pageNum);
        const canvas = wrapper.querySelector('canvas');
        const vp = page.getViewport({ scale: 0.25, rotation: (page.rotate || 0) + this.state.pageRotation });

        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);

        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        wrapper.dataset.rendered = 'true';
    }

    _setupThumbnailDragDrop(wrapper, pageNum) {
        wrapper.draggable = true;
        wrapper.ondragstart = e => {
            e.dataTransfer.setData('text/plain', String(pageNum));
            wrapper.style.opacity = '0.5';
        };
        wrapper.ondragend = () => {
            wrapper.style.opacity = '1';
            document.querySelectorAll('.thumbnail-wrapper').forEach(w => w.classList.remove('drag-over'));
        };
        wrapper.ondragover = e => e.preventDefault();
        wrapper.ondragenter = () => wrapper.classList.add('drag-over');
        wrapper.ondragleave = () => wrapper.classList.remove('drag-over');
        wrapper.ondrop = e => {
            e.preventDefault();
            wrapper.classList.remove('drag-over');
            const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
            if (from && from !== pageNum) {
                logger.info(`Reordenar página de ${from} para ${pageNum}`);
                window.dispatchEvent(new CustomEvent('reorder-page', { detail: { from, to: pageNum } }));
            }
        };
    }

    _updateActiveThumbnail(pageNum) {
        document.querySelectorAll('.thumbnail-wrapper').forEach(w => {
            w.classList.toggle('active', Number(w.dataset.pageNumber) === pageNum);
        });
    }

    // =========================================================================
    // 3. SEPARADOR: FIGURAS, TABELAS E EQUAÇÕES
    // =========================================================================
    _setupFiguresToolbar() {
        const btnFilter = document.getElementById('btn-figures-filter');
        const btnSort = document.getElementById('btn-figures-sort');
        const btnSearchToggle = document.getElementById('btn-figures-search-toggle');
        const searchContainer = document.getElementById('figures-search-container');
        const searchInput = document.getElementById('figures-search');

        if (btnFilter) {
            btnFilter.onclick = () => {
                const filters = ['Tudo', 'Figura', 'Tabela', 'Equação', 'Outros'];
                const manager = this.state.currentSession?.elements;
                if (!manager) return;
                const next = filters[(filters.indexOf(manager.activeFilter) + 1) % filters.length];
                manager.setFilter(next);
                btnFilter.textContent = next;
                this.renderFiguresList();
            };
        }

        if (btnSort) {
            btnSort.onclick = () => {
                const manager = this.state.currentSession?.elements;
                if (!manager) return;
                const next = manager.activeSort === 'Agrupado' ? 'Texto' : 'Agrupado';
                manager.setSort(next);
                btnSort.textContent = next;
                this.renderFiguresList();
            };
        }

        if (btnSearchToggle && searchContainer) {
            btnSearchToggle.onclick = () => {
                const isHidden = searchContainer.classList.toggle('hidden');
                if (!isHidden && searchInput) searchInput.focus();
                else if (searchInput) {
                    searchInput.value = '';
                    this.state.currentSession?.elements?.setSearch('');
                    this.renderFiguresList();
                }
            };
        }

        if (searchInput) {
            searchInput.oninput = e => {
                this.state.currentSession?.elements?.setSearch(e.target.value);
                this.renderFiguresList();
            };
        }
    }

    renderFiguresList() {
        const listContainer = document.getElementById('figures-list');
        const manager = this.state.currentSession?.elements;
        if (!listContainer || !manager) return;

        listContainer.innerHTML = '';
        const visible = manager.getVisibleElements();

        const createRow = fig => {
            const row = document.createElement('div');
            row.className = 'outline-item';
            row.style.cssText = 'display:flex; gap:8px; align-items:flex-start; margin-bottom:6px; border-bottom:1px solid #333; padding-bottom:6px; position:relative;';

            const leftCol = document.createElement('div');
            leftCol.style.cssText = 'flex: 0 0 60px; display:flex; flex-direction:column; gap:2px;';
            const typeStrong = document.createElement('strong');
            typeStrong.style.cssText = `color:${fig.getColor()}; font-size:11px;`;
            typeStrong.textContent = `[${fig.type}]`;
            const pageSpan = document.createElement('span');
            pageSpan.style.cssText = 'color:#888; font-size:10px;';
            pageSpan.textContent = `Pág. ${fig.pageNum}`;
            leftCol.append(typeStrong, pageSpan);

            const textCol = document.createElement('div');
            textCol.style.cssText = `flex:1; color:${fig.isMention ? '#999' : '#ddd'}; font-size:12px; line-height:1.3; overflow-wrap:anywhere;`;
            if (fig.isMention) {
                const em = document.createElement('em');
                em.textContent = `${t('citation_prefix', 'Citação:')} `;
                textCol.appendChild(em);
            }
            textCol.appendChild(document.createTextNode(fig.fullText));

            row.append(leftCol, textCol);

            if (fig.isManual) {
                const delBtn = document.createElement('button');
                delBtn.textContent = '×';
                delBtn.style.cssText = 'position:absolute; top:2px; right:2px; background:transparent; border:none; color:#e51400; cursor:pointer; font-size:16px; font-weight:bold;';
                delBtn.onclick = async e => {
                    e.stopPropagation();
                    if (confirm(t('confirm_delete_element', 'Apagar este elemento?'))) {
                        await manager.removeManualElement(fig.id, fig.pageNum);
                        this.renderFiguresList();
                    }
                };
                row.appendChild(delBtn);
            }

            row.onclick = () => {
                jumpTo(fig.pageNum, {
                    pdfY: fig.destY,
                    htmlY: fig.htmlY,
                    align: 'center',
                    flashX: fig.destX,
                    flashW: fig.destW,
                    flashH: fig.destH
                });
            };

            return row;
        };

        if (manager.activeSort === 'Agrupado') {
            const { captions, mentions } = visible;
            if (captions.length > 0) {
                const title = document.createElement('strong');
                title.style.cssText = 'color:#fff; font-size:13px; display:block; padding:5px 0;';
                title.textContent = t('captions_detected', 'Legendas Detetadas');
                listContainer.appendChild(title);
                captions.forEach(f => listContainer.appendChild(createRow(f)));
            }
            if (mentions.length > 0) {
                const title = document.createElement('strong');
                title.style.cssText = 'color:#888; font-size:12px; display:block; padding:12px 0 5px 0;';
                title.textContent = t('mentions_detected', 'Menções no Texto');
                listContainer.appendChild(title);
                mentions.forEach(f => listContainer.appendChild(createRow(f)));
            }
        } else {
            visible.forEach(f => listContainer.appendChild(createRow(f)));
        }

        if (listContainer.innerHTML === '') {
            listContainer.innerHTML = `<div class="outline-item italic">${t('no_elements_found', 'Nenhum elemento encontrado.')}</div>`;
        }
    }

    // =========================================================================
    // 4. SEPARADOR: BIBLIOGRAFIA / REFERÊNCIAS
    // =========================================================================
    async loadBibliography() {
        const listContainer = document.getElementById('refs-list');
        const session = this.state.currentSession;
        const pdfDoc = session?.pdfDoc;
        if (!listContainer || !pdfDoc) return [];

        listContainer.innerHTML = `<div class="outline-item italic">${t('parsing_bibliography', 'A processar referências...')}</div>`;

        try {
            const effectiveSettings = await parserSettingsService.getEffectiveSettings(session.id);
            const refs = await pdfParser.extractBibliography(pdfDoc, effectiveSettings.bibliography);
            listContainer.innerHTML = '';

            if (refs.length === 0) {
                listContainer.innerHTML = `<div class="outline-item italic">${t('no_biblio_found', 'Nenhuma bibliografia reconhecida.')}</div>`;
                this.biblioLoaded = true;
                return [];
            }

            refs.forEach(ref => {
                const row = document.createElement('div');
                row.className = 'outline-item';
                row.style.cssText = 'white-space:normal; line-height:1.4; margin-bottom:8px; border-bottom:1px solid #333; padding-bottom:8px;';

                const labelEl = document.createElement('strong');
                labelEl.style.color = '#0376db';
                labelEl.textContent = `${ref.getFormattedLabel()} `;

                const textEl = document.createElement('span');
                textEl.style.cssText = 'color:#ddd; font-size:12px;';
                textEl.textContent = ref.text;

                row.append(labelEl, textEl);
                row.onclick = () => {
                    jumpTo(ref.pageNum, { pdfY: ref.pdfY, align: 'center', flashX: ref.pdfX, flashW: ref.pdfW * 3 });
                };
                listContainer.appendChild(row);
            });

            this.biblioLoaded = true;
            return refs;
        } catch (e) {
            listContainer.innerHTML = `<div class="outline-item italic">${t('bibliography_load_failed', 'Não foi possível carregar as referências.')}</div>`;
            logger.error('Erro na extração de bibliografia', e);
            return [];
        }
    }

    // =========================================================================
    // 5. SEPARADOR: MARCADORES (BOOKMARKS COM HISTÓRICO E EDIÇÃO)
    // =========================================================================
    async renderBookmarksList() {
        const listContainer = document.getElementById('bookmarks-list');
        const bmkManager = this.state.currentSession?.bookmarks;
        if (!listContainer || !bmkManager) return;

        const renderId = ++this.bookmarksRenderId;
        let all;
        try {
            all = await bmkManager.getAllBookmarks();
        } catch (error) {
            if (renderId !== this.bookmarksRenderId) return;
            listContainer.innerHTML = '';
            listContainer.textContent = t('bookmarks_load_failed', 'Não foi possível carregar os marcadores.');
            logger.error('Não foi possível carregar os marcadores guardados.', error);
            return;
        }
        if (renderId !== this.bookmarksRenderId) return;
        listContainer.innerHTML = '';

        if (all.length === 0) {
            listContainer.innerHTML = `<div class="outline-item italic">${t('no_bookmarks_created', 'Nenhum marcador criado.<br><br><b>Alt+Click</b> no PDF para criar um na margem.')}</div>`;
            return;
        }

        all.forEach(bmk => {
            const row = document.createElement('div');
            row.className = 'outline-item';
            row.style.cssText = 'display:flex; align-items:center; justify-content:space-between; padding:6px; border-bottom:1px solid #333;';

            const info = document.createElement('div');
            info.style.cssText = 'flex:1; cursor:pointer; overflow:hidden; text-overflow:ellipsis;';
            info.innerHTML = `<strong style="color:#aaa;">Pág ${bmk.pageNum}</strong> - <span style="color:#ddd; font-size:12px;">${bmk.title}</span>`;
            info.onclick = () => jumpTo(bmk.pageNum, {
                pdfX: bmk.pdfX,
                pdfY: bmk.pdfY,
                pdfW: bmk.pdfW,
                htmlY: bmk.y,
                rects: bmk.rects,
                align: 'center',
                origin: 'top'
            });

            const actions = document.createElement('div');
            actions.style.cssText = 'display:flex; gap:4px;';

            // Editar Título
            const btnEdit = document.createElement('button');
            btnEdit.className = 'list-action-btn';
            btnEdit.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
            btnEdit.onclick = async () => {
                const newTitle = prompt(t('rename_bookmark', 'Novo nome do marcador:'), bmk.title);
                if (newTitle && newTitle.trim()) {
                    await bmkManager.updateTitle(bmk.id, bmk.pageNum, newTitle.trim());
                }
            };

            // Apagar Marcador
            const btnDel = document.createElement('button');
            btnDel.className = 'list-action-btn delete-btn';
            btnDel.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
            btnDel.onclick = async () => {
                await bmkManager.removeBookmark(bmk.id, bmk.pageNum);
            };

            actions.appendChild(btnEdit);
            actions.appendChild(btnDel);
            row.appendChild(info);
            row.appendChild(actions);
            listContainer.appendChild(row);
        });
    }

    // =========================================================================
    // 6. SEPARADOR: SÍMBOLOS LATEX (PESQUISA + INSERÇÃO NAS NOTAS)
    // =========================================================================
    _setupLatexView() {
        if (!this.viewLatex) return;

        this.latexSearchInput?.addEventListener('input', () => this.renderLatexSymbols());
        this.latexCategorySelect?.addEventListener('change', () => this.renderLatexSymbols());

        // Evita perder o foco da nota ativa quando o utilizador clica num símbolo
        this.latexContainer?.addEventListener('mousedown', e => {
            if (e.target.closest('.latex-symbol-btn')) {
                e.preventDefault();
            }
        });
    }

    renderLatexSymbols() {
        if (!this.latexContainer) return;

        const rawQuery = (this.latexSearchInput?.value || '').trim();
        const query = normalizeSearchText(rawQuery);
        const queryNoSlash = query.replace(/^[\\/]+/, '');
        const selectedCategory = this.latexCategorySelect?.value || 'all';

        const categoryMap = new Map(SYMBOL_CATEGORIES.map(c => [c.id, c]));
        const allItems = [
            ...TEXT_FORMATS.map(item => ({ ...item, isFormat: true })),
            ...LATEX_SYMBOLS
        ];

        const matchesItem = item => {
            if (selectedCategory !== 'all' && item.cat !== selectedCategory) return false;
            if (!query) return true;

            const catInfo = categoryMap.get(item.cat);
            const haystack = [
                item.name,
                item.cmd,
                ...(item.cmd_alt || []),
                item.char || '',
                item.prefix || '',
                item.suffix || '',
                ...(item.tags || []),
                catInfo ? t(catInfo.i18nKey, catInfo.label) : ''
            ].map(normalizeSearchText);

            return haystack.some(field =>
                field.includes(query) || (queryNoSlash && field.includes(queryNoSlash))
            );
        };

        const filtered = allItems.filter(matchesItem);
        this.latexContainer.innerHTML = '';

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'outline-item italic';
            empty.textContent = t('latex_no_results', 'Nenhum símbolo encontrado.');
            this.latexContainer.appendChild(empty);
            return;
        }

        const categoriesToRender = selectedCategory === 'all'
            ? SYMBOL_CATEGORIES
            : SYMBOL_CATEGORIES.filter(c => c.id === selectedCategory);

        categoriesToRender.forEach(cat => {
            const groupItems = filtered.filter(s => s.cat === cat.id);
            if (groupItems.length === 0) return;

            const title = document.createElement('div');
            title.className = 'latex-group-title';
            title.textContent = t(cat.i18nKey, cat.label);

            const grid = document.createElement('div');
            grid.className = 'latex-grid';

            groupItems.forEach(item => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'latex-symbol-btn';
                btn.dataset.itemId = item.id;

                const charSpan = document.createElement('span');
                charSpan.className = 'latex-symbol-char';

                const cmdSpan = document.createElement('span');
                cmdSpan.className = 'latex-symbol-cmd';
                cmdSpan.textContent = item.cmd;

                if (item.isFormat) {
                    const syntaxExample = item.suffix ? `${item.prefix}texto${item.suffix}` : item.prefix.trim();
                    btn.title = `${item.name} — ${syntaxExample}\n${t('latex_format_hint', 'Clique: aplicar na nota ativa (envolve texto selecionado)')}`;
                    charSpan.innerHTML = item.labelHtml;
                    btn.addEventListener('click', () => this._applyTextFormat(item, btn));
                } else {
                    const alts = item.cmd_alt?.length ? ` (${item.cmd_alt.join(', ')})` : '';
                    btn.title = `${item.name} — ${item.cmd}${alts}\n${t('latex_click_hint', 'Clique: inserir | Shift+Clique: alternar símbolo/código')}`;
                    charSpan.textContent = item.char;
                    btn.addEventListener('click', e => this._insertLatexSymbol(item, btn, e.shiftKey));
                }

                btn.append(charSpan, cmdSpan);
                grid.appendChild(btn);
            });

            this.latexContainer.append(title, grid);
        });
    }

    _applyTextFormat(format, btnEl) {
        btnEl.classList.add('is-inserted');
        setTimeout(() => btnEl.classList.remove('is-inserted'), 320);

        const detail = {
            prefix: format.prefix,
            suffix: format.suffix || '',
            isFormat: true,
            handled: false
        };
        window.dispatchEvent(new CustomEvent('insert-latex-symbol', { detail }));

        if (!detail.handled) {
            logger.info(t('latex_format_needs_note', 'Abre uma nota ou caixa de texto para aplicar formatação.'));
        }
    }

    async _insertLatexSymbol(symbol, btnEl, invertMode = false) {
        const useCmd = invertMode
            ? this.latexInsertMode !== 'cmd'
            : this.latexInsertMode === 'cmd';
        const textToInsert = useCmd ? symbol.cmd : symbol.char;

        btnEl.classList.add('is-inserted');
        setTimeout(() => btnEl.classList.remove('is-inserted'), 320);

        const detail = { text: textToInsert, symbol, handled: false };
        window.dispatchEvent(new CustomEvent('insert-latex-symbol', { detail }));

        if (detail.handled) return;

        // Fallback quando nenhuma nota ou caixa de texto está aberta/ativa
        try {
            await navigator.clipboard.writeText(textToInsert);
            logger.info(t('latex_copied_fallback', 'Copiado "$1" (abre uma nota para inserir diretamente).', [textToInsert]));
        } catch (error) {
            logger.warn(t('latex_copy_failed', 'Abre uma nota para inserir o símbolo ou copia manualmente.'), error);
        }
    }

    // =========================================================================
    // 7. SEPARADOR: DEFINIÇÕES (GERAIS, FIGURAS/TABELAS E BIBLIOGRAFIA)
    // =========================================================================
    async renderSettingsView(context = 'general') {
        if (!this.settingsBody) return;
        const renderId = ++this.settingsRenderId;

        if (context === 'figures') {
            await this._renderFiguresSettings(renderId);
        } else if (context === 'refs') {
            await this._renderBibliographySettings(renderId);
        } else {
            await this._renderGeneralSettings(renderId);
        }
    }

    async _renderGeneralSettings(renderId = ++this.settingsRenderId) {
        if (this.settingsContextTitle) {
            this.settingsContextTitle.textContent = t('tab_settings', 'Definições');
        }

        const docId = this.state.currentSession?.id || null;
        const [{ figuresCount, hasCustomBib }, latexPrefs] = await Promise.all([
            parserSettingsService.getActiveSummary(docId),
            settingsService.getGlobal('latex')
        ]);
        if (renderId !== this.settingsRenderId) return;

        this._applyLatexPreferences(latexPrefs);
        this.settingsBody.innerHTML = '';

        const extractionLabel = document.createElement('div');
        extractionLabel.className = 'settings-section-label';
        extractionLabel.textContent = t('settings_section_extraction', 'Extração de Elementos');

        const figCard = this._createSettingsHubCard({
            title: t('tab_figures', 'Figuras & Tabelas'),
            desc: t('settings_figures_card_desc', 'Padrões e regex para figuras, tabelas, equações e outros'),
            badgeText: figuresCount > 0
                ? t('settings_badge_active_count', '$1 ativo(s)', [String(figuresCount)])
                : t('settings_badge_default', 'Padrão'),
            isDefault: figuresCount === 0,
            onClick: () => this.openSettings('figures')
        });

        const refsCard = this._createSettingsHubCard({
            title: t('tab_refs', 'Bibliografia'),
            desc: t('settings_refs_card_desc', 'Formato das referências e intervalo de páginas'),
            badgeText: hasCustomBib
                ? t('settings_badge_custom', 'Personalizado')
                : t('settings_badge_default', 'Padrão'),
            isDefault: !hasCustomBib,
            onClick: () => this.openSettings('refs')
        });

        // Secção: Símbolos LaTeX
        const latexLabel = document.createElement('div');
        latexLabel.className = 'settings-section-label';
        latexLabel.textContent = t('tab_latex', 'Símbolos LaTeX');

        const densityField = this._createSegmentedPreferenceField({
            label: t('settings_latex_density', 'Tamanho da grelha'),
            hint: t('settings_latex_density_hint', 'Espaçosa mostra o comando por baixo; Compacta mostra quadrados mais pequenos só com o símbolo.'),
            value: latexPrefs.density,
            options: [
                { value: 'spacious', label: t('settings_latex_density_spacious', 'Espaçosa') },
                { value: 'compact',  label: t('settings_latex_density_compact', 'Compacta') }
            ],
            onSelect: async nextVal => {
                const updated = await settingsService.updateGlobalNamespace('latex', { density: nextVal });
                this._applyLatexPreferences(updated);
            }
        });

        const insertModeField = this._createSegmentedPreferenceField({
            label: t('settings_latex_insert_mode', 'Ao clicar num símbolo'),
            hint: t('settings_latex_insert_mode_hint', 'Shift+Clique num símbolo inverte esta opção na hora.'),
            value: latexPrefs.insertMode,
            options: [
                { value: 'char', label: t('latex_mode_char', 'Símbolo (α)') },
                { value: 'cmd',  label: t('latex_mode_cmd', 'Código (\\alpha)') }
            ],
            onSelect: async nextVal => {
                const updated = await settingsService.updateGlobalNamespace('latex', { insertMode: nextVal });
                this._applyLatexPreferences(updated);
            }
        });

        this.settingsBody.append(extractionLabel, figCard, refsCard, latexLabel, densityField, insertModeField);
    }

    _createSegmentedPreferenceField({ label, hint = '', value, options, onSelect }) {
        const field = document.createElement('div');
        field.className = 'settings-field';

        const labelEl = document.createElement('span');
        labelEl.className = 'settings-field-label';
        labelEl.textContent = label;

        const group = document.createElement('div');
        group.className = 'settings-scope-tabs';
        group.setAttribute('role', 'group');

        const buttons = options.map(opt => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `settings-scope-btn${opt.value === value ? ' active' : ''}`;
            btn.dataset.prefValue = opt.value;
            btn.textContent = opt.label;
            btn.title = opt.label;
            btn.addEventListener('click', async () => {
                if (btn.classList.contains('active')) return;
                buttons.forEach(b => b.classList.toggle('active', b === btn));
                try {
                    await onSelect(opt.value);
                } catch (error) {
                    logger.error(t('settings_save_failed', 'Não foi possível guardar as definições.'), error);
                }
            });
            group.appendChild(btn);
            return btn;
        });

        field.append(labelEl, group);

        if (hint) {
            const hintEl = document.createElement('div');
            hintEl.className = 'settings-subhint';
            hintEl.textContent = hint;
            field.appendChild(hintEl);
        }

        return field;
    }

    _createSettingsHubCard({ title, desc, badgeText, isDefault, onClick }) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'settings-hub-card';

        const info = document.createElement('div');
        info.className = 'settings-hub-card-info';
        const strong = document.createElement('strong');
        strong.textContent = title;
        const span = document.createElement('span');
        span.textContent = desc;
        info.append(strong, span);

        const badge = document.createElement('span');
        badge.className = `settings-badge${isDefault ? ' is-default' : ''}`;
        badge.textContent = badgeText;

        const chevron = document.createElement('span');
        chevron.className = 'settings-hub-chevron';
        chevron.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

        card.append(info, badge, chevron);
        card.addEventListener('click', onClick);
        return card;
    }

    _createScopeSelector(hasDocument, onScopeChange) {
        if (!hasDocument && this.settingsScope === 'document') {
            this.settingsScope = 'global';
        }

        const wrap = document.createElement('div');
        wrap.className = 'settings-scope-tabs';

        const btnDoc = document.createElement('button');
        btnDoc.type = 'button';
        btnDoc.className = `settings-scope-btn${this.settingsScope === 'document' ? ' active' : ''}`;
        btnDoc.textContent = t('settings_scope_document', 'Este documento');
        btnDoc.disabled = !hasDocument;
        btnDoc.onclick = () => {
            if (this.settingsScope === 'document') return;
            this.settingsScope = 'document';
            onScopeChange();
        };

        const btnGlobal = document.createElement('button');
        btnGlobal.type = 'button';
        btnGlobal.className = `settings-scope-btn${this.settingsScope === 'global' ? ' active' : ''}`;
        btnGlobal.textContent = t('settings_scope_global', 'Global');
        btnGlobal.onclick = () => {
            if (this.settingsScope === 'global') return;
            this.settingsScope = 'global';
            onScopeChange();
        };

        wrap.append(btnDoc, btnGlobal);
        return wrap;
    }

    _createPatternField({ label, dotColor = null, placeholder, initial, inheritedPattern = '', isBibliography = false, onChange }) {
        const state = {
            pattern: initial?.pattern || '',
            mode: initial?.mode === 'regex' ? 'regex' : 'template',
            caseSensitive: Boolean(initial?.caseSensitive),
            valid: true
        };

        const field = document.createElement('div');
        field.className = 'settings-field';

        const header = document.createElement('div');
        header.className = 'settings-field-header';

        const labelEl = document.createElement('label');
        labelEl.className = 'settings-field-label';
        if (dotColor) {
            const dot = document.createElement('span');
            dot.className = 'settings-type-dot';
            dot.style.backgroundColor = dotColor;
            labelEl.appendChild(dot);
        }
        labelEl.appendChild(document.createTextNode(label));

        const controls = document.createElement('div');
        controls.className = 'settings-field-controls';

        const btnMode = document.createElement('button');
        btnMode.type = 'button';
        btnMode.className = 'settings-pill-btn';
        btnMode.title = t('settings_toggle_mode_title', 'Alternar entre Template (%n) e Regex puro');

        const btnCase = document.createElement('button');
        btnCase.type = 'button';
        btnCase.className = 'settings-pill-btn';
        btnCase.textContent = 'Aa';
        btnCase.title = t('settings_toggle_case_title', 'Sensível a maiúsculas e minúsculas');

        controls.append(btnMode, btnCase);
        header.append(labelEl, controls);

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'settings-input';
        input.placeholder = placeholder;
        input.value = state.pattern;
        input.autocomplete = 'off';
        input.spellcheck = false;

        const preview = document.createElement('div');
        preview.className = 'settings-preview';

        const updateUI = () => {
            btnMode.textContent = state.mode === 'regex' ? 'Regex' : 'Template';
            btnMode.classList.toggle('active', state.mode === 'regex');
            btnCase.classList.toggle('active', state.caseSensitive);

            const compiled = compileUserPattern(state.pattern, {
                mode: state.mode,
                caseSensitive: state.caseSensitive,
                isBibliography
            });

            if (compiled.isEmpty) {
                state.valid = true;
                input.classList.remove('is-invalid');
                preview.className = 'settings-preview is-default';
                preview.textContent = inheritedPattern
                    ? t('settings_inherited_global', 'Herdado do global: "$1"', [inheritedPattern])
                    : t('settings_using_default', 'A usar padrão predefinido');
            } else if (compiled.error) {
                state.valid = false;
                input.classList.add('is-invalid');
                preview.className = 'settings-preview is-error';
                preview.textContent = `${t('settings_invalid_regex', 'Regex inválido')}: ${compiled.error}`;
            } else {
                state.valid = true;
                input.classList.remove('is-invalid');
                preview.className = 'settings-preview';
                preview.textContent = `/${compiled.source}/${compiled.flags}`;
            }

            onChange?.(state.valid);
        };

        input.addEventListener('input', () => {
            state.pattern = input.value;
            updateUI();
        });

        btnMode.addEventListener('click', () => {
            state.mode = state.mode === 'template' ? 'regex' : 'template';
            updateUI();
        });

        btnCase.addEventListener('click', () => {
            state.caseSensitive = !state.caseSensitive;
            updateUI();
        });

        field.append(header, input, preview);
        updateUI();

        return {
            el: field,
            getValue: () => ({
                pattern: state.pattern.trim(),
                mode: state.mode,
                caseSensitive: state.caseSensitive
            }),
            isValid: () => state.valid
        };
    }

    async _renderFiguresSettings(renderId = ++this.settingsRenderId) {
        if (this.settingsContextTitle) {
            this.settingsContextTitle.textContent = t('settings_figures_title', 'Definições · Figuras & Tabelas');
        }

        const session = this.state.currentSession;
        const docId = session?.id || null;
        const scopeSettings = await parserSettingsService.loadScopeSettings(this.settingsScope, docId);
        const globalSettings = this.settingsScope === 'document'
            ? await parserSettingsService.loadGlobalSettings()
            : null;
        if (renderId !== this.settingsRenderId) return;

        this.settingsBody.innerHTML = '';

        const scopeEl = this._createScopeSelector(Boolean(docId), () => this._renderFiguresSettings());

        const hint = document.createElement('div');
        hint.className = 'settings-hint-box';
        hint.innerHTML = t(
            'settings_figures_hint_html',
            'Em modo <strong>Template</strong> usa <code>%n</code> para o número (ex: <code>Figs.%n -</code> deteta "Figs. 1 -", "Figs. 2.1 –") ou <code>%a</code> para letras/anexos. Deixa vazio para usar o regex padrão.'
        );

        const fieldControllers = {};
        const btnSave = document.createElement('button');
        btnSave.type = 'button';
        btnSave.className = 'settings-btn-primary';
        btnSave.textContent = t('settings_apply_reextract', 'Aplicar e Reanalisar');

        const updateSaveState = () => {
            const allValid = Object.values(fieldControllers).every(ctrl => ctrl.isValid());
            btnSave.disabled = !allValid;
        };

        const fieldEls = FIGURE_SETTINGS_FIELDS.map(cfg => {
            const inherited = globalSettings?.figures?.[cfg.key]?.pattern?.trim() || '';
            const ctrl = this._createPatternField({
                label: t(cfg.i18nKey, cfg.fallback),
                dotColor: cfg.color,
                placeholder: cfg.placeholder,
                initial: scopeSettings.figures[cfg.key],
                inheritedPattern: inherited,
                isBibliography: false,
                onChange: updateSaveState
            });
            fieldControllers[cfg.key] = ctrl;
            return ctrl.el;
        });

        const btnReset = document.createElement('button');
        btnReset.type = 'button';
        btnReset.className = 'settings-btn-secondary';
        btnReset.textContent = t('settings_reset_defaults', 'Repor Padrões');

        btnSave.addEventListener('click', async () => {
            const payload = {};
            for (const cfg of FIGURE_SETTINGS_FIELDS) {
                payload[cfg.key] = fieldControllers[cfg.key].getValue();
            }

            try {
                btnSave.disabled = true;
                await parserSettingsService.saveSection(this.settingsScope, 'figures', payload, docId);

                if (session?.pdfDoc && session.elements) {
                    const detected = await session.elements.loadAutomaticElements(session.pdfDoc);
                    logger.success(t(
                        'settings_figures_saved_count',
                        'Padrões guardados. $1 elementos detetados.',
                        [String(detected.length)]
                    ));
                } else {
                    logger.success(t('settings_saved', 'Definições guardadas com sucesso.'));
                }
            } catch (error) {
                logger.error(t('settings_save_failed', 'Não foi possível guardar as definições.'), error);
            } finally {
                updateSaveState();
            }
        });

        btnReset.addEventListener('click', async () => {
            try {
                await parserSettingsService.resetSection(this.settingsScope, 'figures', docId);
                if (session?.pdfDoc && session.elements) {
                    await session.elements.loadAutomaticElements(session.pdfDoc);
                }
                logger.info(t('settings_figures_reset', 'Padrões de figuras e tabelas repostos para o valor predefinido.'));
                await this._renderFiguresSettings();
            } catch (error) {
                logger.error(t('settings_reset_failed', 'Não foi possível repor as definições.'), error);
            }
        });

        const actions = document.createElement('div');
        actions.className = 'settings-actions';
        actions.append(btnSave, btnReset);

        this.settingsBody.append(scopeEl, hint, ...fieldEls, actions);
        updateSaveState();
    }

    async _renderBibliographySettings(renderId = ++this.settingsRenderId) {
        if (this.settingsContextTitle) {
            this.settingsContextTitle.textContent = t('settings_refs_title', 'Definições · Bibliografia');
        }

        const session = this.state.currentSession;
        const docId = session?.id || null;
        const scopeSettings = await parserSettingsService.loadScopeSettings(this.settingsScope, docId);
        const globalSettings = this.settingsScope === 'document'
            ? await parserSettingsService.loadGlobalSettings()
            : null;
        if (renderId !== this.settingsRenderId) return;

        this.settingsBody.innerHTML = '';

        const scopeEl = this._createScopeSelector(Boolean(docId), () => this._renderBibliographySettings());

        const hint = document.createElement('div');
        hint.className = 'settings-hint-box';
        hint.innerHTML = t(
            'settings_refs_hint_html',
            'Em modo <strong>Template</strong> usa <code>%n</code> para o número da referência (ex: <code>(%n)</code>, <code>[%n]</code>, <code>Ref. %n -</code>). Em modo <strong>Regex</strong> podes definir formatos livres. Deixa vazio para deteção automática.'
        );

        const btnSave = document.createElement('button');
        btnSave.type = 'button';
        btnSave.className = 'settings-btn-primary';
        btnSave.textContent = t('settings_apply_reextract', 'Aplicar e Reanalisar');

        const inheritedBib = globalSettings?.bibliography?.pattern?.trim() || '';
        let rangeValid = true;
        let patternValid = true;
        const syncSaveBtn = () => {
            btnSave.disabled = !(patternValid && rangeValid);
        };

        const patternCtrl = this._createPatternField({
            label: t('settings_pattern_biblio', 'Padrão de Referência'),
            dotColor: '#0376db',
            placeholder: 'Ex: (%n) ou Ref. %n -',
            initial: scopeSettings.bibliography,
            inheritedPattern: inheritedBib,
            isBibliography: true,
            onChange: isValid => {
                patternValid = isValid;
                syncSaveBtn();
            }
        });

        // Campo: intervalo de páginas da bibliografia (exclusivo do âmbito "Este documento")
        const pagesField = document.createElement('div');
        pagesField.className = 'settings-field';

        let startPageInput = null;
        let endPageInput = null;

        if (this.settingsScope === 'document' && session?.pdfDoc) {
            const totalPages = session.pdfDoc.numPages || 1;

            const rangeHeader = document.createElement('div');
            rangeHeader.className = 'settings-field-header';

            const rangeLabel = document.createElement('span');
            rangeLabel.className = 'settings-field-label';
            rangeLabel.textContent = t('settings_bib_page_range', 'Intervalo de páginas (opcional)');

            const btnUseCurrentPage = document.createElement('button');
            btnUseCurrentPage.type = 'button';
            btnUseCurrentPage.className = 'settings-pill-btn';
            btnUseCurrentPage.textContent = t('settings_bib_use_current_page', 'Pág. atual');
            btnUseCurrentPage.title = t('settings_bib_use_current_page_title', 'Definir a página atualmente visível como página inicial');

            rangeHeader.append(rangeLabel, btnUseCurrentPage);

            const rangeGrid = document.createElement('div');
            rangeGrid.className = 'settings-range-grid';

            const startWrap = document.createElement('label');
            startWrap.className = 'settings-range-item';
            const startLbl = document.createElement('span');
            startLbl.textContent = t('settings_bib_start_page', 'Início');
            startPageInput = document.createElement('input');
            startPageInput.type = 'number';
            startPageInput.id = 'settings-bib-start-page';
            startPageInput.className = 'settings-input';
            startPageInput.min = '1';
            startPageInput.max = String(totalPages);
            startPageInput.placeholder = t('settings_bib_auto_placeholder', 'Auto');
            startPageInput.value = scopeSettings.bibliography.startPage ? String(scopeSettings.bibliography.startPage) : '';
            startWrap.append(startLbl, startPageInput);

            const endWrap = document.createElement('label');
            endWrap.className = 'settings-range-item';
            const endLbl = document.createElement('span');
            endLbl.textContent = t('settings_bib_end_page', 'Fim');
            endPageInput = document.createElement('input');
            endPageInput.type = 'number';
            endPageInput.id = 'settings-bib-end-page';
            endPageInput.className = 'settings-input';
            endPageInput.min = '1';
            endPageInput.max = String(totalPages);
            endPageInput.placeholder = String(totalPages);
            endPageInput.value = scopeSettings.bibliography.endPage ? String(scopeSettings.bibliography.endPage) : '';
            endWrap.append(endLbl, endPageInput);

            rangeGrid.append(startWrap, endWrap);

            const rangeError = document.createElement('div');
            rangeError.className = 'settings-preview is-error hidden';

            const rangeHint = document.createElement('div');
            rangeHint.className = 'settings-subhint';
            rangeHint.textContent = t(
                'settings_bib_page_range_hint',
                'Vazio = deteção automática no documento inteiro. Indica a página onde começa a bibliografia para ignorar citações ou listas anteriores.'
            );

            const validateRange = () => {
                const startVal = startPageInput.value.trim() ? parseInt(startPageInput.value, 10) : null;
                const endVal = endPageInput.value.trim() ? parseInt(endPageInput.value, 10) : null;

                let errorMsg = '';
                if (startVal !== null && (!Number.isInteger(startVal) || startVal < 1 || startVal > totalPages)) {
                    errorMsg = t('settings_bib_page_out_of_bounds', 'Indica páginas entre 1 e $1.', [String(totalPages)]);
                } else if (endVal !== null && (!Number.isInteger(endVal) || endVal < 1 || endVal > totalPages)) {
                    errorMsg = t('settings_bib_page_out_of_bounds', 'Indica páginas entre 1 e $1.', [String(totalPages)]);
                } else if (startVal !== null && endVal !== null && endVal < startVal) {
                    errorMsg = t('settings_bib_range_invalid', 'A página final deve ser igual ou superior à inicial.');
                }

                rangeValid = !errorMsg;
                startPageInput.classList.toggle('is-invalid', !rangeValid);
                endPageInput.classList.toggle('is-invalid', !rangeValid);
                rangeError.textContent = errorMsg;
                rangeError.classList.toggle('hidden', rangeValid);
                syncSaveBtn();
            };

            startPageInput.addEventListener('input', validateRange);
            endPageInput.addEventListener('input', validateRange);
            btnUseCurrentPage.addEventListener('click', () => {
                const currentPage = parseInt(document.getElementById('page-input')?.value, 10) || 1;
                startPageInput.value = String(Math.max(1, Math.min(totalPages, currentPage)));
                validateRange();
            });

            pagesField.append(rangeHeader, rangeGrid, rangeError, rangeHint);
            validateRange();
        } else {
            const globalRangeHint = document.createElement('div');
            globalRangeHint.className = 'settings-subhint';
            globalRangeHint.textContent = t(
                'settings_bib_range_doc_only',
                'O intervalo de páginas (início/fim) é configurado individualmente no âmbito "Este documento".'
            );
            pagesField.appendChild(globalRangeHint);
        }

        const btnReset = document.createElement('button');
        btnReset.type = 'button';
        btnReset.className = 'settings-btn-secondary';
        btnReset.textContent = t('settings_reset_defaults', 'Repor Padrões');

        btnSave.addEventListener('click', async () => {
            const startPage = startPageInput?.value.trim() ? parseInt(startPageInput.value, 10) : null;
            const endPage = endPageInput?.value.trim() ? parseInt(endPageInput.value, 10) : null;
            const payload = {
                ...patternCtrl.getValue(),
                startPage,
                endPage
            };

            try {
                btnSave.disabled = true;
                await parserSettingsService.saveSection(this.settingsScope, 'bibliography', payload, docId);
                this.biblioLoaded = false;

                if (session?.pdfDoc) {
                    const refs = await this.loadBibliography();
                    logger.success(t(
                        'settings_refs_saved_count',
                        'Bibliografia atualizada: $1 referências detetadas.',
                        [String(refs.length)]
                    ));
                } else {
                    logger.success(t('settings_saved', 'Definições guardadas com sucesso.'));
                }
            } catch (error) {
                logger.error(t('settings_save_failed', 'Não foi possível guardar as definições.'), error);
            } finally {
                syncSaveBtn();
            }
        });

        btnReset.addEventListener('click', async () => {
            try {
                await parserSettingsService.resetSection(this.settingsScope, 'bibliography', docId);
                this.biblioLoaded = false;
                if (session?.pdfDoc) {
                    await this.loadBibliography();
                }
                logger.info(t('settings_refs_reset', 'Definições de bibliografia repostas para o valor predefinido.'));
                await this._renderBibliographySettings();
            } catch (error) {
                logger.error(t('settings_reset_failed', 'Não foi possível repor as definições.'), error);
            }
        });

        const actions = document.createElement('div');
        actions.className = 'settings-actions';
        actions.append(btnSave, btnReset);

        this.settingsBody.append(scopeEl, hint, patternCtrl.el, pagesField, actions);
        syncSaveBtn();
    }
}
