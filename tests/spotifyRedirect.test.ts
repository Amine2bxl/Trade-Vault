import { describe, expect, test } from "bun:test";
import { resolveSpotifyRedirectUri } from "../src/app/shell/spotify";

/**
 * Le retour OAuth Spotify doit rester sur l'origine qui a lancé la connexion :
 * le vérificateur PKCE et l'état sont stockés dans son sessionStorage. Une
 * valeur d'environnement pointant vers un autre site (localhost ou domaine de
 * production depuis une préversion Vercel) envoie sinon le retour sur une
 * autre application et la connexion échoue.
 */
describe("URI de redirection Spotify", () => {
  const preview = "https://tradevault-git-ma-branche-amine-nq.vercel.app";
  const prod = "https://tradevault.be";

  test("sans variable : origine courante + /settings", () => {
    expect(resolveSpotifyRedirectUri(preview, "")).toBe(`${preview}/settings`);
    expect(resolveSpotifyRedirectUri(preview, undefined)).toBe(`${preview}/settings`);
  });

  test("une variable sur la même origine est conservée", () => {
    expect(resolveSpotifyRedirectUri(preview, `${preview}/settings`)).toBe(`${preview}/settings`);
    expect(resolveSpotifyRedirectUri(prod, `${prod}/callback`)).toBe(`${prod}/callback`);
    expect(resolveSpotifyRedirectUri(preview, "/retour-spotify")).toBe(`${preview}/retour-spotify`);
  });

  test("une variable vers un autre site est ignorée", () => {
    expect(resolveSpotifyRedirectUri(preview, "http://127.0.0.1:8080/settings")).toBe(
      `${preview}/settings`,
    );
    expect(resolveSpotifyRedirectUri(preview, `${prod}/settings`)).toBe(`${preview}/settings`);
    expect(resolveSpotifyRedirectUri(prod, "http://localhost:8080/settings")).toBe(
      `${prod}/settings`,
    );
    expect(resolveSpotifyRedirectUri(preview, "valeur illisible")).toBe(`${preview}/settings`);
  });

  test("local garde son origine", () => {
    expect(resolveSpotifyRedirectUri("http://127.0.0.1:8080", "")).toBe(
      "http://127.0.0.1:8080/settings",
    );
    expect(resolveSpotifyRedirectUri("http://localhost:5173", `${prod}/settings`)).toBe(
      "http://localhost:5173/settings",
    );
  });
});
