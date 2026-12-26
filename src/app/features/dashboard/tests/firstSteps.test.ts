import { describe, expect, test } from "bun:test";
import { firstSteps } from "../firstSteps";

const real = (n: number) => Array.from({ length: n }, () => ({ isExample: false }));

describe("premières étapes", () => {
  test("un trade d'exemple ne coche pas « noter un trade »", () => {
    expect(firstSteps([{ isExample: true }], false, false)).toEqual([
      { id: "trade", done: false },
      { id: "goal", done: false },
      { id: "checklist", done: false },
    ]);
    expect(firstSteps(real(1), false, false)?.[0].done).toBe(true);
  });

  test("s'efface une fois tout fait, ou après dix vrais trades", () => {
    expect(firstSteps(real(1), true, true)).toBeNull();
    expect(firstSteps(real(9), false, true)).not.toBeNull();
    expect(firstSteps(real(10), false, false)).toBeNull();
  });
});
