import { PdfElement, ElementType } from '../models/PdfElement.js';
import { BibliographyItem } from '../models/BibliographyItem.js';
import { compileUserPattern } from './ParserSettingsService.js';

export class PdfParser {
    constructor() {
        this.defaultPatterns = [
            {
                key: 'figure',
                type: ElementType.FIGURE,
                regex: /\b(?:Fig(?:ure|ura|s)?\.?|Image|Imagem|Diagram(?:a)?|Gr[áa]fico|Graph|Chart|Plot|Map|Mapa|Plate)\s*#?\s*\d+(?:[\.\-_]\d+)*[a-z]?\b/gi
            },
            {
                key: 'table',
                type: ElementType.TABLE,
                regex: /\b(?:Tab(?:le|ela|s)?\.?|Quadro|Matrix|Matriz)\s*#?\s*\d+(?:[\.\-_]\d+)*[a-z]?\b/gi
            },
            {
                key: 'equation',
                type: ElementType.EQUATION,
                regex: /\b(?:Eq(?:uation|ua[çc][ãa]o|s)?\.?|Formula|F[óo]rmula|Reaction|Rea[çc][ãa]o)\s*#?\s*(?:\(?\d+(?:[\.\-_]\d+)*[a-z]?\)?)|\(\d+(?:[\.\-_]\d+)+[a-z]?\)/gi
            },
            {
                key: 'other',
                type: ElementType.OTHER,
                regex: /\b(?:Appendix|Ap[êe]ndice|App\.\s*|Annex|Anexo|Box|Caixa|Alg(?:orithm|oritmo)?\.?|Scheme|Esquema|Listing|Listagem|Code|C[óo]digo|Snippet)\s*#?\s*\d+(?:[\.\-_]\d+)*[a-z]?\b/gi
            }
        ];

        // Mantém referência de compatibilidade aos padrões por omissão
        this.patterns = this.defaultPatterns;

        this.captionSeparatorRegex = /^\s*[:\.\-—–]\s+[A-ZÁÉÍÓÚÂÊÔÃÕ]/;
        this.mentionPrefixRegex = /(?:ver|veja|vide|see|in|on|at|na|no|da|do|pela|pelo|from|of|\()\s*$/i;
        this.mentionVerbRegex = /^\s+(?:mostra|indica|apresenta|ilustra|demonstra|shows|presents|indicates|illustrates|depicts|is|are|foi|foram)\b/i;

        // Cabeçalhos típicos de início da secção de bibliografia (evita entradas de Índice com "... 45")
        this.biblioHeadingRegex = /(?:^|\n)[ \t]*(?:(?:\d+(?:\.\d+)*|[IVX]+)\.?\s+)?(?:references|bibliography|bibliografia|refer[êe]ncias(?:\s+bibliogr[áa]ficas)?|works\s+cited|literature\s+cited)[ \t]*(?=\n|$|\[1\]|1\.\s)/gim;

        // Cache por instância pdfDoc (WeakMap liberta memória automaticamente ao trocar de PDF)
        this._textContentCache = new WeakMap();
    }

    async _getPageTextContent(pdfDoc, pageNum) {
        let docCache = this._textContentCache.get(pdfDoc);
        if (!docCache) {
            docCache = new Map();
            this._textContentCache.set(pdfDoc, docCache);
        }
        if (!docCache.has(pageNum)) {
            const page = await pdfDoc.getPage(pageNum);
            docCache.set(pageNum, await page.getTextContent());
        }
        return docCache.get(pageNum);
    }

    /**
     * Pesquisa binária O(log N) sobre textMapping (ordenado por index)
     * para obter o último bloco de texto cujo index <= targetIndex.
     */
    _findTextMapping(textMapping, targetIndex) {
        if (!textMapping || textMapping.length === 0) return null;

        let low = 0;
        let high = textMapping.length - 1;
        let best = 0;

        while (low <= high) {
            const mid = (low + high) >> 1;
            if (textMapping[mid].index <= targetIndex) {
                best = mid;
                low = mid + 1;
            } else {
                high = mid - 1;
            }
        }

        return textMapping[best];
    }

    /**
     * Constrói a lista efetiva de padrões, aplicando overrides personalizados
     * sempre que o utilizador definiu um padrão válido para uma categoria.
     * Categorias vazias mantêm o regex default.
     *
     * @param {Object|null} [figureSettings=null]
     * @returns {Array<{ key: string, type: string, regex: RegExp, isCustom: boolean, endsWithSeparator: boolean }>}
     */
    buildPatterns(figureSettings = null) {
        const overrides = figureSettings?.figures || figureSettings || {};

        return this.defaultPatterns.map(def => {
            const customEntry = overrides[def.key];
            if (customEntry?.pattern && customEntry.pattern.trim()) {
                const compiled = compileUserPattern(customEntry.pattern, {
                    mode: customEntry.mode || 'template',
                    caseSensitive: Boolean(customEntry.caseSensitive),
                    isBibliography: false
                });
                if (compiled.regex && !compiled.error) {
                    return {
                        key: def.key,
                        type: def.type,
                        regex: compiled.regex,
                        isCustom: true,
                        endsWithSeparator: compiled.endsWithSeparator
                    };
                }
            }

            return {
                key: def.key,
                type: def.type,
                regex: new RegExp(def.regex.source, def.regex.flags),
                isCustom: false,
                endsWithSeparator: false
            };
        });
    }

    /**
     * Analyze document in search of figures, tables and equations
     * @param {Object} pdfDoc - Instância do documento PDF.js
     * @param {Function|Object|null} [optionsOrProgress] - Callback (current, total) => {} ou objeto { onProgress, settings }
     * @returns {Promise<PdfElement[]>}
     */
    async extractElements(pdfDoc, optionsOrProgress = null) {
        if (!pdfDoc) return [];

        const isFn = typeof optionsOrProgress === 'function';
        const onProgress = isFn ? optionsOrProgress : optionsOrProgress?.onProgress || null;
        const settings = isFn ? null : optionsOrProgress?.settings || null;

        const activePatterns = this.buildPatterns(settings);
        const totalPages = pdfDoc.numPages;
        const rawResults = [];

        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
            const pageElements = await this.extractPageElements(pdfDoc, pageNum, activePatterns);
            rawResults.push(...pageElements);

            if (typeof onProgress === 'function') {
                onProgress(pageNum, totalPages);
            }
        }

        const captionMap = new Map();
        const finalResults = [];

        for (const el of rawResults) {
            if (!el.isCaption) {
                finalResults.push(el);
                continue;
            }

            const tagKey = `${el.type}_${el.matchText.toLowerCase().replace(/\s+/g, '')}`;
            if (!captionMap.has(tagKey)) {
                captionMap.set(tagKey, el);
                finalResults.push(el);
            }
        }

        return finalResults;
    }

