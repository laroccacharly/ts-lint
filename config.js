// oxlint config enabling every ts-lint rule and the Effect rules; consumers add it to `extends`.
// Plain JS: Node does not strip types under node_modules.
// The effecttsgo plugin exists only in the patched oxlint: run it with the `ts-lint` bin.

import { recommended } from "@effect/tsgo/oxlint-presets"

// Consumers type their own oxlint.config.ts with it, without depending on oxlint.
export { defineConfig } from "oxlint"

// @effect/tsgo rules outside its `recommended` preset, from its style, effect-native and antipattern presets.
// Left out: prefer-effect-array, prefer-effect-string and prefer-effect-record (they replace every native
// `.map`, `.slice` and `Object.entries` for no change in behavior), missing-pipeable-signature (a dual API
// for every exported function is for libraries), new-schema-class (`new` is how Effect's docs build errors,
// and `yield* new X()` reads as one step), prefer-namespace-import (it contradicts prefer-barrel-import) and
// schema-sync (outside Effect code, such as a module constant or a pure view, a sync decode is the only kind;
// recommended's schema-sync-in-effect already covers Effect code).
const effectRules = [
  // Effect services instead of globals and Node builtins.
  "async-function",
  "crypto-random-uuid",
  "crypto-random-uuid-in-effect",
  "extends-native-error",
  "global-console",
  "global-console-in-effect",
  "global-date",
  "global-date-in-effect",
  "global-fetch",
  "global-fetch-in-effect",
  "global-json",
  "global-json-in-effect",
  "global-random",
  "global-random-in-effect",
  "global-timers",
  "global-timers-in-effect",
  "new-promise",
  "node-builtin-import",
  "process-env",
  "process-env-in-effect",
  // One way to write each construct.
  "deterministic-keys",
  "effect-do-notation",
  "map-map-error-to-map-both",
  "missed-pipeable-opportunity",
  "nested-effect-gen-yield",
  "prefer-barrel-import",
  "prefer-schema-tagged-error",
  "prefer-schema-type-property",
  "provide-merge-all-to-array",
  "schema-union-of-literals",
  "service-not-as-class",
  "strict-boolean-expressions",
  "type-union-to-schema-union",
  "unnecessary-arrow-block",
  "yield-in-call-argument",
  // Antipatterns.
  "any-unknown-in-error-context",
  "effect-try-without-catch",
  "instance-of-schema",
  "missing-effect-service-dependency",
  "strict-effect-provide",
  "unsafe-effect-type-assertion",
]

export default {
  // oxlint's defaults, plus import for import/no-duplicates and the type-aware Effect rules.
  plugins: ["typescript", "unicorn", "oxc", "import", "effecttsgo"],
  jsPlugins: ["ts-lint"],
  options: { typeAware: true },
  rules: {
    ...recommended.rules,
    ...Object.fromEntries(effectRules.map((rule) => [`effecttsgo/${rule}`, "warn"])),
    // Flags every effect/http, effect/cli and effect/sql import on Effect 4.
    "effecttsgo/unstable-api-usage": "off",
    // Never fires under oxlint; ts-lint/prefer-effect-fn covers it.
    "effecttsgo/effect-fn-opportunity": "off",
    "ts-lint/effect-fn-return-type": "error",
    "ts-lint/effect-fn-name": "error",
    "ts-lint/prefer-effect-fn": "error",
    "ts-lint/no-effect-suspend": "warn",
    "ts-lint/no-new-error": "error",
    "ts-lint/prefer-pipe": "warn",
    "ts-lint/no-undefined": "error",
    "ts-lint/no-try-promise": "warn",
    "ts-lint/no-unknown": "warn",
    "ts-lint/no-ternary": "warn",
    "ts-lint/no-tag-compare": "error",
    "ts-lint/no-run-promise": "warn",
    "ts-lint/bun-serve-idle-timeout": "warn",
    "typescript/no-deprecated": "warn",
    "import/no-duplicates": "error",
    "max-depth": ["error", { max: 2 }],
  },
  overrides: [
    {
      // Each Promise library is wrapped once, in an adapter service; the rest of the code uses the service.
      files: ["**/adapters/**"],
      rules: { "ts-lint/no-try-promise": "off" },
    },
    {
      // The one place for named errors.
      files: ["**/errors.ts"],
      rules: { "ts-lint/no-new-error": "off" },
    },
    {
      // The single source of truth for paths: fixed locations, read from the environment once at startup.
      files: ["**/paths.ts"],
      rules: { "effecttsgo/node-builtin-import": "off", "effecttsgo/process-env": "off" },
    },
    {
      // Tests run the Effects they check, provide their layers, read Promise-based fixtures directly, and their fake
      // servers answer at once. Their helpers are no contract, so their Effect.fn types are left to inference.
      files: ["**/test/**", "**/tests/**", "**/e2e/**", "**/*.test.ts", "**/*.test.tsx", "**/*.e2e.ts"],
      rules: {
        "ts-lint/no-run-promise": "off",
        "ts-lint/no-try-promise": "off",
        "ts-lint/effect-fn-return-type": "off",
        "ts-lint/bun-serve-idle-timeout": "off",
        "ts-lint/no-new-error": "off",
        "effecttsgo/strict-effect-provide": "off",
      },
    },
  ],
}
