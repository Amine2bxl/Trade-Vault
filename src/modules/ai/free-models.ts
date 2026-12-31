/**
 * LES MODÈLES GRATUITS PROPOSÉS À JARVIS.
 *
 * Module FEUILLE (aucun import serveur) : l'interface lit ce catalogue pour
 * remplir le sélecteur de modèle du PromptBar, et le serveur s'en sert pour
 * valider le choix avant d'appeler le fournisseur.
 *
 * Règle : aucun modèle payant ici. Les modèles `:free` d'OpenRouter et les
 * offres gratuites Gemini / Groq sont gratuits pour l'utilisateur ; la clé
 * appartient à l'application (une seule clé côté serveur, tous les comptes en
 * profitent). Les grands modèles payants (Claude Opus, GPT-6.x Astra, Gemini
 * Pro payant) ne sont pas dans cette liste : les rendre « gratuits » ici
 * ferait payer la facture à l'application ou mentirait à l'utilisateur.
 */

export type FreeModelProvider = "openrouter" | "gemini" | "groq";

export interface FreeModelOption {
  /** Clé stable envoyée par l'interface : `fournisseur:modèle`. */
  key: string;
  provider: FreeModelProvider;
  /** Identifiant exact du modèle chez le fournisseur. */
  model: string;
  /** Nom lisible dans le sélecteur. */
  name: string;
  /** Étiquette courte (gratuité / famille). */
  tag: string;
}

/** Choix « laisse Jarvis choisir selon la difficulté » (comportement actuel). */
export const AUTO_MODEL_KEY = "auto";
export const AUTO_MODEL_OPTION: FreeModelOption = {
  key: AUTO_MODEL_KEY,
  provider: "openrouter",
  model: "",
  name: "Jarvis Auto",
  tag: "Auto",
};

/**
 * Catalogue ordonné du plus capable au plus léger. Les identifiants OpenRouter
 * viennent de `GET https://openrouter.ai/api/v1/models` filtrés sur un prix
 * nul (`prompt = completion = 0`) ; les modèles `:free` disparaissent parfois
 * sans préavis, l'adaptateur OpenRouter sait alors découvrir le prochain
 * modèle gratuit disponible.
 */
export const FREE_MODELS: readonly FreeModelOption[] = [
  {
    key: "openrouter:openrouter/free",
    provider: "openrouter",
    model: "openrouter/free",
    name: "OpenRouter Free",
    tag: "Auto · gratuit",
  },
  {
    key: "openrouter:nvidia/nemotron-3-ultra-550b-a55b:free",
    provider: "openrouter",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free",
    name: "Nemotron 3 Ultra",
    tag: "Top gratuit",
  },
  {
    key: "openrouter:z-ai/glm-5.3:free",
    provider: "openrouter",
    model: "z-ai/glm-5.3:free",
    name: "GLM 5.3",
    tag: "Gratuit",
  },
  {
    key: "openrouter:prime-intellect/intellect-4:free",
    provider: "openrouter",
    model: "prime-intellect/intellect-4:free",
    name: "INTELLECT-4",
    tag: "Gratuit",
  },
  {
    key: "openrouter:google/gemma-4-31b-it:free",
    provider: "openrouter",
    model: "google/gemma-4-31b-it:free",
    name: "Gemma 4 31B",
    tag: "Google · gratuit",
  },
  {
    key: "openrouter:google/gemma-4-26b-a4b-it:free",
    provider: "openrouter",
    model: "google/gemma-4-26b-a4b-it:free",
    name: "Gemma 4 26B",
    tag: "Google · gratuit",
  },
  {
    key: "openrouter:nvidia/nemotron-3.5-super-vl:free",
    provider: "openrouter",
    model: "nvidia/nemotron-3.5-super-vl:free",
    name: "Nemotron 3.5 Super VL",
    tag: "Gratuit",
  },
  {
    key: "openrouter:nvidia/nemotron-3.5-lightning:free",
    provider: "openrouter",
    model: "nvidia/nemotron-3.5-lightning:free",
    name: "Nemotron 3.5 Lightning",
    tag: "Rapide · gratuit",
  },
  {
    key: "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    provider: "openrouter",
    model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    name: "Nemotron 3 Nano Omni",
    tag: "Gratuit",
  },
  {
    key: "openrouter:recursive/flint-v1.1:free",
    provider: "openrouter",
    model: "recursive/flint-v1.1:free",
    name: "Flint 1.1",
    tag: "Gratuit",
  },
  {
    key: "openrouter:particle-ai/particle-1:free",
    provider: "openrouter",
    model: "particle-ai/particle-1:free",
    name: "Particle-1",
    tag: "Gratuit",
  },
  {
    key: "openrouter:scaledown/toolcall:free",
    provider: "openrouter",
    model: "scaledown/toolcall:free",
    name: "ScaleDown Toolcall",
    tag: "Outils · gratuit",
  },
  {
    key: "openrouter:liquid/lfm-3-1.7b:free",
    provider: "openrouter",
    model: "liquid/lfm-3-1.7b:free",
    name: "LFM3 1.7B",
    tag: "Léger · gratuit",
  },
  {
    key: "gemini:gemini-2.5-pro",
    provider: "gemini",
    model: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    tag: "Google · gratuit",
  },
  {
    key: "gemini:gemini-2.5-flash",
    provider: "gemini",
    model: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    tag: "Google · rapide gratuit",
  },
  {
    key: "groq:openai/gpt-oss-120b",
    provider: "groq",
    model: "openai/gpt-oss-120b",
    name: "ChatGPT (GPT-OSS 120B)",
    tag: "OpenAI · gratuit",
  },
  {
    key: "groq:qwen/qwen3-32b",
    provider: "groq",
    model: "qwen/qwen3-32b",
    name: "Qwen3 32B",
    tag: "Qwen · gratuit",
  },
  {
    key: "groq:llama-3.3-70b-versatile",
    provider: "groq",
    model: "llama-3.3-70b-versatile",
    name: "Llama 3.3 70B",
    tag: "Meta · gratuit",
  },
];

const BY_KEY = new Map(FREE_MODELS.map((m) => [m.key, m]));

/** Un choix `fournisseur:modèle` du catalogue, ou `null` si inconnu / payant. */
export function parseFreeModelKey(key: string | null | undefined): FreeModelOption | null {
  if (!key || key === AUTO_MODEL_KEY) return null;
  return BY_KEY.get(key) ?? null;
}

/** Les modèles gratuits réellement joignables avec les fournisseurs configurés. */
export function listJarvisModels(configuredProviderIds: readonly string[]): FreeModelOption[] {
  const ready = new Set(configuredProviderIds);
  return [AUTO_MODEL_OPTION, ...FREE_MODELS.filter((m) => ready.has(m.provider))];
}

/**
 * Le choix par défaut : dès qu'OpenRouter est configuré, son routeur gratuit
 * (`openrouter/free`) passe devant Gemini ; sinon Jarvis Auto garde la chaîne
 * existante.
 */
export function defaultJarvisModelKey(configuredProviderIds: readonly string[]): string {
  const ready = new Set(configuredProviderIds);
  return ready.has("openrouter") ? "openrouter:openrouter/free" : AUTO_MODEL_OPTION.key;
}
