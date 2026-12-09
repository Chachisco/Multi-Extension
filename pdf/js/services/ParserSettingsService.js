import { settingsService } from './SettingsService.js';

export const PARSER_NAMESPACE = 'parser';
export const ELEMENT_PATTERN_KEYS = ['figure', 'table', 'equation', 'other'];

const EMPTY_PATTERN_CONFIG = Object.freeze({
    pattern: '',
    mode: 'template', // 'template' | 'regex'
    caseSensitive: false
});

/**
 * Cria uma cópia limpa das definições de extração por omissão (sem overrides).
 */
export function createEmptyParserSettings() {
    return {
        figures: {
            figure: { ...EMPTY_PATTERN_CONFIG },
            table: { ...EMPTY_PATTERN_CONFIG },
            equation: { ...EMPTY_PATTERN_CONFIG },
            other: { ...EMPTY_PATTERN_CONFIG }
        },
        bibliography: {
            pattern: '',
            mode: 'template',
            caseSensitive: false,
            startPage: null, // null = automático (deteta cabeçalho ou analisa todo o PDF)
            endPage: null    // null = até à última página
        }
    };
}

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePageBound(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 1) return null;
    return Math.floor(parsed);
}

function normalizePatternEntry(entry) {
    if (!entry || typeof entry !== 'object') {
        return { ...EMPTY_PATTERN_CONFIG };
    }
    return {
        pattern: typeof entry.pattern === 'string' ? entry.pattern : '',
        mode: entry.mode === 'regex' ? 'regex' : 'template',
        caseSensitive: Boolean(entry.caseSensitive)
    };
}

function normalizeSettings(raw) {
    const base = createEmptyParserSettings();
    if (!raw || typeof raw !== 'object') return base;

    if (raw.figures && typeof raw.figures === 'object') {
        for (const key of ELEMENT_PATTERN_KEYS) {
            base.figures[key] = normalizePatternEntry(raw.figures[key]);
        }
    }

    if (raw.bibliography && typeof raw.bibliography === 'object') {
        base.bibliography = {
            ...normalizePatternEntry(raw.bibliography),
            startPage: normalizePageBound(raw.bibliography.startPage),
            endPage: normalizePageBound(raw.bibliography.endPage)
        };
    }

    return base;
}

