import { createFileRoute } from "@tanstack/react-router";
import { pageSeo } from "../shared/seo";
import { LandingDemo } from "@/app/public/LandingDemo";

// /demo — la démo « GIF » : lecture automatique des principales features.
export const Route = createFileRoute("/demo")({
  head: () =>
    pageSeo({
      title: "LUNEA — Démo en vidéo",
      description:
        "Découvre LUNEA en quelques secondes : tableau de bord, journal de trading, analytics et coach IA.",
      path: "/demo",
      index: false,
    }),
  component: DemoPage,
});

function DemoPage() {
  return (
    <LandingDemo
      mode="video"
      onClose={() => {
        window.location.href = "/";
      }}
    />
  );
}
