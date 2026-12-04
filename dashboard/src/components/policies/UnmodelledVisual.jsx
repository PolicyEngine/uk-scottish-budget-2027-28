import {
  ArrowRight,
  ArrowRightLeft,
  Baby,
  Backpack,
  Ban,
  Banknote,
  Beer,
  Bus,
  Cigarette,
  Flame,
  HandCoins,
  HandHeart,
  HardHat,
  House,
  Mountain,
  Percent,
  PersonStanding,
  PiggyBank,
  Plane,
  Plus,
  School,
  ShieldCheck,
  Shirt,
  Snowflake,
  Soup,
  Sprout,
  Store,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import "./UnmodelledVisual.css";

/**
 * "What changes" on the card of a Budget measure we do not model, or of a
 * decision in our baseline: one small picture a measure
 * (utils/unmodelledDetails.js), in the Autumn Budget 2026 and Milburn review
 * dashboards' style (policies/UnmodelledVisual.jsx there): drawn in HTML and
 * CSS with no motion, an icon on its caption, grey for what stays as it was,
 * teal for a gain to households and amber for paying more. The colour is the
 * direction of the policy, never an estimate of ours. The whole picture is
 * one image to a screen reader, named by its `alt`.
 */
export const UNMODELLED_ICONS = Object.freeze({
  baby: Baby,
  backpack: Backpack,
  ban: Ban,
  beer: Beer,
  bin: Trash2,
  bowl: Soup,
  bus: Bus,
  child: PersonStanding,
  cigarette: Cigarette,
  flame: Flame,
  hands: HandCoins,
  hardhat: HardHat,
  heart: HandHeart,
  house: House,
  money: Banknote,
  percent: Percent,
  piggy: PiggyBank,
  plane: Plane,
  quarry: Mountain,
  school: School,
  shield: ShieldCheck,
  shirt: Shirt,
  snowflake: Snowflake,
  sprout: Sprout,
  store: Store,
  trend: TrendingUp,
  wallet: Wallet,
});

/** The tones a part can take: as it was, a gain, paying more, left out. */
export const UNMODELLED_TONES = Object.freeze(["before", "gain", "loss", "off"]);

const pct = (value, max) => `${Math.min(100, (100 * value) / max)}%`;
const tone = (name, fallback = "before") => `is-${name ?? fallback}`;

function Icon({ name, size = 16, className }) {
  const Glyph = UNMODELLED_ICONS[name];
  return Glyph ? <Glyph size={size} className={className} aria-hidden="true" /> : null;
}

/** Horizontal bars from zero: the value as it was (grey), then the change in its tone. */
function Bars({ spec }) {
  return (
    <div className="umv-bars">
      {spec.rows.map((row) => {
        const changes = row.base !== undefined;
        // A row that does not change stays grey, whatever the card's tone
        const change = changes ? tone(row.tone ?? spec.tone, "gain") : tone(row.tone, "before");
        return (
          <div className="umv-bar-row" key={row.label}>
            <span className="umv-label">{row.label}</span>
            <span className="umv-track">
              {changes && row.base > 0 && <span className="umv-fill is-before" style={{ left: 0, width: pct(row.base, spec.max) }} />}
              <span
                className={`umv-fill ${change}`}
                style={{ left: pct(row.base ?? 0, spec.max), width: pct(row.value - (row.base ?? 0), spec.max) }}
              />
            </span>
            <span className={`umv-value ${change}`}>{row.text}</span>
          </div>
        );
      })}
    </div>
  );
}

/** What each thing was and what it becomes, as two chips: the old one struck through. */
function Pairs({ spec }) {
  return (
    <div className="umv-pairs">
      {spec.rows.map((row) => (
        <div className="umv-pair" key={row.label}>
          <span className="umv-pair-label">
            <Icon name={row.icon} size={14} className="umv-row-icon" />
            <span className="umv-label">{row.label}</span>
          </span>
          <span className="umv-pair-values">
            <span className="umv-chip is-before is-was">{row.before}</span>
            <ArrowRight size={14} aria-hidden="true" />
            <span className={`umv-chip ${tone(row.tone ?? spec.tone, "gain")}`}>{row.after}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Dated steps along a line, the last one the measure's. */
function Steps({ spec }) {
  return (
    <ol className="umv-steps">
      {spec.steps.map((step) => (
        <li key={`${step.when} ${step.what}`} className={step.end ? `is-end ${tone(spec.tone, "gain")}` : undefined}>
          <span className="umv-step-dot" />
          <span className="umv-step-when">{step.when}</span>
          <span className="umv-label">{step.what}</span>
        </li>
      ))}
    </ol>
  );
}

/** Bands side by side along one axis, each named in it. */
function Bands({ spec }) {
  return (
    <div className="umv-bands">
      {spec.bands.map((band) => (
        <span key={band.text} className={`umv-band ${tone(band.tone)}`} style={{ width: `${band.share}%` }}>
          <strong>{band.text}</strong>
          <span>{band.note}</span>
        </span>
      ))}
    </div>
  );
}

/** One figure, with its icon, and what it is. */
function Figure({ spec }) {
  return (
    <div className={`umv-figure ${tone(spec.tone)}`}>
      <span className="umv-figure-icon">
        <Icon name={spec.icon} size={22} />
      </span>
      <span className="umv-figure-text">
        <strong>{spec.value}</strong>
        <span className="umv-label">{spec.note}</span>
      </span>
    </div>
  );
}

/** Tiles side by side, each an icon, a label and a value; with `arrows`, one leads to the next. */
function Tiles({ spec }) {
  return (
    <div className={`umv-tiles${spec.arrows ? " has-arrows" : ""}`} style={{ "--umv-tiles": spec.tiles.length }}>
      {spec.tiles.map((tile, i) => (
        <div className="umv-tile-cell" key={`${tile.label} ${tile.value}`}>
          {spec.arrows && i > 0 && <ArrowRight size={14} className="umv-tile-arrow" aria-hidden="true" />}
          <span className={`umv-tile ${tone(tile.tone)}`}>
            <span className="umv-tile-head">
              <Icon name={tile.icon} size={16} />
              <span className="umv-tile-label">{tile.label}</span>
            </span>
            <strong className="umv-tile-value">{tile.value}</strong>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Rows of figures, one icon a person: grey as they were, teal added, amber taken away, dashed left out. */
function People({ spec }) {
  return (
    <div className="umv-people">
      {spec.rows.map((row) => (
        <div className="umv-people-row" key={row.label}>
          <span className="umv-people-label">{row.label}</span>
          <span className="umv-people-icons">
            {row.icons.map((person, i) => (
              <span key={i} className={`umv-person ${tone(person.tone)}`}>
                <span className="umv-person-glyph">
                  <Icon name={person.icon ?? spec.icon ?? "child"} size={22} />
                  {person.tone === "gain" && <Plus size={10} strokeWidth={3} className="umv-person-badge" aria-hidden="true" />}
                </span>
                {person.tag && <span className="umv-person-tag">{person.tag}</span>}
              </span>
            ))}
          </span>
        </div>
      ))}
      {spec.note && <span className="umv-label umv-people-note">{spec.note}</span>}
    </div>
  );
}

/** A row of chips, as council tax bands, each `span` columns wide, with what applies under a run of them (`from` to `to`, by index). */
function Chips({ spec }) {
  const starts = [];
  let column = 1;
  for (const chip of spec.chips) {
    starts.push(column);
    column += chip.span ?? 1;
  }
  const end = (i) => starts[i] + (spec.chips[i].span ?? 1);
  return (
    <div className="umv-chips" style={{ "--umv-chips": column - 1 }}>
      <span className="umv-chip-row">
        {spec.chips.map((chip, i) => (
          <span key={chip.text} className={`umv-chip is-square ${tone(chip.tone)}`} style={{ gridColumn: `${starts[i]} / ${end(i)}` }}>
            {chip.text}
          </span>
        ))}
      </span>
      <span className="umv-chip-marks">
        {spec.marks.map((mark) => (
          <span key={mark.text} className={`umv-chip-mark ${tone(mark.tone)}`} style={{ gridColumn: `${starts[mark.from]} / ${end(mark.to)}` }}>
            {mark.text}
          </span>
        ))}
      </span>
    </div>
  );
}

export const UNMODELLED_KINDS = Object.freeze({
  bars: Bars,
  pairs: Pairs,
  steps: Steps,
  bands: Bands,
  figure: Figure,
  tiles: Tiles,
  people: People,
  chips: Chips,
});

/** The card's "What changes" (or the spec's own title, for a decision that holds a value): its heading, the picture's caption with its icon, and the picture. */
export default function UnmodelledVisual({ spec, name }) {
  const Picture = UNMODELLED_KINDS[spec.kind];
  return (
    <section className="pchg umv-section" aria-label={`${spec.title ?? "What changes"}: ${name}`}>
      <div className="pchg-head">
        <p className="pchg-title">
          <ArrowRightLeft size={14} aria-hidden="true" />
          {spec.title ?? "What changes"}
        </p>
      </div>
      <figure className="umv" role="img" aria-label={spec.alt} data-kind={spec.kind}>
        <figcaption className="umv-caption" aria-hidden="true">
          {spec.icon && spec.kind !== "figure" && (
            <span className="umv-caption-icon">
              <Icon name={spec.icon} size={14} />
            </span>
          )}
          {spec.caption}
        </figcaption>
        <div className="umv-picture" aria-hidden="true">
          <Picture spec={spec} />
        </div>
      </figure>
    </section>
  );
}