    async extractPageElements(pdfDoc, pageNum, activePatterns = null) {
        const textContent = await this._getPageTextContent(pdfDoc, pageNum);

        const { fullText, textMapping } = this._buildTextWithCoordinates(textContent);
        const patternsToUse = activePatterns || this.buildPatterns();
        const candidates = [];

        for (const { type, regex, isCustom = false, endsWithSeparator = false } of patternsToUse) {
            let match;
            regex.lastIndex = 0;

            while ((match = regex.exec(fullText)) !== null) {
                // Proteção contra loops infinitos em regex personalizados que façam match vazio
                if (match[0].length === 0) {
                    regex.lastIndex++;
                    continue;
                }

                const matchStart = match.index;
                const matchEnd = match.index + match[0].length;

                const prefix = fullText.substring(Math.max(0, matchStart - 40), matchStart);
                const suffix = fullText.substring(matchEnd, Math.min(fullText.length, matchEnd + 100));

                const isCaption = this._determineIfCaption(
                    type,
                    fullText,
                    matchStart,
                    matchEnd,
                    prefix,
                    suffix,
                    { isCustom, endsWithSeparator }
                );

                const blockEnd = fullText.indexOf('\n', matchStart);
                const safeEnd = blockEnd !== -1 ? Math.min(blockEnd, matchEnd + 120) : matchEnd + 120;
                let context = fullText.substring(matchStart, safeEnd).trim().replace(/\s+/g, ' ');

                if (context.length > 150) {
                    context = context.substring(0, 150) + '...';
                }

                const mapItem = this._findTextMapping(textMapping, matchStart);

                const precedingWindow = fullText.substring(Math.max(0, matchStart - 600), matchStart);
                const isNearPeerReviewHeader = /FOR\s+PEER\s+REVIEW/i.test(precedingWindow);

                candidates.push({
                    element: new PdfElement({
                        pageNum,
                        type,
                        isCaption,
                        matchText: match[0],
                        fullText: context,
                        destX: mapItem ? mapItem.x : null,
                        destY: mapItem ? mapItem.y : null,
                        destW: mapItem ? mapItem.w : 40,
                        destH: mapItem ? mapItem.h : 14,
                        isManual: false
                    }),
                    isNearPeerReviewHeader
                });
            }
        }

        const pageElements = [];
        const groupedCaptions = new Map();

        candidates.forEach(cand => {
            if (!cand.element.isCaption) {
                pageElements.push(cand.element);
                return;
            }

            const tag = `${cand.element.type}_${cand.element.matchText.toLowerCase().replace(/\s+/g, '')}`;
            if (!groupedCaptions.has(tag)) {
                groupedCaptions.set(tag, []);
            }
            groupedCaptions.get(tag).push(cand);
        });

        // Para cada grupo de legendas:
        groupedCaptions.forEach(matches => {
            if (matches.length === 1) {
                // Se só há 1 legenda desta figura na página, fica com ela!
                pageElements.push(matches[0].element);
            } else {
                // Se há DUAS (uma real e uma fantasma), escolhe a que NÃO está colada ao "FOR PEER REVIEW"!
                const cleanMatch = matches.find(m => !m.isNearPeerReviewHeader);
                if (cleanMatch) {
                    pageElements.push(cleanMatch.element);
                } else {
                    pageElements.push(matches[0].element); // Fallback
                }
            }
        });

        return pageElements;
    }

