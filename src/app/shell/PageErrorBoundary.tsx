import { Component, type ReactNode } from "react";
import { reportAppError } from "@/shared/error-reporting";

/**
 * PageErrorBoundary — le filet d'UNE zone de l'application (une page, la
 * barre du haut, une modale…) : sa panne de rendu ne fait plus tomber tout
 * l'écran en « Error 500 ».
 *
 * Instead of showing a scary error card, it logs the error and renders
 * nothing in the zone — the user keeps the rest of the app and can move on.
 * A resetKey change (navigation, modal closed) clears the error.
 *
 * UNE SEULE relance automatique : elle couvre la panne passagère (connexion
 * Supabase revenue). Elle se répétait toutes les 2 s, sans fin : une panne
 * systématique faisait clignoter la zone et remplissait la console.
 */
interface Props {
  children: ReactNode;
  resetKey: string;
  /** Optional fallback to render instead of nothing. Defaults to null. */
  fallback?: ReactNode;
  /** Nom de la zone dans le rapport d'erreur. */
  label?: string;
  /** Appelé à chaque panne : une modale s'y ferme, pour se rouvrir saine. */
  onError?: () => void;
}
interface State {
  error: Error | null;
}

export default class PageErrorBoundary extends Component<Props, State> {
  /** Délai de l'unique relance automatique. */
  static retryDelayMs = 2000;

  state: State = { error: null };
  private retried = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    reportAppError(error, {
      boundary: this.props.label ?? "page_error_boundary",
      page: this.props.resetKey,
    });
    this.props.onError?.();
    if (this.retried) return;
    this.retried = true;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.state.error) this.setState({ error: null });
    }, PageErrorBoundary.retryDelayMs);
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey) {
      this.retried = false;
      if (this.state.error) this.setState({ error: null });
    }
  }

  componentWillUnmount() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  render() {
    if (this.state.error) {
      // Render nothing — the shell (nav, sidebar, coach) stays visible
      // and the user can navigate away. No scary messages.
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}
