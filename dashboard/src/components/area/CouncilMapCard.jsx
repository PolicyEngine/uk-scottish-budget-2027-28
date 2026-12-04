import { useEffect, useMemo, useRef, useState } from "react";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import NotAvailable from "../NotAvailable";
import Tip from "../Tip";
import { FloatingTooltip, TooltipRows, useFloatingTooltip } from "../finances/FloatingTooltip";
import { CHART_LOGO } from "../../utils/chartLogo";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { shortNameOf } from "../../utils/policyDetails";
import {
  COUNCIL_INFO,
  COUNCIL_METRICS,
  COUNCIL_SHAPES,
  SCALE_GRADIENT,
  WITHHELD,
  councilCsv,
  councilNotes,
  councilSentence,
  councilValues,
  leftOutNote,
  withoutCouncilFigures,
  formatCouncilValue,
  hasCouncilFigures,
  isPartialCouncil,
  metricFor,
  rankCouncils,
  scaleColour,
  scaleLabels,
} from "./councilData";
import "./CouncilMap.css";

const { width: WIDTH, height: HEIGHT } = COUNCIL_SHAPES;
const HATCH_ID = "council-withheld-hatch";
const MAX_ZOOM = 6;
const VIEWS = [
  { value: "map", label: "Map" },
  { value: "table", label: "Table" },
];
const SHOW_AS = [
  { value: "absolute", label: COUNCIL_METRICS.avg_change_gbp.label },
  { value: "relative", label: COUNCIL_METRICS.pct_change.label },
];
const IDENTITY = { k: 1, x: 0, y: 0 };

/** A transform kept inside the map: never smaller than the whole, never panned off it. */
function clampView({ k, x, y }) {
  const scale = Math.max(1, Math.min(MAX_ZOOM, k));
  return {
    k: scale,
    x: Math.min(0, Math.max(WIDTH - WIDTH * scale, x)),
    y: Math.min(0, Math.max(HEIGHT - HEIGHT * scale, y)),
  };
}

/** Zoom by `factor` about the map's centre. */
function zoomAbout(view, factor) {
  const k = Math.max(1, Math.min(MAX_ZOOM, view.k * factor));
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  return clampView({ k, x: cx - ((cx - view.x) / view.k) * k, y: cy - ((cy - view.y) / view.k) * k });
}

/** The view that shows a council's box at about half the map's size. */
function viewOf(box) {
  const [x0, y0, x1, y1] = box;
  const k = Math.max(1, Math.min(MAX_ZOOM, 0.5 * Math.min(WIDTH / Math.max(1, x1 - x0), HEIGHT / Math.max(1, y1 - y0))));
  return clampView({ k, x: WIDTH / 2 - k * ((x0 + x1) / 2), y: HEIGHT / 2 - k * ((y0 + y1) / 2) });
}

const fillOf = (entry, metric) =>
  entry.status === "withheld" ? `url(#${HATCH_ID})` : entry.status === "none" ? CHART_COLOURS.noData : scaleColour(entry.value, COUNCIL_METRICS[metric].extent);

const shownText = (entry, metric) =>
  entry.status === "withheld" ? WITHHELD : entry.status === "none" ? "No figure" : formatCouncilValue(entry.value, metric);

function ZoomButton({ label, onClick, children }) {
  return (
    <Tip content={label}>
      <button type="button" className="zoom-control-btn" onClick={onClick} aria-label={label}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {children}
        </svg>
      </button>
    </Tip>
  );
}

/** The scale below the map: the gradient with its three labels, then the textures in use. */
function CouncilKey({ metric, values }) {
  const [low, zero, high] = scaleLabels(metric);
  const withheld = values.some((v) => v.status === "withheld");
  const none = values.some((v) => v.status === "none");
  return (
    <div className="council-key" data-testid="council-key">
      <div className="council-key-scale">
        <span className="council-key-bar" style={{ background: SCALE_GRADIENT }} aria-hidden="true" />
        <span className="council-key-labels">
          <span>{low}</span>
          <span>{zero}</span>
          <span>{high}</span>
        </span>
      </div>
      {withheld && (
        <span className="council-key-chip">
          <span className="council-key-swatch is-withheld" aria-hidden="true" />
          Withheld
        </span>
      )}
      {none && (
        <span className="council-key-chip">
          <span className="council-key-swatch is-none" aria-hidden="true" />
          No figure
        </span>
      )}
    </div>
  );
}

