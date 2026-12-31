import { afterEach, describe, expect, test } from "bun:test";
import {
  AUTO_MODEL_KEY,
  FREE_MODELS,
  defaultJarvisModelKey,
  listJarvisModels,
  parseFreeModelKey,
} from "../src/modules/ai/free-models";
import { chosenModelChain } from "../src/modules/ai/runtime/tiers";
import { orchestrateCoach } from "../src/modules/ai/agents/coach.orchestrator";
import type { AIProvider, AIRequest, AIResponse } from "../src/modules/ai-provider";
import { fullCoachInput } from "./helpers/coachInput";

const ENV_KEYS = ["AI_MODEL_STRONG", "AI_MODEL_FAST"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function fake(id: string, seen: AIRequest[] = []): AIProvider {
  return {
    id,
    supportsTools: true,
    isConfigured: () => true,
    async complete(req: AIRequest): Promise<AIResponse> {
      seen.push(req);
      return { text: "ok", provider: id, model: req.model ?? "default" };
    },
  };
}

describe("sélecteur de modèles gratuits de Jarvis", () => {
  test("le catalogue ne contient que des modèles gratuits, sans doublon", () => {
    expect(FREE_MODELS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(FREE_MODELS.map((m) => m.key)).size).toBe(FREE_MODELS.length);
    for (const m of FREE_MODELS) {
      expect(["openrouter", "gemini", "groq"]).toContain(m.provider);
      expect(m.model.length).toBeGreaterThan(0);
      if (m.provider === "openrouter") {
        expect(m.model === "openrouter/free" || m.model.endsWith(":free")).toBe(true);
      }
      expect(parseFreeModelKey(m.key)).toEqual(m);
    }
    // Les familles demandées côté gratuit sont présentes.
    expect(FREE_MODELS.some((m) => /gemini/i.test(m.name))).toBe(true);
    expect(FREE_MODELS.some((m) => /qwen/i.test(m.name))).toBe(true);
    expect(FREE_MODELS.some((m) => /chatgpt/i.test(m.name))).toBe(true);
    expect(parseFreeModelKey("anthropic:claude-opus-5-6")).toBeNull();
  });

  test("seuls les fournisseurs configurés sont proposés ; OpenRouter passe devant", () => {
    expect(listJarvisModels(["gemini"]).map((m) => m.key)).toEqual([
      AUTO_MODEL_KEY,
      "gemini:gemini-2.5-pro",
      "gemini:gemini-2.5-flash",
    ]);
    expect(defaultJarvisModelKey(["gemini"])).toBe(AUTO_MODEL_KEY);
    expect(defaultJarvisModelKey(["gemini", "openrouter"])).toBe("openrouter:openrouter/free");
    const keys = listJarvisModels(["gemini", "openrouter", "groq"]).map((m) => m.key);
    expect(keys).toContain("openrouter:nvidia/nemotron-3-ultra-550b-a55b:free");
    expect(keys).toContain("groq:qwen/qwen3-32b");
    expect(keys).toContain("groq:openai/gpt-oss-120b");
  });

  test("le modèle choisi part en tête et garde un fournisseur de secours", async () => {
    delete process.env.AI_MODEL_STRONG;
    const geminiSeen: AIRequest[] = [];
    const openrouterSeen: AIRequest[] = [];
    const chain = chosenModelChain("openrouter:z-ai/glm-5.3:free", "strong", [
      fake("gemini", geminiSeen),
      fake("openrouter", openrouterSeen),
    ]);
    expect(chain?.map((p) => p.id)).toEqual(["openrouter", "gemini"]);
    // Le modèle sélectionné est épinglé et la politique du niveau s'applique.
    const res = await chain![0].complete({ messages: [{ role: "user", content: "x" }] });
    expect(openrouterSeen[0]).toMatchObject({
      model: "z-ai/glm-5.3:free",
      reasoning: "medium",
      maxTokens: 8_192,
      timeoutMs: 50_000,
    });
    expect(res.model).toBe("z-ai/glm-5.3:free");
    // Choix inconnu ou « auto » : pas de chaîne forcée.
    expect(chosenModelChain("auto", "fast", [fake("gemini")])).toBeNull();
    expect(chosenModelChain("openrouter:inconnu", "fast", [fake("gemini")])).toBeNull();
    // Fournisseur non configuré : la chaîne par défaut reprend la main.
    expect(chosenModelChain("groq:qwen/qwen3-32b", "fast", [fake("gemini")])).toBeNull();
  });

  test("une question avec modèle choisi part bien sur ce modèle (bout en bout)", async () => {
    const seen: AIRequest[] = [];
    const groq = fake("groq", seen);
    const { text, trace } = await orchestrateCoach(fullCoachInput("salut"), {
      userId: "u1",
      accountId: "acc1",
      modelTools: [],
      prefetch: false,
      providers: [groq],
      modelKey: "groq:qwen/qwen3-32b",
    });
    expect(text).toBe("ok");
    expect(seen[0].model).toBe("qwen/qwen3-32b");
    expect(trace).toMatchObject({ provider: "groq", model: "qwen/qwen3-32b" });
  });
});