    _determineIfCaption(type, fullText, matchStart, matchEnd, prefix, suffix, { isCustom = false, endsWithSeparator = false } = {}) {
        const hasCaptionSeparator = endsWithSeparator || this.captionSeparatorRegex.test(suffix);
        const hasMentionPrefix = this.mentionPrefixRegex.test(prefix);
        const hasVerbContinuation = this.mentionVerbRegex.test(suffix);
        const isInsideParentheses = prefix.trim().endsWith('(') || suffix.trim().startsWith(')');

        if (type === ElementType.EQUATION) {
            if (isCustom && endsWithSeparator && !hasMentionPrefix && !isInsideParentheses) {
                return true;
            }
            const paragraph = fullText.substring(Math.max(0, matchStart - 100), Math.min(fullText.length, matchEnd + 20));
            const isShortLine = !paragraph.includes('\n') || paragraph.split('\n').pop().length < 80;
            return isShortLine && !isInsideParentheses && !hasMentionPrefix;
        }

        if (hasCaptionSeparator && !hasMentionPrefix && !isInsideParentheses) {
            return true;
        }
        if (!hasMentionPrefix && !hasVerbContinuation && !isInsideParentheses) {
            return /^\s+[A-ZÁÉÍÓÚÂÊÔÃÕ]/.test(suffix);
        }
        if (prefix.trim() === '' || prefix.endsWith('\n')) {
            return true;
        }

        return false;
    }

