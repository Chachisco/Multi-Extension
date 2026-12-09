import { LATEX_SYMBOLS } from './symbols.js';
import { logger } from '../services/LoggerService.js';

const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SORTED_SYMBOLS = LATEX_SYMBOLS
    .flatMap(s => [s.cmd, ...(s.cmd_alt || [])].map(cmd => ({ cmd, char: s.char })))
    .sort((a, b) => b.cmd.length - a.cmd.length)
    .map(({ cmd, char }) => {
        const escaped = escapeRegExp(escapeHtml(cmd));
        const needsLetterBoundary = /[a-zA-Z]$/.test(cmd);
        return {
            cmd,
            regex: new RegExp(needsLetterBoundary ? `${escaped}(?![a-zA-Z])` : escaped, 'g'),
            char
        };
    });

export function parseRichText(str) {
    if (!str) return '';

    let text = str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // code blocks
    const codeBlocks = [];
    text = text.replace(/`([^`]+)`/g, (_, code) => {
        const id = `@@CODE${codeBlocks.length}@@`;
        const safeCode = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        codeBlocks.push(`<code style="background: rgba(0,0,0,0.08); padding: 2px 4px; border-radius: 3px; font-family: monospace; font-size: 11.5px; color: #b9770e; word-break: break-all;">${safeCode}</code>`);
        return id;
    });

    // links
    const urlBlocks = [];
    const urlRegex = /(https?:\/\/[^\s<]+)/g;
    text = text.replace(urlRegex, (url) => {
        const id = `@@URL${urlBlocks.length}@@`;
        urlBlocks.push(`<a href="${url}" target="_blank" rel="noopener noreferrer" style="color: #0376db; text-decoration: underline; word-break: break-all;">${url}</a>`);
        return id;
    });

    let html = text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    // Símbolos LaTeX (\alpha, \sum, \->, etc.) — antes dos atalhos simples para não deixar '\' soltos
    SORTED_SYMBOLS.forEach(({ cmd, regex, char }) => {
        let count = 0;
        html = html.replace(regex, () => {
            count++;
            return char;
        });

        if (count > 0) {
            logger.info(`Found symbol code: ${cmd} (${count}x); Replaced by: ${char}`, '', true);
        }
    });

    // Arrows and logic (atalhos sem barra)
    html = html.replace(/&lt;=&gt;/g, '⇔')
               .replace(/=&gt;/g, '⇒')
               .replace(/&lt;-&gt;/g, '↔')
               .replace(/&lt;-/g, '←')
               .replace(/-&gt;/g, '→')
               .replace(/&gt;=/g, '≥')
               .replace(/&lt;=/g, '≤')
               .replace(/!=/g, '≠')
               .replace(/~=/g, '≈')
               .replace(/\\\+-/g, '±');

    // Markdown Basic
    html = html.replace(/__(?!\s)(.*?)(?<!\s)__/g, '<u>$1</u>');
    html = html.replace(/\*\*(?!\s)(.*?)(?<!\s)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(?!\s)(.*?)(?<!\s)\*/g, '<em>$1</em>');
    html = html.replace(/==(?!\s)(.*?)(?<!\s)==/g, '<mark style="background: rgba(255, 215, 64, 0.6); padding: 0 3px; border-radius: 2px;">$1</mark>');
    html = html.replace(/\[ \]/g, '<input type="checkbox" disabled style="margin: 0 4px 0 0; vertical-align: middle;">');
    html = html.replace(/\[[xX]\]/g, '<input type="checkbox" checked disabled style="margin: 0 4px 0 0; vertical-align: middle;">');

    const base = '((?:<\\/(?:sub|sup)>)|[a-zA-Z0-9α-ωΑ-Ω∑∏∫∬∮ℝℕℤℚℂ∂∇)\\]])';

    // LaTeX normal with {}: x_{i,t} ou a^{fk}_{nk}
    html = html.replace(new RegExp(base + '_\\{([^\\}]+)\\}', 'g'), '$1<sub>$2</sub>');
    html = html.replace(new RegExp(base + '\\^\\{([^\\}]+)\\}', 'g'), '$1<sup>$2</sup>');

    // Simple formatting: x_2 ou x^2
    html = html.replace(new RegExp(base + '_([a-zA-Z0-9]+)', 'g'), '$1<sub>$2</sub>');
    html = html.replace(new RegExp(base + '\\^([a-zA-Z0-9]+)', 'g'), '$1<sup>$2</sup>');

    // 9. Quebras de Linha
    html = html.replace(/\n/g, '<br>');

    codeBlocks.forEach((codeHtml, i) => {
        html = html.replaceAll(`@@CODE${i}@@`, codeHtml);
    });
    urlBlocks.forEach((urlHtml, i) => {
        html = html.replaceAll(`@@URL${i}@@`, urlHtml);
    });

    return html;
}