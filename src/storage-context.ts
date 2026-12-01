// Keep the original keys for existing tenants. Both entries may share one HTTPS origin.
export const isDemo = typeof document !== 'undefined' && document.documentElement.dataset.archive === 'demo';
export const storagePrefix = isDemo ? 'jujian.demo.' : 'jujian.';
export const databaseName = isDemo ? 'jujian-viewing-demo' : 'jujian-viewing';