    /**
     * Extrai referências bibliográficas.
     * - Se o utilizador indicar startPage/endPage, analisa exatamente esse intervalo.
     * - Em modo automático (startPage = null), analisa todo o documento (reutilizando a cache de texto),
     *   procura primeiro um cabeçalho de secção (References/Bibliografia) e, se não encontrar,
     *   desempata sequências favorecendo a que está mais perto do fim do PDF.
     *
     * @param {Object} pdfDoc
     * @param {Object} [options] - { pattern, mode, caseSensitive, startPage, endPage }
     */
    async extractBibliography(pdfDoc, options = null) {
        if (!pdfDoc) return [];

        const bibOptions = (options && typeof options === 'object')
            ? (options.bibliography || options)
            : {};

        const totalPages = pdfDoc.numPages;
        const explicitStart = Number.isInteger(bibOptions.startPage) && bibOptions.startPage >= 1
            ? Math.min(bibOptions.startPage, totalPages)
            : null;
        const explicitEnd = Number.isInteger(bibOptions.endPage) && bibOptions.endPage >= 1
            ? Math.min(bibOptions.endPage, totalPages)
            : null;

        const scanStart = explicitStart ?? 1;
        const scanEnd = explicitEnd !== null ? Math.max(scanStart, explicitEnd) : totalPages;

        let fullText = '';
        const textMapping = [];

        for (let i = scanStart; i <= scanEnd; i++) {
            const textContent = await this._getPageTextContent(pdfDoc, i);

            for (const item of textContent.items) {
                if (item.str.trim() === '') {
                    fullText += ' ';
                    continue;
                }
                const fontHeight = Math.abs(item.transform[3]) || Math.abs(item.transform[0]) || 12;
                textMapping.push({
                    index: fullText.length,
                    pageNum: i,
                    x: item.transform[4],
                    y: item.transform[5],
                    w: item.width || 50,
                    h: fontHeight
                });
                fullText += item.str;
                if (item.hasEOL) fullText += '\n';
                else fullText += ' ';
            }
            fullText += '\n\n';
        }

        // Compila padrão personalizado caso exista
        let compiledCustom = null;
        if (bibOptions.pattern && bibOptions.pattern.trim()) {
            const compiled = compileUserPattern(bibOptions.pattern, {
                mode: bibOptions.mode || 'template',
                caseSensitive: Boolean(bibOptions.caseSensitive),
                isBibliography: true
            });
            if (compiled.regex && !compiled.error) {
                compiledCustom = compiled;
            }
        }

        const runExtractionFrom = offset => compiledCustom
            ? this._extractCustomBibliography(fullText, textMapping, scanStart, compiledCustom, offset)
            : this._extractDefaultBibliography(fullText, textMapping, scanStart, offset);

        // Em modo automático (sem página inicial manual), tenta começar no cabeçalho de bibliografia mais tardio
        if (explicitStart === null) {
            const headingOffsets = this._findBibliographyHeadingOffsets(fullText);
            for (let i = headingOffsets.length - 1; i >= 0; i--) {
                const refs = runExtractionFrom(headingOffsets[i]);
                if (refs.length > 0) return refs;
            }
        }

        return runExtractionFrom(0);
    }

    _findBibliographyHeadingOffsets(fullText) {
        const offsets = [];
        const regex = new RegExp(this.biblioHeadingRegex.source, this.biblioHeadingRegex.flags);
        let match;
        while ((match = regex.exec(fullText)) !== null) {
            if (match[0].length === 0) {
                regex.lastIndex++;
                continue;
            }
            offsets.push(match.index + match[0].length);
        }
        return offsets;
    }

    _extractDefaultBibliography(fullText, textMapping, fallbackPage, startOffset = 0) {
        const potentialRefRegex = /(?:\[(\d+)\]|\b(\d+)\.\s)/g;
        potentialRefRegex.lastIndex = startOffset;

        let match;
        const sequences = [];
        let currentSeq = [];
        let expectedNum = 1;
        let refStyle = null;

        while ((match = potentialRefRegex.exec(fullText)) !== null) {
            const num = parseInt(match[1] || match[2], 10);
            const isBracket = match[1] !== undefined;
            const currentStyle = isBracket ? 1 : 2;

            if (num === 1) {
                if (currentSeq.length > 0) sequences.push(currentSeq);
                currentSeq = [{
                    num,
                    style: currentStyle,
                    label: null,
                    index: match.index,
                    length: match[0].length,
                    map: this._findTextMapping(textMapping, match.index)
                }];
                expectedNum = 2;
                refStyle = currentStyle;
                continue;
            }

            if (currentSeq.length > 0 && currentStyle === refStyle) {
                if (num >= expectedNum && num <= expectedNum + 2) {
                    currentSeq.push({
                        num,
                        style: currentStyle,
                        label: null,
                        index: match.index,
                        length: match[0].length,
                        map: this._findTextMapping(textMapping, match.index)
                    });
                    expectedNum = num + 1;
                }
            }
        }
        if (currentSeq.length > 0) sequences.push(currentSeq);

        // Maior sequência vence; em caso de empate, prefere a que está mais perto do fim do documento
        sequences.sort((a, b) => (b.length - a.length) || (b[0].index - a[0].index));
        const bestSequence = sequences[0];

        if (!bestSequence || bestSequence.length < 3) {
            return [];
        }

        return this._assembleBibliographyItems(bestSequence, fullText, fallbackPage);
    }