const PUNCT_BEFORE_TOKEN_RE = /[.:\-–—([#/;,]$/;
const PUNCT_AFTER_TOKEN_RE = /^[)\]:\-–—/;,.]/;
const PUNCT_CHAR_RE = /[.:\-–—()[\]#/;,]/;

/**
 * Compila um padrão definido pelo utilizador (modo Template com %n/%a ou Regex puro)
 * para uma expressão regular pronta a usar pelo PdfParser.
 *
 * Exemplos em modo Template:
 *  - "Figs.%n -"  -> /\bFigs\.\s*(\d+(?:[.\-_]\d+)*[a-z]?)\s*[-–—]/gi
 *  - "Tabela %n:" -> /\bTabela\s+(\d+(?:[.\-_]\d+)*[a-z]?)\s*:/gi
 *  - "(%n)" (bib) -> /\(\s*(\d+)\s*\)/gi
 *
 * @param {string} rawPattern
 * @param {Object} [options]
 * @param {'template'|'regex'} [options.mode='template']
 * @param {boolean} [options.caseSensitive=false]
 * @param {boolean} [options.isBibliography=false]
 */
export function compileUserPattern(rawPattern, {
    mode = 'template',
    caseSensitive = false,
    isBibliography = false
} = {}) {
    const trimmed = typeof rawPattern === 'string' ? rawPattern.trim() : '';
    const flags = caseSensitive ? 'g' : 'gi';

    if (!trimmed) {
        return {
            isEmpty: true,
            regex: null,
            source: '',
            flags,
            error: null,
            hasNumberGroup: false,
            endsWithSeparator: false
        };
    }

    if (mode === 'regex') {
        try {
            const regex = new RegExp(trimmed, flags);
            const endsWithSeparator = /[:\-–—]\s*$|\[[^\]]*-[^\]]*\]\s*$/.test(trimmed);
            return {
                isEmpty: false,
                regex,
                source: regex.source,
                flags,
                error: null,
                hasNumberGroup: false, // Em regex puro, deteta-se dinamicamente se match[1] é número
                endsWithSeparator
            };
        } catch (err) {
            return {
                isEmpty: false,
                regex: null,
                source: '',
                flags,
                error: err.message || 'Expressão regular inválida.',
                hasNumberGroup: false,
                endsWithSeparator: false
            };
        }
    }

    // Modo Template: converte texto simples + marcadores (%n, %a) em RegExp robusto para texto de PDF
    const parts = trimmed.split(/(%n|%a)/gi).filter(p => p.length > 0);
    const numberExpr = isBibliography ? '(\\d+)' : '(\\d+(?:[.\\-_]\\d+)*[a-z]?)';
    const alphaExpr = '([A-Za-z0-9]+(?:[.\\-_][A-Za-z0-9]+)*)';

    let hasNumberGroup = false;
    let source = '';

    const firstPart = parts[0] || '';
    if (/^(?:%n|%a|[A-Za-z0-9À-ÿ])/i.test(firstPart)) {
        source += '\\b';
    }

    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const lower = part.toLowerCase();

        if (lower === '%n') {
            hasNumberGroup = true;
            source += numberExpr;
            continue;
        }
        if (lower === '%a') {
            source += alphaExpr;
            continue;
        }

        const prevPart = i > 0 ? parts[i - 1] : null;
        const nextPart = i < parts.length - 1 ? parts[i + 1] : null;
        const prevIsToken = prevPart && /^%(?:n|a)$/i.test(prevPart);
        const nextIsToken = nextPart && /^%(?:n|a)$/i.test(nextPart);

        // Permite espaço opcional antes de pontuação logo a seguir a um marcador (ex: "Tabela %n:" -> "Tabela 1 :")
        if (prevIsToken && PUNCT_AFTER_TOKEN_RE.test(part) && !part.startsWith('.')) {
            source += '\\s*';
        }

        // Converte cada fragmento literal tratando espaços e travessões de forma flexível
        let idx = 0;
        while (idx < part.length) {
            const ch = part[idx];

            if (/\s/.test(ch)) {
                const spaceStart = idx;
                while (idx < part.length && /\s/.test(part[idx])) idx++;
                const beforeText = part.slice(0, spaceStart);
                const nextChar = idx < part.length ? part[idx] : '';
                const touchesPunct =
                    PUNCT_CHAR_RE.test(nextChar) ||
                    (beforeText.length > 0 && PUNCT_BEFORE_TOKEN_RE.test(beforeText)) ||
                    (beforeText.length === 0 && prevPart && PUNCT_BEFORE_TOKEN_RE.test(prevPart));

                source += touchesPunct ? '\\s*' : '\\s+';
                continue;
            }

            if (ch === '-' || ch === '–' || ch === '—') {
                source += '[-–—]';
                idx++;
                continue;
            }

            source += escapeRegExp(ch);
            idx++;
        }

        // Permite espaço opcional entre pontuação e marcador seguinte (ex: "Figs.%n" -> "Figs. 1" ou "Figs.1")
        if (nextIsToken && PUNCT_BEFORE_TOKEN_RE.test(part)) {
            source += '\\s*';
        }
    }

    const lastPart = parts[parts.length - 1] || '';
    if (/^(?:%n|%a)$/i.test(lastPart) || /[A-Za-z0-9À-ÿ]$/.test(lastPart)) {
        source += '\\b';
    } else if (isBibliography && lastPart.endsWith('.')) {
        // Evita que "%n." faça match em números decimais como "1.2"
        source += '(?!\\d)';
    }

    const endsWithSeparator = /[:\-–—]\s*$/.test(trimmed) || (/(?:%n|%a)\.\s*$/i.test(trimmed) && !isBibliography);

    try {
        const regex = new RegExp(source, flags);
        return {
            isEmpty: false,
            regex,
            source: regex.source,
            flags,
            error: null,
            hasNumberGroup,
            endsWithSeparator
        };
    } catch (err) {
        return {
            isEmpty: false,
            regex: null,
            source,
            flags,
            error: err.message || 'Não foi possível compilar o padrão.',
            hasNumberGroup,
            endsWithSeparator
        };
    }
}

