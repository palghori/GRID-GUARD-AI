#!/usr/bin/env node
/**
 * Generates a CycloneDX 1.5 Software Bill of Materials (docs/sbom.cdx.json)
 * directly from backend/package.json, frontend/package.json, and ml-service/requirements.txt.
 * Zero external dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

const components = [];

function addPkgDeps(relPath, ecosystem, scope) {
  const fullPath = path.join(repoRoot, relPath);
  if (!fs.existsSync(fullPath)) return;
  const pkg = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const groups = [
    ['required', pkg.dependencies || {}],
    ['optional', pkg.devDependencies || {}],
  ];
  for (const [depScope, deps] of groups) {
    for (const [name, version] of Object.entries(deps)) {
      const cleanVer = String(version).replace(/^[\^~>=< ]+/, '');
      components.push({
        type: 'library',
        name,
        version: cleanVer,
        scope: depScope,
        purl: `pkg:${ecosystem}/${encodeURIComponent(name)}@${cleanVer}`,
        properties: [{ name: 'gridguard:component', value: scope }],
      });
    }
  }
}

addPkgDeps('backend/package.json', 'npm', 'backend');
addPkgDeps('frontend/package.json', 'npm', 'frontend');

const reqPath = path.join(repoRoot, 'ml-service/requirements.txt');
if (fs.existsSync(reqPath)) {
  const lines = fs.readFileSync(reqPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;
    const match = line.match(/^([A-Za-z0-9_.-]+)\s*(?:==|>=|~=)?\s*([A-Za-z0-9_.-]*)/);
    if (!match) continue;
    const [, name, version] = match;
    components.push({
      type: 'library',
      name,
      version: version || 'unpinned',
      scope: 'required',
      purl: `pkg:pypi/${name.toLowerCase()}${version ? `@${version}` : ''}`,
      properties: [{ name: 'gridguard:component', value: 'ml-service' }],
    });
  }
}

const sbom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: `urn:uuid:${crypto.randomUUID()}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    component: {
      type: 'application',
      name: 'gridguard-ai',
      version: '0.1.0',
    },
  },
  components,
};

const outPath = path.join(repoRoot, 'docs/sbom.cdx.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(sbom, null, 2) + '\n', 'utf8');
console.log(`[SBOM] Wrote ${components.length} components to ${path.relative(repoRoot, outPath)}`);
