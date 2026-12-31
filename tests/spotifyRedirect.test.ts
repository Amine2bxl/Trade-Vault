import { describe, expect, test } from "bun:test";
import { resolveSpotifyRedirectUri, spotifyHasPlaybackScope } from "../src/app/shell/spotify";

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

  test("sans variable : origine courante + /spotify/callback", () => {
    expect(resolveSpotifyRedirectUri(preview, "")).toBe(`${preview}/spotify/callback`);
    expect(resolveSpotifyRedirectUri(preview, undefined)).toBe(`${preview}/spotify/callback`);
  });

  test("une variable sur la même origine est conservée", () => {
    expect(resolveSpotifyRedirectUri(preview, `${preview}/settings`)).toBe(`${preview}/settings`);
    expect(resolveSpotifyRedirectUri(prod, `${prod}/callback`)).toBe(`${prod}/callback`);
    expect(resolveSpotifyRedirectUri(preview, "/retour-spotify")).toBe(`${preview}/retour-spotify`);
  });

  test("une variable vers un autre site est ignorée", () => {
    expect(resolveSpotifyRedirectUri(preview, "http://127.0.0.1:8080/settings")).toBe(
      `${preview}/spotify/callback`,
    );
    expect(resolveSpotifyRedirectUri(preview, `${prod}/settings`)).toBe(
      `${preview}/spotify/callback`,
    );
    expect(resolveSpotifyRedirectUri(prod, "http://localhost:8080/settings")).toBe(
      `${prod}/spotify/callback`,
    );
    expect(resolveSpotifyRedirectUri(preview, "valeur illisible")).toBe(
      `${preview}/spotify/callback`,
    );
  });

  test("local garde son origine", () => {
    expect(resolveSpotifyRedirectUri("http://127.0.0.1:8080", "")).toBe(
      "http://127.0.0.1:8080/spotify/callback",
    );
    expect(resolveSpotifyRedirectUri("http://localhost:5173", `${prod}/settings`)).toBe(
      "http://localhost:5173/spotify/callback",
    );
  });

  test("un ancien retour /settings reste accepté sur la même origine", () => {
    expect(resolveSpotifyRedirectUri(prod, `${prod}/settings`)).toBe(`${prod}/settings`);
  });

  test("les droits de lecture navigateur sont exigés", () => {
    expect(
      spotifyHasPlaybackScope("streaming user-modify-playback-state user-read-playback-state"),
    ).toBe(true);
    expect(spotifyHasPlaybackScope("user-read-private user-library-read")).toBe(false);
    expect(spotifyHasPlaybackScope("streaming")).toBe(false);
    expect(spotifyHasPlaybackScope("")).toBe(false);
  });
});
