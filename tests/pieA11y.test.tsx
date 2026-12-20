import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Cell, Pie, PieChart } from "recharts";

/**
 * Un secteur de camembert Recharts est rendu en `<path role="img">` : sans
 * nom, axe le signale (`svg-img-alt`, constat du lot 0) et un lecteur d'écran
 * n'annonce rien. Le nom passe par `aria-label` sur chaque `Cell`.
 *
 * Le camembert « Win / Loss » d'Analytics est devenu un donut en dithering
 * (canvas + liste lisible) : il n'y a plus de `Pie` dans l'application, mais
 * la règle reste pour tout `Pie` qui reviendrait.
 */
function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "tests" || entry === "node_modules") continue;
      out.push(...tsxFiles(full));
    } else if (entry.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("camembert accessible", () => {
  it("l'aria-label d'un Cell atteint le secteur rendu", () => {
    const data = [
      { name: "Win", value: 3 },
      { name: "Loss", value: 2 },
    ];
    const html = renderToStaticMarkup(
      <PieChart width={200} height={200}>
        <Pie data={data} dataKey="value" isAnimationActive={false}>
          {data.map((e, i) => (
            <Cell key={i} aria-label={`${e.name} : ${e.value}`} fill="#000" />
          ))}
        </Pie>
      </PieChart>,
    );
    const sectors = html.match(/<path[^>]*role="img"[^>]*>/g) ?? [];
    expect(sectors.length).toBe(2);
    expect(sectors.map((s) => /aria-label="([^"]*)"/.exec(s)?.[1])).toEqual([
      "Win : 3",
      "Loss : 2",
    ]);
  });

  it("chaque Cell d'un Pie de l'app porte un aria-label", () => {
    const app = resolve(import.meta.dir, "../src/app");
    for (const file of tsxFiles(app)) {
      const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      if (!/<Pie[\s>]/.test(src)) continue;
      const pie = src.slice(src.indexOf("<Pie"), src.indexOf("</Pie>"));
      expect(pie, file).toContain("<Cell");
      expect(pie, file).toContain("aria-label=");
    }
  });
});