/**
 * Controlador de domínio para as definições de extração (Figuras/Tabelas/Equações/Outros e Bibliografia).
 * Delega toda a persistência no namespace `parser` do SettingsService unificado
 * (`unipdf_settings.parser` para global e `${docId}_settings.parser` por documento).
 */
export class ParserSettingsService extends EventTarget {
    constructor(settings = settingsService) {
        super();
        this.settings = settings;
    }

    async loadGlobalSettings() {
        const raw = await this.settings.getGlobal(PARSER_NAMESPACE);
        const normalized = normalizeSettings(raw);
        // Intervalo de páginas é exclusivo de cada documento
        normalized.bibliography.startPage = null;
        normalized.bibliography.endPage = null;
        return normalized;
    }

    async loadDocumentSettings(documentId) {
        if (!documentId) return createEmptyParserSettings();
        const raw = await this.settings.getDocumentNamespace(documentId, PARSER_NAMESPACE);
        return normalizeSettings(raw);
    }

    /**
     * Carrega definições para um âmbito específico ('document' | 'global')
     * sem aplicar fallback — útil para preencher os campos do formulário de edição.
     */
    async loadScopeSettings(scope, documentId = null) {
        if (scope === 'global' || !documentId) {
            return this.loadGlobalSettings();
        }
        return this.loadDocumentSettings(documentId);
    }

    /**
     * Resolve as definições efetivas para o documento atual:
     * prioridade: Documento > Global > Padrão nativo do PdfParser.
     */
    async getEffectiveSettings(documentId = null) {
        const globalCfg = await this.loadGlobalSettings();
        if (!documentId) return globalCfg;

        const docRaw = await this.settings.getDocumentNamespace(documentId, PARSER_NAMESPACE);
        if (!docRaw) return globalCfg;

        const docCfg = normalizeSettings(docRaw);
        const merged = createEmptyParserSettings();

        for (const key of ELEMENT_PATTERN_KEYS) {
            merged.figures[key] = docCfg.figures[key].pattern.trim()
                ? { ...docCfg.figures[key] }
                : { ...globalCfg.figures[key] };
        }

        const hasDocBibPattern = docCfg.bibliography.pattern.trim().length > 0;
        merged.bibliography = {
            ...(hasDocBibPattern
                ? {
                    pattern: docCfg.bibliography.pattern,
                    mode: docCfg.bibliography.mode,
                    caseSensitive: docCfg.bibliography.caseSensitive
                }
                : {
                    pattern: globalCfg.bibliography.pattern,
                    mode: globalCfg.bibliography.mode,
                    caseSensitive: globalCfg.bibliography.caseSensitive
                }),
            startPage: docCfg.bibliography.startPage,
            endPage: docCfg.bibliography.endPage
        };

        return merged;
    }

