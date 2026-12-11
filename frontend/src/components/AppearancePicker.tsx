import type { CSSProperties } from "react";
import { ACCENTS, FLAVORS, RADII, TEXT_SIZES, useTheme, type Accent, type Flavor, type FlavorChoice } from "../theme";
import { Seg } from "./kit";

const css = (vars: Record<string, string>) => vars as CSSProperties;

/** A tiny app mock-up rendered in the given flavor (the class scopes --ctp-* to this element). */
function MiniHalf({ flavor, accent }: { flavor: Flavor; accent: Accent }) {
  return (
    <div className={`mini-half ${flavor}`} style={css({ "--mini-accent": `var(--ctp-${accent})` })}>
      <div className="mini-bar" />
      <div className="mini-body">
        <div className="mini-line" />
        <div className="mini-line short" />
        <div className="mini-btn" />
      </div>
    </div>
  );
}

const CHOICES: { id: FlavorChoice; label: string; halves: Flavor[] }[] = [
  { id: "auto", label: "Auto", halves: ["latte", "mocha"] },
  ...FLAVORS.map((f) => ({ id: f.id as FlavorChoice, label: f.label, halves: [f.id as Flavor] })),
];

/** Settings > Appearance: text size, flavor, accent and corner radius. Saved on this device only. */
export default function AppearancePicker() {
  const [theme, setTheme] = useTheme();

  return (
    <>
      <div className="set-row">
        <div className="set-row-text">
          <h3>Text size</h3>
        </div>
        <div className="set-row-ctl">
          <Seg className="seg-fill" label="Text size" value={theme.text} onChange={(text) => setTheme({ text })}
            options={TEXT_SIZES.map((x) => ({ id: x.id, label: x.label }))} />
        </div>
      </div>

      <div className="set-row wide">
        <div className="set-row-text">
          <h3 id="flavor-label">Flavor</h3>
          <p className="muted small">Auto follows the system: Latte when light, Mocha when dark.</p>
        </div>
        <div className="set-row-ctl">
          <div className="flavors" role="radiogroup" aria-labelledby="flavor-label">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                role="radio"
                aria-checked={theme.flavor === c.id}
                className="flavor"
                onClick={() => setTheme({ flavor: c.id })}
                title={c.id === "auto" ? "Follow the system: Latte when light, Mocha when dark" : c.label}
              >
                <div className="mini">
                  {c.halves.map((f) => (
                    <MiniHalf key={f} flavor={f} accent={theme.accent} />
                  ))}
                </div>
                <span className="flavor-name">{c.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="set-row wide">
        <div className="set-row-text">
          <h3 id="accent-label">Accent</h3>
          <p className="muted small">Used for buttons, the crop frame and progress.</p>
        </div>
        <div className="set-row-ctl">
          <details className="accent-details">
            <summary aria-label={`Accent: ${theme.accent}. Choose another`}>
              <i className="accent-dot" style={css({ "--sw": `var(--ctp-${theme.accent})` })} />
              <b>{theme.accent}</b>
            </summary>
            <div className="swatches" role="radiogroup" aria-labelledby="accent-label">
              {ACCENTS.map((a) => (
                <button
                  key={a}
                  role="radio"
                  aria-checked={theme.accent === a}
                  aria-label={a}
                  title={a}
                  className="swatch"
                  style={css({ "--sw": `var(--ctp-${a})` })}
                  onClick={() => setTheme({ accent: a })}
                />
              ))}
            </div>
          </details>
        </div>
      </div>

      <div className="set-row">
        <div className="set-row-text">
          <h3>Corner radius</h3>
          <p className="muted small">Text size, colors and corners are saved on this device.</p>
        </div>
        <div className="set-row-ctl">
          <Seg className="seg-fill" label="Corner radius" value={theme.radius} onChange={(radius) => setTheme({ radius })}
            options={RADII.map((r) => ({ id: r.id, label: r.label }))} />
        </div>
      </div>
    </>
  );
}
