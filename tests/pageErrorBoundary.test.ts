import { afterEach, describe, expect, test } from "bun:test";
import PageErrorBoundary from "../src/app/shell/PageErrorBoundary";

/**
 * LE FILET D'UNE ZONE DE L'APPLICATION.
 *
 * Il se relançait toutes les 2 s, sans fin : une panne systématique faisait
 * clignoter la zone et remplissait la console. Désormais : UNE relance
 * automatique (la panne passagère), puis la zone reste retirée jusqu'au
 * prochain changement de clé (navigation, fermeture de la modale).
 *
 * Instance pilotée à la main : `setState` est remplacé par une fusion
 * synchrone, sans moteur de rendu.
 */

type Props = ConstructorParameters<typeof PageErrorBoundary>[0];

function mount(props: Partial<Props> = {}) {
  const b = new PageErrorBoundary({ children: null, resetKey: "a", ...props } as Props);
  b.setState = ((s: object) => {
    Object.assign(b.state, s);
  }) as typeof b.setState;
  return b;
}

function crash(b: PageErrorBoundary, error = new Error("boom")) {
  Object.assign(b.state, PageErrorBoundary.getDerivedStateFromError(error));
  b.componentDidCatch(error);
}

const tick = () => new Promise((r) => setTimeout(r, 10));
const initialDelay = PageErrorBoundary.retryDelayMs;

afterEach(() => {
  PageErrorBoundary.retryDelayMs = initialDelay;
});

describe("PageErrorBoundary", () => {
  test("une seule relance automatique, puis la zone reste retirée", async () => {
    PageErrorBoundary.retryDelayMs = 0;
    const b = mount();
    crash(b);
    expect(b.state.error).not.toBeNull();
    await tick();
    expect(b.state.error).toBeNull(); // panne passagère : relancée

    crash(b);
    await tick();
    expect(b.state.error).not.toBeNull(); // panne systématique : plus de boucle
  });

  test("un changement de clé efface la panne et rend la relance", async () => {
    PageErrorBoundary.retryDelayMs = 0;
    const b = mount();
    crash(b);
    await tick();
    crash(b);
    await tick();
    expect(b.state.error).not.toBeNull();

    const prev = b.props;
    (b as unknown as { props: Props }).props = { ...prev, resetKey: "b" };
    b.componentDidUpdate(prev);
    expect(b.state.error).toBeNull();

    crash(b);
    await tick();
    expect(b.state.error).toBeNull(); // nouvelle clé : nouvelle relance
  });

  test("prévient l'appelant à chaque panne (ex. fermer la modale)", () => {
    PageErrorBoundary.retryDelayMs = 60_000;
    let calls = 0;
    const b = mount({ onError: () => calls++ });
    crash(b);
    crash(b);
    expect(calls).toBe(2);
    b.componentWillUnmount();
  });

  test("le démontage annule la relance en attente", async () => {
    PageErrorBoundary.retryDelayMs = 0;
    const b = mount();
    crash(b);
    b.componentWillUnmount();
    await tick();
    expect(b.state.error).not.toBeNull();
  });
});
