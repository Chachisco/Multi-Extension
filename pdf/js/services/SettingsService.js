import { storageService } from './StorageService.js';

export const GLOBAL_SETTINGS_KEY = 'unipdf_settings';
export const SETTINGS_SCHEMA_VERSION = 1;

/**
 * Defaults globais organizados por namespace/domínio.
 * Para adicionar novas definições no futuro (ex.: search, notes, tools, shortcuts),
 * basta registar a secção aqui — chaves ausentes em dados antigos herdam o default
 * automaticamente, sem necessidade de scripts de migração.
 */
export const DEFAULT_GLOBAL_SETTINGS = Object.freeze({
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    latex: Object.freeze({
        density: 'spacious', // 'spacious' | 'compact'
        insertMode: 'char'   // 'char' (α) | 'cmd' (\alpha)
    }),
    parser: Object.freeze({
        figures: Object.freeze({
            figure:   Object.freeze({ pattern: '', mode: 'template', caseSensitive: false }),
            table:    Object.freeze({ pattern: '', mode: 'template', caseSensitive: false }),
            equation: Object.freeze({ pattern: '', mode: 'template', caseSensitive: false }),
            other:    Object.freeze({ pattern: '', mode: 'template', caseSensitive: false })
        }),
        bibliography: Object.freeze({
            pattern: '',
            mode: 'template',
            caseSensitive: false,
            startPage: null,
            endPage: null
        })
    })
});

function isPlainObject(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
}

/**
 * Faz deep-merge preservando defaults para chaves em falta e mantendo
 * intactos quaisquer namespaces desconhecidos/futuros já guardados.
 */
function deepMergeWithDefaults(defaults, stored) {
    if (!isPlainObject(defaults)) {
        return stored !== undefined ? stored : defaults;
    }

    const result = {};
    const source = isPlainObject(stored) ? stored : {};

    for (const key of Object.keys(defaults)) {
        if (Object.hasOwn(source, key) && source[key] !== undefined) {
            result[key] = isPlainObject(defaults[key]) && isPlainObject(source[key])
                ? deepMergeWithDefaults(defaults[key], source[key])
                : structuredClone(source[key]);
        } else {
            result[key] = structuredClone(defaults[key]);
        }
    }

    // Preserva namespaces/chaves extra (ex.: futuras secções como search, shortcuts, etc.)
    for (const key of Object.keys(source)) {
        if (!Object.hasOwn(result, key)) {
            result[key] = structuredClone(source[key]);
        }
    }

    return result;
}

/**
 * Serviço unificado de definições (Global em `unipdf_settings` e por documento em `${docId}_settings`).
 * Organizado por namespaces para permitir crescimento modular e exportação/importação única
 * sem exigir migrações de esquema.
 */
export class SettingsService extends EventTarget {
    constructor(storage = storageService) {
        super();
        this.storage = storage;
        this._globalRawCache = undefined;
        this._initCrossTabSync();
    }

    docKey(documentId) {
        return `${documentId}_settings`;
    }

    _initCrossTabSync() {
        const storageApi = typeof browser !== 'undefined' && browser.storage?.onChanged
            ? browser.storage
            : (typeof chrome !== 'undefined' && chrome.storage?.onChanged ? chrome.storage : null);

        if (!storageApi?.onChanged) return;

        storageApi.onChanged.addListener((changes, areaName) => {
            if (areaName !== 'local') return;

            if (Object.hasOwn(changes, GLOBAL_SETTINGS_KEY)) {
                this._globalRawCache = changes[GLOBAL_SETTINGS_KEY].newValue || null;
                this._emitChange({ scope: 'global', namespace: null, external: true });
            }

            for (const key of Object.keys(changes)) {
                if (key !== GLOBAL_SETTINGS_KEY && key.endsWith('_settings')) {
                    const documentId = key.slice(0, -'_settings'.length);
                    this._emitChange({ scope: 'document', documentId, namespace: null, external: true });
                }
            }
        });
    }

    async _readGlobalRaw() {
        if (this._globalRawCache !== undefined) {
            return this._globalRawCache ? structuredClone(this._globalRawCache) : {};
        }
        const raw = await this.storage.adapter.get(GLOBAL_SETTINGS_KEY);
        this._globalRawCache = isPlainObject(raw) ? raw : null;
        return this._globalRawCache ? structuredClone(this._globalRawCache) : {};
    }

    /**
     * Devolve o valor bruto (esparso) guardado num namespace global, sem preencher defaults.
     */
    async getGlobalNamespaceRaw(namespace) {
        const raw = await this._readGlobalRaw();
        return raw[namespace] !== undefined ? structuredClone(raw[namespace]) : null;
    }

    /**
     * Devolve as definições globais normalizadas sobre os defaults
     * (ou apenas um namespace específico, ex.: 'latex', 'parser').
     */
    async getGlobal(namespace = null) {
        const raw = await this._readGlobalRaw();
        const merged = deepMergeWithDefaults(DEFAULT_GLOBAL_SETTINGS, raw);
        merged.schemaVersion = SETTINGS_SCHEMA_VERSION;
        return namespace ? structuredClone(merged[namespace]) : merged;
    }

