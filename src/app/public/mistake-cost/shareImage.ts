/** La carte à partager, dessinée dans le navigateur : rien ne quitte l'appareil
 *  tant que le visiteur n'a pas lui-même envoyé l'image. */
export interface ShareCard {
  title: string;
  headline: string;
  tone: "cost" | "neutral";
  line: string;
  legend: [string, string];
  curve: { actual: number; without: number }[];
  footer: string;
}

const W = 1200;
const H = 630;

export async function drawShareCard(card: ShareCard): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("canvas");
  await document.fonts?.ready;
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  const font = (weight: number, size: number) => (c.font = `${weight} ${size}px ${family}`);

  c.fillStyle = "#000";
  c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(W, 0, 0, W, 0, 760);
  glow.addColorStop(0, "rgba(255,255,255,0.10)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);

  font(600, 26);
  c.fillStyle = "#fff";
  c.fillText("LUNEA", 64, 84);
  font(500, 26);
  c.fillStyle = "#94a3b8";
  c.fillText(card.title, 64, 164);
  font(600, 104);
  c.fillStyle = card.tone === "cost" ? "#f87171" : "#fff";
  c.fillText(card.headline, 60, 272, W - 120);
  font(500, 24);
  c.fillStyle = "#cbd5e1";
  c.fillText(card.line, 64, 322, W - 128);

  const values = card.curve.flatMap((p) => [p.actual, p.without]);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const x = (i: number) => 64 + (i / Math.max(1, card.curve.length - 1)) * (W - 128);
  const y = (v: number) => 540 - ((v - low) / (high - low || 1)) * 150;
  const trace = (key: "actual" | "without", style: string, dash: number[]) => {
    c.beginPath();
    c.setLineDash(dash);
    c.strokeStyle = style;
    c.lineWidth = 3;
    c.lineJoin = "round";
    card.curve.forEach((p, i) => (i ? c.lineTo(x(i), y(p[key])) : c.moveTo(x(i), y(p[key]))));
    c.stroke();
    c.setLineDash([]);
  };
  trace("without", "rgba(255,255,255,0.45)", [8, 8]);
  trace("actual", "#fff", []);

  font(500, 20);
  c.fillStyle = "#94a3b8";
  c.fillText(`—  ${card.legend[0]}     - -  ${card.legend[1]}`, 64, 590);
  c.textAlign = "right";
  c.fillText(card.footer, W - 64, 590);

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/png"),
  );
}
