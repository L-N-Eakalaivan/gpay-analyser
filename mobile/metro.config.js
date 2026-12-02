// Metro config for the workspace layout: dependencies are hoisted to the repo
// root and the shared ruleset (`shared/categories.json`) lives outside `mobile/`.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
config.resolver.disableHierarchicalLookup = false;

// Expo promotes the workspace root to Metro's server root (monorepo support), but
// the React Native Android bundler task passes the entry file relative to the app
// folder. Keeping the server root at the app makes `index.ts` resolve during
// `expo export:embed` (the Gradle release build).
config.server = { ...config.server, unstable_serverRoot: projectRoot };

module.exports = config;