    /**
     * Atualiza parcialmente um namespace global (ex.: updateGlobalNamespace('latex', { density: 'compact' }))
     * sem afetar os restantes namespaces guardados.
     */
    async updateGlobalNamespace(namespace, partial) {
        const raw = await this._readGlobalRaw();
        const defaultNs = DEFAULT_GLOBAL_SETTINGS[namespace];
        const currentNs = isPlainObject(defaultNs)
            ? deepMergeWithDefaults(defaultNs, raw[namespace])
            : (isPlainObject(raw[namespace]) ? raw[namespace] : {});

        const nextNs = isPlainObject(partial)
            ? { ...currentNs, ...partial }
            : partial;

        const nextRaw = {
            schemaVersion: SETTINGS_SCHEMA_VERSION,
            ...raw,
            [namespace]: nextNs
        };

        this._globalRawCache = nextRaw;
        await this.storage.adapter.set(GLOBAL_SETTINGS_KEY, nextRaw);
        this._emitChange({ scope: 'global', namespace, value: structuredClone(nextNs) });
        return structuredClone(nextNs);
    }

    /**
     * Substitui (ou remove, se value === null) um namespace inteiro nas definições globais.
     */
    async replaceGlobalNamespace(namespace, value) {
        const raw = await this._readGlobalRaw();
        const nextRaw = {
            schemaVersion: SETTINGS_SCHEMA_VERSION,
            ...raw
        };

        if (value === null || value === undefined || (isPlainObject(value) && Object.keys(value).length === 0)) {
            delete nextRaw[namespace];
        } else {
            nextRaw[namespace] = structuredClone(value);
        }

        const remainingNamespaces = Object.keys(nextRaw).filter(k => k !== 'schemaVersion');
        if (remainingNamespaces.length === 0) {
            this._globalRawCache = null;
            await this.storage.adapter.remove(GLOBAL_SETTINGS_KEY);
        } else {
            this._globalRawCache = nextRaw;
            await this.storage.adapter.set(GLOBAL_SETTINGS_KEY, nextRaw);
        }

        const effective = await this.getGlobal(namespace);
        this._emitChange({ scope: 'global', namespace, value: effective });
        return effective;
    }

    /**
     * Lê os overrides esparsos guardados para um documento específico (`${docId}_settings`).
     */
    async getDocumentRaw(documentId) {
        if (!documentId) return {};
        const raw = await this.storage.adapter.get(this.docKey(documentId));
        return isPlainObject(raw) ? structuredClone(raw) : {};
    }

    async getDocumentNamespace(documentId, namespace) {
        const raw = await this.getDocumentRaw(documentId);
        return raw[namespace] !== undefined ? structuredClone(raw[namespace]) : null;
    }

    /**
     * Guarda ou limpa um namespace nas definições do documento (`${docId}_settings`),
     * preservando quaisquer outros namespaces associados a esse documento.
     */
    async setDocumentNamespace(documentId, namespace, value) {
        if (!documentId) return null;

        const key = this.docKey(documentId);
        const raw = await this.getDocumentRaw(documentId);
        const nextRaw = {
            schemaVersion: SETTINGS_SCHEMA_VERSION,
            ...raw
        };

        if (value === null || value === undefined || (isPlainObject(value) && Object.keys(value).length === 0)) {
            delete nextRaw[namespace];
        } else {
            nextRaw[namespace] = structuredClone(value);
        }

        const remainingNamespaces = Object.keys(nextRaw).filter(k => k !== 'schemaVersion');
        if (remainingNamespaces.length === 0) {
            await this.storage.adapter.remove(key);
        } else {
            await this.storage.adapter.set(key, nextRaw);
        }

        this._emitChange({ scope: 'document', documentId, namespace, value: nextRaw[namespace] ?? null });
        return nextRaw[namespace] ?? null;
    }

    /**
     * Exporta/Importa o bloco único global (pronto para futura options.html).
     */
    async exportGlobalSettings() {
        return this.getGlobal();
    }

    async importGlobalSettings(data) {
        if (!isPlainObject(data)) {
            throw new Error('Formato de definições inválido.');
        }
        const merged = deepMergeWithDefaults(DEFAULT_GLOBAL_SETTINGS, data);
        merged.schemaVersion = SETTINGS_SCHEMA_VERSION;
        this._globalRawCache = merged;
        await this.storage.adapter.set(GLOBAL_SETTINGS_KEY, merged);
        this._emitChange({ scope: 'global', namespace: null, value: merged });
        return merged;
    }

    _emitChange(detail) {
        this.dispatchEvent(new CustomEvent('settings-changed', { detail }));
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('settings-changed', { detail }));
        }
    }
}

export const settingsService = new SettingsService();
