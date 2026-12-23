// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Content security policy: what the browser accepts to run and to contact. */
import type { Plugin } from 'vite'

/**
 * Rules of the policy.
 *
 * The aim is that a script hidden in a document or in a dependency can neither run nor
 * send the key elsewhere. Everything that is not listed is refused.
 */
export const POLICY: Record<string, string[]> = {
  'default-src': ["'none'"],
  // No inline script and no `eval`: only the files of the site can run.
  'script-src': ["'self'"],
  // The editor and the CAD viewer create their styles while running. A style cannot read
  // the key, which stays in the memory of the scripts.
  'style-src': ["'self'", "'unsafe-inline'"],
  // `data:` and `blob:` are contents already in the page, not addresses to contact.
  'img-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'", 'data:'],
  // The most important line: no other server can receive anything, except the AI services
  // chosen in `portal.yaml`, which `cspPlugin` adds.
  'connect-src': ["'self'"],
  'worker-src': ["'self'", 'blob:'],
  // The CAD viewer is a page of the site; a PDF is a `blob:` shown by the browser.
  'frame-src': ["'self'", 'blob:'],
  // Would let an injected tag change where the scripts of the page come from.
  'base-uri': ["'none'"],
  // Forms are handled by the page: none may send the key by itself.
  'form-action': ["'none'"],
}

/** Writes the policy as expected by browsers. */
export function formatPolicy(policy: Record<string, string[]>): string {
  return Object.entries(policy).map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ')
}

/**
 * Gives the policy of one page.
 *
 * @param path - Address of the page. Only the main one talks to an AI service: the frame of
 *   the CAD viewer, full of code by others, never does.
 * @param aiUrls - Addresses of the AI services, without a final slash.
 */
export function pagePolicy(path: string, aiUrls: string[]): Record<string, string[]> {
  if (!path.endsWith('index.html')) return POLICY
  // The final slash means "everything in this folder" in the language of the policy.
  return { ...POLICY, 'connect-src': [...POLICY['connect-src'], ...aiUrls.map((url) => `${url}/`)] }
}

/**
 * Vite plugin adding the policy to every page.
 *
 * It is written in the page rather than sent as a header, because some hosts, such as
 * GitHub Pages, cannot send headers. Only for the build: the development server needs
 * inline scripts to update the page while files are edited.
 *
 * @param aiUrls - Addresses of the AI services. Each is limited to its own folder: another
 *   page of the same server stays refused.
 */
export function cspPlugin(aiUrls: string[]): Plugin {
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: (_html, { path }) => [{
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: formatPolicy(pagePolicy(path, aiUrls)) },
      // First in the page: what comes before it would not be covered.
      injectTo: 'head-prepend',
    }],
  }
}
