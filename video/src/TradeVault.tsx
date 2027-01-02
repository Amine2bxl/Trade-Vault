import React from "react";
import { AbsoluteFill, Audio, staticFile, useCurrentFrame } from "remotion";
import { f } from "./beats";
import { Cta, Montage } from "./Finale";
import { Backdrop, Grain, Hud, Impacts, MotionBlur, Vignette } from "./fx";
import { SceneView } from "./Scene";
import { AUDIO, CTA, HUD, MOTION_BLUR, SCENES, SILENCE } from "./scenes";
import { C } from "./theme";

/** Le flou de bougé ne se voit qu'autour d'une coupe : ailleurs l'image est
    nette, et le rendu dix fois plus rapide. */
const CUTS = [...SCENES.map((s) => f(s.beat)), f(CTA.beat)];

export const TradeVault: React.FC = () => {
  const frame = Math.round(useCurrentFrame());
  const silent = frame >= f(SILENCE.beat) && frame < f(SILENCE.beat + SILENCE.len);
  const moving = CUTS.some((c) => frame >= c - 2 && frame < c + 14);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Backdrop />
      <MotionBlur {...MOTION_BLUR} samples={moving ? MOTION_BLUR.samples : 1}>
        <AbsoluteFill>
          {SCENES.map((s, i) => (
            <SceneView key={s.id} i={i} />
          ))}
          <Montage />
          <Cta />
        </AbsoluteFill>
      </MotionBlur>
      <Impacts />
      <Vignette />
      <Grain />
      {HUD && <Hud />}
      {silent && <AbsoluteFill style={{ background: "#000" }} />}
      <Audio src={staticFile(AUDIO)} />
    </AbsoluteFill>
  );
};
