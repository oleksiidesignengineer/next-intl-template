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

// Text for people comes from messages/*.json. Not seen by the rule: strings
// inside {…}, for example {ok ? "Yes" : "No"}.
const literalText = "Text for people goes through next-intl: t('key') from messages/*.json.";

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
  {
    files: ["src/**/*.tsx"],
    // No locale there, so the page is in English.
    ignores: ["src/app/not-found.tsx"],
    rules: {
      "no-restricted-syntax": ["error",
        { selector: "JSXText[value=/\\p{L}/u]", message: literalText },
        {
          selector: "JSXAttribute[name.name=/^(aria-label|alt|placeholder|title)$/] > Literal[value=/\\p{L}/u]",
          message: literalText,
        },
      ],
    },
  },
]);

export default eslintConfig;