/**
 * Impact by council area: the Autumn Budget 2026 dashboard's constituency
 * map (ConstituencyMap.jsx there) for Scotland's 32 councils. A map of the
 * council areas, each shaded by the average change in household income from
 * the selected policies, or the same figures as a table; a search that
 * picks a council (and zooms to it) or filters the table; zoom buttons; a
 * card for the chosen council; the CSV and images. A withheld council is
 * hatched with no colour, since on a map a colour reads as a value. The
 * shapes are drawn once, projected in advance (scripts/build_council_shapes.py),
 * so the page needs no map library.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - results.json council_impact
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year
 * @param {boolean} [props.placeholder] - The figures are the pre-release file's
 */
export default function CouncilMapCard({ rows = [], selected, year, placeholder = false }) {
  const chartRef = useRef(null);
  const plotRef = useRef(null);
  const svgRef = useRef(null);
  const [option, setOption] = useState("absolute");
  const [view, setView] = useState("map");
  const [chosen, setChosen] = useState(null);
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(IDENTITY);
  const drag = useRef(null);
  const metric = metricFor(option);
  const selectedIds = useMemo(() => selected.map((m) => m.id), [selected]);
  const values = useMemo(() => councilValues(rows, selectedIds, year.year, metric), [rows, selectedIds, year.year, metric]);
  // Selected policies with no council figures add nothing: say which
  const leftOut = leftOutNote(withoutCouncilFigures(rows, selected, year.year), year.label);
  // What a selected policy's council figures need said beside them
  const notes = useMemo(() => councilNotes(selectedIds), [selectedIds]);
  const byCode = useMemo(() => new Map(values.map((v) => [v.code, v])), [values]);
  // Each policy's own figure in a council, for the hover and the card: its name, its colour, and "withheld" where
  // its figure there is withheld and left out of the council's figure
  const measureOf = useMemo(() => new Map(selected.map((m) => [m.id, m])), [selected]);
  const nameOf = (id) => shortNameOf(measureOf.get(id)) || id;
  const hasBreakdown = (entry) => entry.status === "shown" && (entry.parts.length > 1 || entry.leftOut.length > 0);
  const partText = (part) => (part.withheld ? WITHHELD : formatCouncilValue(part.value, metric));
  const figureName = (entry) => (isPartialCouncil(entry) ? `${COUNCIL_METRICS[metric].label}, figures shown` : COUNCIL_METRICS[metric].label);
  // The withheld policies, each with the number of councils whose figure leaves it out
  const leftOutCounts = selected
    .map((m) => ({ id: m.id, councils: values.filter((v) => v.leftOut.includes(m.id)).length }))
    .filter((entry) => entry.councils > 0);
  const partialNote = leftOutCounts.length
    ? `Withheld, so left out of the council's figure: ${leftOutCounts.map((e) => `${nameOf(e.id)} in ${e.councils} council${e.councils === 1 ? "" : "s"}`).join("; ")}.`
    : null;
  const published = hasCouncilFigures(rows, year.year);
  const { tip, handlers, hide } = useFloatingTooltip(plotRef, `${year.year}-${metric}-${selectedIds.join(",")}`);
  const title = `Impact by council area, ${year.label}`;
  const onMap = view === "map";
  const card = chosen ? byCode.get(chosen) : null;


  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return [];
    return values.filter((v) => v.name.toLowerCase().includes(text) || v.code.toLowerCase() === text);
  }, [query, values]);

  const choose = (code) => {
    setChosen(code);
    const shape = COUNCIL_SHAPES.councils.find((c) => c.code === code);
    if (shape) setZoom(viewOf(shape.box));
  };
  // Focus follows what opened a council's card: a search pick moves it into
  // the card and Close or Escape returns it to the search; Enter on a council
  // returns it to that council; a pointer leaves it where it is, unless it
  // was in the card, when it goes to the council
  const searchRef = useRef(null);
  const searchBoxRef = useRef(null);
  const closeRef = useRef(null);
  const cardRef = useRef(null);
  const opener = useRef(null);
  const councilPath = (code) => svgRef.current?.querySelector(`path[data-code="${code}"]`);
  const closeCard = () => {
    const from = opener.current;
    const inCard = Boolean(cardRef.current?.contains(document.activeElement));
    opener.current = null;
    setChosen(null);
    if (from?.via === "search") searchRef.current?.focus();
    else if (from?.via === "keyboard" || inCard) councilPath(from?.code ?? chosen)?.focus();
  };

  // Escape closes the chosen council's card, focus back to what opened it:
  // only from the map, the card or the search (or with nothing focused), so
  // Escape on another control (a list, a zoom button's tip) stays with it
  useEffect(() => {
    if (!chosen || !onMap) return undefined;
    const close = (event) => {
      if (event.key !== "Escape") return;
      const active = document.activeElement;
      const here = [svgRef, cardRef, searchBoxRef].some((ref) => ref.current?.contains(active));
      if (here || !active || active === document.body) closeCard();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  });

  // On a phone the card opens under the map: bring it into view
  useEffect(() => {
    if (chosen && window.matchMedia?.("(max-width: 480px)")?.matches) cardRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [chosen]);

  // Drag to pan once zoomed in; a drag is not a click
  const toUnits = () => {
    const box = svgRef.current?.getBoundingClientRect();
    return box && box.width ? WIDTH / box.width : 1;
  };
  const onPointerDown = (event) => {
    if (zoom.k === 1) return;
    drag.current = { x: event.clientX, y: event.clientY, from: zoom, moved: false };
  };
  const onPointerMove = (event) => {
    const start = drag.current;
    if (!start) return;
    const dx = (event.clientX - start.x) * toUnits();
    const dy = (event.clientY - start.y) * toUnits();
    if (Math.hypot(dx, dy) > 3) start.moved = true;
    if (start.moved) setZoom(clampView({ ...start.from, x: start.from.x + dx, y: start.from.y + dy }));
  };
  const endDrag = () => {
    window.setTimeout(() => {
      drag.current = null;
    }, 0);
  };

  const rankedForTable = useMemo(() => {
    const ranked = rankCouncils(values);
    const text = query.trim().toLowerCase();
    return text ? ranked.filter((v) => v.name.toLowerCase().includes(text)) : ranked;
  }, [values, query]);

  const controls = (
    <div className="map-top-bar">
      <ControlBar
        name="Impact by council area"
        options={[
          { label: "Show the change as", value: option, onChange: setOption, options: SHOW_AS },
          { label: "View", value: view, onChange: setView, options: VIEWS },
        ]}
      />
      <div className="map-search-section">
        <div className="search-container" ref={searchBoxRef}>
          <input
            ref={searchRef}
            type="search"
            className="constituency-search"
            aria-label={onMap ? "Search or select a council area" : "Filter the council areas"}
            placeholder={onMap ? "Search or select a council area" : "Filter the council areas"}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            disabled={!published}
          />
          {onMap && matches.length > 0 && (
            <div className="search-results">
              {matches.slice(0, 8).map((match) => (
                <button
                  key={match.code}
                  type="button"
                  className="search-result-item"
                  onClick={() => {
                    setQuery("");
                    opener.current = { via: "search", code: match.code };
                    choose(match.code);
                    // After the card renders, even when this council was open already
                    requestAnimationFrame(() => closeRef.current?.focus());
                  }}
                >
                  <div className="result-name">{match.name}</div>
                  <div className="result-value">{shownText(match, metric)}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const download = published
    ? {
        chartRef,
        name: `impact-by-council-${option}-${year.year}`,
        csv: () => councilCsv(values, { metric, title, placeholder, leftOut, nameOf }),
        image: onMap,
        exportOptions: {
          title,
          description: COUNCIL_INFO.shows,
          // The image's key has three swatches: what it cannot show goes under the map
          notes: [
            values.some((v) => v.status === "withheld") && `Hatched: withheld (${values.filter((v) => v.status === "withheld").length} of ${values.length} councils).`,
            partialNote,
            leftOut,
          ].filter(Boolean),
          legendItems: [
            { color: CHART_COLOURS.mapGain, label: "Gain" },
            { color: CHART_COLOURS.grid, label: "Little or no change" },
            { color: CHART_COLOURS.loss, label: "Loss" },
          ],
          logo: CHART_LOGO,
          svgSelector: "svg.council-map-svg",
        },
      }
    : null;

  const ariaSummary = rankCouncils(values)
    .map((v) => `${v.name} ${shownText(v, metric)}`)
    .join("; ");

  return (
    <ChartCard
      icon="map"
      title={title}
      description={
        published
          ? [councilSentence(values, metric, year.label), partialNote, leftOut, ...notes].filter(Boolean).join(" ")
          : "Average change in household income in each council area of Scotland."
      }
      controls={controls}
      download={download}
      downloadDisabledReason="Nothing to download until the model has run"
      chartRef={chartRef}
      className="council-map-card"
      testId="council-map"
      legend={published && onMap ? <CouncilKey metric={metric} values={values} /> : null}
      info={published ? { info: { ...COUNCIL_INFO, caveats: [...COUNCIL_INFO.caveats, ...notes] }, year: year.year } : null}
    >
      {!published ? (
        <NotAvailable kind="pending" height={360} />
      ) : onMap ? (
        <div className="map-canvas council-map-canvas" ref={plotRef}>
          <div className="council-map-plot">
            <svg
              ref={svgRef}
              className="council-map-svg"
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              // A group, not an image: each council is a button a keyboard can reach
              role="group"
              aria-label={`Map of the average change in household income by council area, ${year.label}: ${ariaSummary}.`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerLeave={endDrag}
              onClick={(event) => {
                if (event.target === event.currentTarget && !drag.current?.moved) setChosen(null);
              }}
              style={{ cursor: zoom.k > 1 ? "grab" : "default" }}
            >
              <defs>
                <pattern id={HATCH_ID} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="6" height="6" fill={CHART_COLOURS.surface} />
                  <line x1="0" y1="0" x2="0" y2="6" stroke={CHART_COLOURS.hatchLine} strokeWidth="2" />
                </pattern>
              </defs>
              <g transform={`translate(${zoom.x} ${zoom.y}) scale(${zoom.k})`}>
                {COUNCIL_SHAPES.councils.map((shape) => {
                  const entry = byCode.get(shape.code);
                  return (
                    <path
                      key={shape.code}
                      d={shape.d}
                      fillRule="evenodd"
                      className={`council-path${chosen === shape.code ? " is-chosen" : ""}`}
                      data-code={shape.code}
                      data-status={entry.status}
                      fill={fillOf(entry, metric)}
                      stroke={chosen === shape.code ? CHART_COLOURS.ink : CHART_COLOURS.surface}
                      strokeWidth={chosen === shape.code ? 1.6 : 0.6}
                      vectorEffect="non-scaling-stroke"
                      {...handlers(
                        shape.code,
                        <TooltipRows
                          label={entry.name}
                          note="Click for the detail"
                          rows={[
                            { key: "value", name: figureName(entry), text: shownText(entry, metric), color: "transparent" },
                            ...(hasBreakdown(entry)
                              ? entry.parts.map((part) => ({
                                  key: part.id,
                                  name: nameOf(part.id),
                                  text: partText(part),
                                  color: measureOf.get(part.id)?.color ?? "transparent",
                                }))
                              : []),
                          ]}
                        />,
                      )}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (drag.current?.moved) return;
                        hide();
                        opener.current = { via: "pointer", code: shape.code };
                        setChosen(shape.code === chosen ? null : shape.code);
                      }}
                      tabIndex={0}
                      role="button"
                      aria-label={`${entry.name}: ${shownText(entry, metric)}`}
                      aria-pressed={chosen === shape.code}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          if (shape.code === chosen) {
                            // Its own key closes it: focus stays on this council
                            opener.current = null;
                            closeCard();
                          } else {
                            opener.current = { via: "keyboard", code: shape.code };
                            setChosen(shape.code);
                          }
                        }
                      }}
                    />
                  );
                })}
              </g>
            </svg>
          </div>
          <div className="map-controls-container">
            <div className="zoom-controls">
              <ZoomButton label="Zoom in" onClick={() => setZoom((z) => zoomAbout(z, 1.5))}>
                <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="2" />
                <path d="M10 7V13M7 10H13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                <path d="M15 15L20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </ZoomButton>
              <ZoomButton label="Zoom out" onClick={() => setZoom((z) => zoomAbout(z, 1 / 1.5))}>
                <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="2" />
                <path d="M7 10H13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                <path d="M15 15L20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </ZoomButton>
              <ZoomButton label="Reset zoom" onClick={() => setZoom(IDENTITY)}>
                <path d="M21 12C21 16.97 16.97 21 12 21C7.03 21 3 16.97 3 12C3 7.03 7.03 3 12 3C14.83 3 17.35 4.3 19 6.34" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                <path d="M21 3V8H16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </ZoomButton>
            </div>
          </div>
          {card && (
            <div
              ref={cardRef}
              className="constituency-tooltip seat-card council-card"
              role="dialog"
              aria-label={`${card.name}, ${year.label}`}
              aria-describedby="council-card-figure"
              aria-live="polite"
            >
              <button
                ref={closeRef}
                type="button"
                className="tooltip-close"
                aria-label="Close"
                onClick={closeCard}
              >
                ×
              </button>
              <h4>{card.name}</h4>
              {card.status === "shown" ? (
                <>
                  <p className="seat-card-headline" id="council-card-figure">
                    <span className="seat-card-value" style={{ color: card.value < 0 ? CHART_COLOURS.lossText : card.value > 0 ? CHART_COLOURS.gainText : undefined }}>
                      {formatCouncilValue(card.value, metric)}
                    </span>
                  </p>
                  <p className="seat-card-label">{COUNCIL_METRICS[metric].unit}</p>
                  {hasBreakdown(card) && (
                    <dl className="council-card-parts" data-testid="council-card-parts">
                      {card.parts.map((part) => (
                        <div key={part.id} className="council-card-part">
                          <dt>{nameOf(part.id)}</dt>
                          <dd className={part.withheld ? "withheld" : undefined}>{partText(part)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {isPartialCouncil(card) && (
                    <p className="seat-card-note">The figure adds the policies shown. A withheld policy rests on too few survey households here and is left out.</p>
                  )}
                </>
              ) : card.status === "withheld" ? (
                <p className="seat-card-status withheld" id="council-card-figure">Withheld{card.reason ? `: ${card.reason}` : ""}</p>
              ) : (
                <p className="seat-card-status" id="council-card-figure">No figure for this council in {year.label}.</p>
              )}
              <p className="seat-card-region">ONS code {card.code}</p>
            </div>
          )}
          <FloatingTooltip tip={tip} />
        </div>
      ) : (
        <div className="comparison-table-wrapper council-table-wrapper">
          <table className="comparison-table council-table" data-testid="council-table">
            <thead>
              <tr>
                <th scope="col">Council area</th>
                <th scope="col" className="num">
                  {COUNCIL_METRICS[metric].label}
                </th>
              </tr>
            </thead>
            <tbody>
              {rankedForTable.map((entry, index) => (
                <tr key={entry.code} className={`row-band${index % 2 === 0 ? " is-banded" : ""}`}>
                  <td className="policy-name-cell">{entry.name}</td>
                  <td className={`value-cell${entry.status === "withheld" ? " withheld" : entry.status === "none" ? " is-none" : ""}`}>
                    {shownText(entry, metric)}
                    {isPartialCouncil(entry) ? " *" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rankedForTable.length === 0 && <p className="comparison-table-note">No council area matches “{query}”.</p>}
          {values.some((v) => v.status === "withheld") && (
            <p className="comparison-table-note">Withheld: the figure rests on too few survey households to publish, or would give a withheld figure back.</p>
          )}
          {partialNote && <p className="comparison-table-note" data-testid="council-partial-note">* {partialNote}</p>}
        </div>
      )}
    </ChartCard>
  );
}