    _extractCustomBibliography(fullText, textMapping, fallbackPage, compiled, startOffset = 0) {
        const regex = new RegExp(compiled.regex.source, compiled.regex.flags);
        regex.lastIndex = startOffset;

        const matches = [];
        let match;

        while ((match = regex.exec(fullText)) !== null) {
            if (match[0].length === 0) {
                regex.lastIndex++;
                continue;
            }

            const rawGroup = match[1];
            const parsedNum = rawGroup !== undefined && /^\d+$/.test(rawGroup)
                ? parseInt(rawGroup, 10)
                : null;

            matches.push({
                num: parsedNum,
                style: 1,
                label: match[0].trim(),
                index: match.index,
                length: match[0].length,
                map: this._findTextMapping(textMapping, match.index)
            });
        }

        if (matches.length === 0) return [];

        const hasNumericSequence = matches.some(m => m.num !== null);
        let selectedEntries = matches;

        if (hasNumericSequence) {
            const sequences = [];
            let currentSeq = [];
            let expectedNum = 1;

            for (const item of matches) {
                if (item.num === null) continue;
                if (item.num === 1) {
                    if (currentSeq.length > 0) sequences.push(currentSeq);
                    currentSeq = [item];
                    expectedNum = 2;
                    continue;
                }
                if (currentSeq.length > 0 && item.num >= expectedNum && item.num <= expectedNum + 2) {
                    currentSeq.push(item);
                    expectedNum = item.num + 1;
                }
            }
            if (currentSeq.length > 0) sequences.push(currentSeq);

            // Em caso de empate no comprimento, prefere a sequência mais tardia no PDF
            sequences.sort((a, b) => (b.length - a.length) || (b[0].index - a[0].index));
            if (sequences[0] && sequences[0].length >= 2) {
                selectedEntries = sequences[0];
            } else {
                selectedEntries = matches.map((item, idx) => ({
                    ...item,
                    num: item.num ?? (idx + 1)
                }));
            }
        } else {
            selectedEntries = matches.map((item, idx) => ({
                ...item,
                num: idx + 1
            }));
        }

        return this._assembleBibliographyItems(selectedEntries, fullText, fallbackPage);
    }

    _assembleBibliographyItems(entries, fullText, fallbackPage) {
        const bibliography = [];
        for (let i = 0; i < entries.length; i++) {
            const current = entries[i];
            const next = entries[i + 1];

            const startExtract = current.index + current.length;
            const endExtract = next ? next.index : fullText.length;

            let content = fullText.substring(startExtract, endExtract).trim();

            if (!next) {
                const stopMatch = /\n\s*\n|\b(?:Acknowledgments|Agradecimentos|Appendix|Ap[êe]ndice|Annex|Anexo|Supplementary|Author contributions|Data availability)\b/i.exec(content);
                if (stopMatch) {
                    content = content.substring(0, stopMatch.index).trim();
                }
                if (content.length > 500) content = content.substring(0, 500) + '...';
            }

            content = content.replace(/-\s*\n\s*/g, '').replace(/\s+/g, ' ');

            if (content.length > 0) {
                bibliography.push(new BibliographyItem({
                    pageNum: current.map ? current.map.pageNum : fallbackPage,
                    num: current.num,
                    style: current.style,
                    label: current.label,
                    text: content,
                    pdfX: current.map ? current.map.x : null,
                    pdfY: current.map ? current.map.y : null,
                    pdfW: current.map ? current.map.w : 50
                }));
            }
        }

        return bibliography;
    }

    // utils function
    _buildTextWithCoordinates(textContent) {
        let fullText = '';
        const textMapping = [];

        for (const item of textContent.items) {
            if (item.str.trim() === '') {
                fullText += ' ';
                continue;
            }

            const fontHeight = Math.abs(item.transform[3]) || Math.abs(item.transform[0]) || 12;

            textMapping.push({
                index: fullText.length,
                x: item.transform[4],
                y: item.transform[5],
                w: item.width || 40,
                h: fontHeight
            });

            fullText += item.str;
            if (item.hasEOL) fullText += '\n';
            else fullText += ' ';
        }

        return { fullText, textMapping };
    }
}

export const pdfParser = new PdfParser();