    /**
     * Guarda definições de uma secção ('figures' | 'bibliography') de forma esparsa
     * no âmbito escolhido ('document' | 'global').
     */
    async saveSection(scope, section, sectionData, documentId = null) {
        const isGlobal = scope === 'global' || !documentId;
        const existingRaw = isGlobal
            ? (await this.settings.getGlobalNamespaceRaw(PARSER_NAMESPACE)) || {}
            : (await this.settings.getDocumentNamespace(documentId, PARSER_NAMESPACE)) || {};
        const stored = { ...existingRaw };

        if (section === 'figures') {
            const currentFigures = normalizeSettings(existingRaw).figures;
            const sparseFigures = {};
            for (const field of ELEMENT_PATTERN_KEYS) {
                const entry = sectionData[field] !== undefined
                    ? normalizePatternEntry(sectionData[field])
                    : currentFigures[field];
                if (entry.pattern.trim() !== '') {
                    sparseFigures[field] = entry;
                }
            }
            if (Object.keys(sparseFigures).length > 0) stored.figures = sparseFigures;
            else delete stored.figures;
        } else if (section === 'bibliography') {
            const startPage = isGlobal ? null : normalizePageBound(sectionData.startPage);
            const endPage = isGlobal ? null : normalizePageBound(sectionData.endPage);
            const bibConfig = {
                ...normalizePatternEntry(sectionData),
                startPage,
                endPage
            };
            const isDefaultBib = bibConfig.pattern.trim() === '' &&
                bibConfig.startPage === null &&
                bibConfig.endPage === null;
            if (!isDefaultBib) stored.bibliography = bibConfig;
            else delete stored.bibliography;
        }

        const payloadToStore = Object.keys(stored).length > 0 ? stored : null;
        if (isGlobal) {
            await this.settings.replaceGlobalNamespace(PARSER_NAMESPACE, payloadToStore);
        } else {
            await this.settings.setDocumentNamespace(documentId, PARSER_NAMESPACE, payloadToStore);
        }

        const normalized = normalizeSettings(stored);
        this._emitChange({ scope: isGlobal ? 'global' : 'document', section, documentId });
        return normalized;
    }

    /**
     * Repõe os valores padrão de uma secção ('figures' | 'bibliography' | 'all') no âmbito escolhido.
     */
    async resetSection(scope, section = 'all', documentId = null) {
        const isGlobal = scope === 'global' || !documentId;

        if (section === 'all') {
            if (isGlobal) {
                await this.settings.replaceGlobalNamespace(PARSER_NAMESPACE, null);
            } else {
                await this.settings.setDocumentNamespace(documentId, PARSER_NAMESPACE, null);
            }
            const empty = createEmptyParserSettings();
            this._emitChange({ scope: isGlobal ? 'global' : 'document', section: 'all', documentId });
            return empty;
        }

        const existingRaw = isGlobal
            ? await this.settings.getGlobalNamespaceRaw(PARSER_NAMESPACE)
            : await this.settings.getDocumentNamespace(documentId, PARSER_NAMESPACE);

        if (!existingRaw) {
            const empty = createEmptyParserSettings();
            this._emitChange({ scope: isGlobal ? 'global' : 'document', section, documentId });
            return empty;
        }

        const stored = { ...existingRaw };
        if (section === 'figures') delete stored.figures;
        else if (section === 'bibliography') delete stored.bibliography;

        const payloadToStore = Object.keys(stored).length > 0 ? stored : null;
        if (isGlobal) {
            await this.settings.replaceGlobalNamespace(PARSER_NAMESPACE, payloadToStore);
        } else {
            await this.settings.setDocumentNamespace(documentId, PARSER_NAMESPACE, payloadToStore);
        }

        const normalized = normalizeSettings(stored);
        this._emitChange({ scope: isGlobal ? 'global' : 'document', section, documentId });
        return normalized;
    }

    /**
     * Conta quantos padrões personalizados estão ativos (efetivos) para mostrar badges na UI.
     */
    async getActiveSummary(documentId = null) {
        const effective = await this.getEffectiveSettings(documentId);
        const figuresCount = ELEMENT_PATTERN_KEYS.filter(k => effective.figures[k].pattern.trim() !== '').length;
        const hasCustomBib = effective.bibliography.pattern.trim() !== '' ||
            effective.bibliography.startPage !== null ||
            effective.bibliography.endPage !== null;
        return { figuresCount, hasCustomBib, effective };
    }

    _emitChange(detail) {
        this.dispatchEvent(new CustomEvent('parser-settings-changed', { detail }));
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('parser-settings-changed', { detail }));
        }
    }
}

export const parserSettingsService = new ParserSettingsService();
