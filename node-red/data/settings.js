// Node-RED settings for the watch server. Everything not listed uses Node-RED defaults.
module.exports = {
  flowFile: 'flows.json',
  credentialSecret: false, // no secrets in flows; they live in .env
  uiPort: 1880,
  // Windows mode listens only on this PC; Docker leaves it open inside the container.
  uiHost: process.env.NODE_RED_HOST || undefined,
  // Only the store extension may call /ext from another site (v0.7.63); nothing else is opened.
  httpNodeCors: require('./lib/extapi').extCors,
  // The flows call this code: global.get('watch').jobs.collectAll() etc.
  functionGlobalContext: {
    watch: require('./lib'),
  },
  logging: { console: { level: 'info', metrics: false, audit: false } },
  editorTheme: { projects: { enabled: false } },
};
