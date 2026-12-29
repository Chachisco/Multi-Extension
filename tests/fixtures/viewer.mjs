import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..', '..');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.pdf': 'application/pdf',
    '.svg': 'image/svg+xml',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.bcmap': 'application/octet-stream'
};

const ptMessages = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, '_locales', 'pt', 'messages.json'), 'utf8')
);

/**
 * Playwright fixture que serve a extensão localmente via context.route('http://localhost/**'),
 * sem precisar de servidor HTTP externo, com mock persistente de chrome.storage.local (via localStorage)
 * e recolha automática de erros de página, consola e pedidos 404.
 */
export const test = base.extend({
    viewer: async ({ context, page }, use) => {
        const loadedUrls = [];
        const failedUrls = [];
        const consoleErrors = [];
        const pageErrors = [];

        await context.route('http://localhost/**', (route) => {
            const url = new URL(route.request().url());
            const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
            const filePath = path.resolve(ROOT_DIR, relPath);

            if (!filePath.startsWith(ROOT_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
                failedUrls.push(relPath);
                return route.fulfill({ status: 404, body: 'Not found' });
            }

            loadedUrls.push(relPath);
            const ext = path.extname(filePath).toLowerCase();
            return route.fulfill({
                status: 200,
                contentType: MIME_TYPES[ext] || 'application/octet-stream',
                body: fs.readFileSync(filePath)
            });
        });

        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });

        // Mock de window.chrome persistente entre page.reload() usando localStorage
        await page.addInitScript((messages) => {
            const STORAGE_KEY = '__unipdf_test_chrome_storage__';
            const readAll = () => {
                try {
                    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
                } catch {
                    return {};
                }
            };
            const writeAll = (data) => {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            };

            const changeListeners = [];
            const notifyChanges = (changes) => {
                if (!Object.keys(changes).length) return;
                changeListeners.forEach((fn) => {
                    try { fn(changes, 'local'); } catch {}
                });
            };

            window.chrome = {
                runtime: {
                    getURL: (p) => `http://localhost/${String(p || '').replace(/^\/+/, '')}`,
                    lastError: null,
                    sendMessage: () => {},
                    onMessage: { addListener: () => {} }
                },
                i18n: {
                    getMessage: (key, subs) => {
                        const entry = messages[key];
                        if (!entry?.message) return '';
                        let msg = entry.message;
                        if (subs !== undefined) {
                            const arr = Array.isArray(subs) ? subs : [subs];
                            arr.forEach((val, idx) => {
                                msg = msg.replace(new RegExp(`\\$${idx + 1}`, 'g'), String(val));
                            });
                        }
                        return msg;
                    }
                },
                storage: {
                    local: {
                        get: (keys, cb) => {
                            const all = readAll();
                            const res = {};
                            if (keys === null || keys === undefined) {
                                Object.assign(res, all);
                            } else if (typeof keys === 'string') {
                                if (keys in all) res[keys] = all[keys];
                            } else if (Array.isArray(keys)) {
                                keys.forEach((k) => { if (k in all) res[k] = all[k]; });
                            } else if (typeof keys === 'object') {
                                Object.keys(keys).forEach((k) => {
                                    res[k] = k in all ? all[k] : keys[k];
                                });
                            }
                            if (typeof cb === 'function') cb(res);
                            return Promise.resolve(res);
                        },
                        set: (obj, cb) => {
                            const all = readAll();
                            const changes = {};
                            for (const [k, v] of Object.entries(obj || {})) {
                                changes[k] = { oldValue: all[k], newValue: v };
                                all[k] = v;
                            }
                            writeAll(all);
                            notifyChanges(changes);
                            if (typeof cb === 'function') cb();
                            return Promise.resolve();
                        },
                        remove: (keys, cb) => {
                            const all = readAll();
                            const list = Array.isArray(keys) ? keys : [keys];
                            const changes = {};
                            for (const k of list) {
                                if (k in all) {
                                    changes[k] = { oldValue: all[k], newValue: undefined };
                                    delete all[k];
                                }
                            }
                            writeAll(all);
                            notifyChanges(changes);
                            if (typeof cb === 'function') cb();
                            return Promise.resolve();
                        },
                        clear: (cb) => {
                            writeAll({});
                            if (typeof cb === 'function') cb();
                            return Promise.resolve();
                        }
                    },
                    onChanged: {
                        addListener: (fn) => changeListeners.push(fn),
                        removeListener: (fn) => {
                            const i = changeListeners.indexOf(fn);
                            if (i !== -1) changeListeners.splice(i, 1);
                        }
                    }
                }
            };
        }, ptMessages);

        const api = {
            page,
            loadedUrls,
            failedUrls,
            consoleErrors,
            pageErrors,

            async open(pdfRelPath = 'tests/assets/dummy.pdf', filename = 'dummy.pdf') {
                const pdfUrl = `http://localhost/${pdfRelPath.replace(/^\/+/, '')}`;
                await page.goto(
                    `http://localhost/pdf/viewer.html?file=${encodeURIComponent(pdfUrl)}&name=${encodeURIComponent(filename)}`,
                    { waitUntil: 'networkidle' }
                );
                await page.waitForSelector('#page-wrapper-1[data-rendered="true"]', { timeout: 15_000 });
            },

            async openSidebar(targetTab = null) {
                const isClosed = await page.locator('#pdf-sidebar').evaluate((el) => el.classList.contains('closed'));
                if (isClosed) {
                    await page.click('#btn-toggle-sidebar');
                    await expect(page.locator('#pdf-sidebar')).not.toHaveClass(/closed/);
                }
                if (targetTab) {
                    await page.click('#btn-sidebar-dropdown');
                    await page.click(`#sidebar-dropdown-menu [data-target="${targetTab}"]`);
                }
            },

            async readStorage() {
                return page.evaluate(() => chrome.storage.local.get(null));
            },

            async seedStorage(data) {
                return page.evaluate((payload) => chrome.storage.local.set(payload), data);
            },

            assertNoErrors() {
                expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
                expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
                expect(failedUrls, `404 URLs: ${failedUrls.join(', ')}`).toEqual([]);
            }
        };

        await use(api);
    }
});

export { expect };
