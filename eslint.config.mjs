import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// FSD import boundaries — cross-slice imports must go through the slice's
// `index` barrel, never reach into the slice, whatever its folders are called.
const fsdPatterns = ["entities", "features", "widgets"].map((layer) => ({
  group: [`@/${layer}/*/*`],
  message: `Import from the slice root (@/${layer}/<x>).`,
}));

// Locale-aware navigation only: Next's own Link/router know nothing about the
// locale prefix or `pathnames` (/about → /ru/o-nas).
const i18nNavigationPaths = [
  {
    name: "next/link",
    message: "Use Link from @/shared/ui/Link (locale prefix + localized pathnames).",
  },
  {
    name: "next/navigation",
    importNames: ["useRouter", "usePathname", "redirect", "permanentRedirect"],
    message: "Import it from @/shared/i18n/navigation (locale-aware).",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // HTML report of Playwright: its trace viewer is minified JS.
    "playwright-report/**",
  ]),
  {
    rules: {
      "no-restricted-imports": ["error", {
        paths: i18nNavigationPaths,
        patterns: fsdPatterns,
      }],
    },
  },
]);

export default eslintConfig;
