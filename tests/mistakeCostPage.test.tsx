import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import MistakeCostPage from "../src/app/public/mistake-cost/MistakeCostPage";
import { COPY } from "../src/app/public/mistake-cost/content";

const DIR = `${import.meta.dir}/../src/app/public/mistake-cost`;

describe("l'outil public « combien tes erreurs t'ont coûté »", () => {
  test("chaque langue est servie par le serveur à son adresse", () => {
    const text = (html: string) => html.replace(/&#x27;/g, "'");
    expect(text(renderToString(<MistakeCostPage lang="fr" />))).toContain(COPY.fr.h1);
    expect(text(renderToString(<MistakeCostPage lang="en" />))).toContain(COPY.en.h1);
  });

  test("le fichier du visiteur ne part jamais : aucun appel réseau dans l'outil", () => {
    const files = [
      ...readdirSync(DIR).map((f) => `${DIR}/${f}`),
      `${import.meta.dir}/../src/domain/mistakeCost.ts`,
      `${import.meta.dir}/../src/app/features/journal/csvDates.ts`,
      `${import.meta.dir}/../src/app/features/journal/csvImport.ts`,
      `${import.meta.dir}/../src/app/features/journal/importRescue.ts`,
      `${import.meta.dir}/../src/app/features/journal/metatraderReport.ts`,
      `${import.meta.dir}/../src/app/utils/shareImage.ts`,
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const call of [
        /\bfetch\(/,
        /XMLHttpRequest/,
        /sendBeacon/,
        /WebSocket/,
        /createServerFn/,
        /from "@\/(backend|integrations)/,
        /localStorage/,
      ])
        expect(call.test(source), `${file} ${call}`).toBe(false);
    }
  });

  test("les textes ne nomment aucune émotion comme un fait", () => {
    for (const c of Object.values(COPY)) {
      const names = Object.values(c.patterns)
        .map((p) => `${p.name} ${p.rule}`)
        .join(" ");
      expect(/revenge|tilt|fomo|vengeance|peur|greed|fear|émotion/i.test(names)).toBe(false);
    }
  });
});
