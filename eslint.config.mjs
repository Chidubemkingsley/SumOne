import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "node_modules/**",
    "scripts/**",
    "Prediction Market Concept.html",
    "Prediction Market Concept-actual-dashborad.html",
  ]),
  {
    rules: {
      // This app intentionally initializes browser-only state (localStorage
      // burner/activity) and starts async feeds after mount, which is the
      // hydration-safe pattern. The React 19 rule flags those mount effects
      // even when the update happens inside an async callback.
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);
