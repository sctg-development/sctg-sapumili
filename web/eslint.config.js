// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig([
  // Generated or third-party files are not ours to fix.
  globalIgnores(['dist', 'public', 'vendor']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked, reactHooks.configs.flat['recommended-latest']],
    languageOptions: {
      // Rules that use types catch forgotten promises, frequent in this code.
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
])
