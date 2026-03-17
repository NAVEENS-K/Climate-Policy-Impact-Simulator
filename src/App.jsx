// Climate Policy Impact Simulator — App.jsx
// npm install recharts bootstrap
//
// ── Simulation redesign ───────────────────────────────────────────────────────
// Global emissions (~37 GtCO₂/yr) are split into 4 independent sectors:
//
//   Sector              Share   Controlled by
//   ──────────────────────────────────────────────────────────────────
//   Energy / Power       34%    Renewable Energy % slider
//   Transport            16%    EV Adoption % slider
//   Land use / Forests   12%    Deforestation Rate slider
//   Industry + Other     38%    Carbon Tax slider (economy-wide price signal)
//
// Each slider drives its own sector's annual trajectory.
// Total emissions = sum of all 4 sectors each year.
// Temperature is derived from cumulative carbon budget (TCRE approach).
//
// ── Data sources (free, no API key) ──────────────────────────────────────────
//   CO₂ seed      → OWID/GCP  owid-public.owid.io/data/co2/owid-co2-data.json
//   Renewables %  → OWID/EI   owid-public.owid.io/data/energy/owid-energy-data.json
//   EV share      → IEA 2024  hardcoded 18% (IEA has no free JSON API)
//   Deforestation → World Bank AG.LND.FRST.ZS annual delta

import { useState, useMemo, useEffect, useRef } from "react";
import "bootstrap/dist/css/bootstrap.min.css";
import {
  LineChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";

// ─── Fallback seeds ───────────────────────────────────────────────────────────
const FALLBACK = {
  totalEmissions:  37.4,   // GtCO₂/yr total — GCP 2023
  renewables:      14.0,   // % primary energy — IEA/EI 2023
  ev:              18.0,   // % new car sales share — IEA 2024 (no free API)
  deforestation:   0.25,   // % annual forest loss — World Bank/FAO 2022
  emissionsYear:   2023,
  renewablesYear:  2023,
  deforestYear:    2022,
};

// ─── Sector emission shares of total global CO₂ (IPCC AR6 approximate) ───────
const SECTOR_SHARES = {
  energy:    0.34,   // electricity & heat — driven by renewables
  transport: 0.16,   // road transport — driven by EV adoption
  land:      0.12,   // land use / forestry — driven by deforestation rate
  industry:  0.38,   // industry, buildings, other — driven by carbon tax
};

// ─── API endpoints ────────────────────────────────────────────────────────────
const OWID_CO2_URL    = "https://owid-public.owid.io/data/co2/owid-co2-data.json";
const OWID_ENERGY_URL = "https://owid-public.owid.io/data/energy/owid-energy-data.json";
const WB_FOREST_URL   =
  "https://api.worldbank.org/v2/country/WLD/indicator/AG.LND.FRST.ZS" +
  "?format=json&mrv=5&per_page=5";

const C = { teal: "#0d9488", blue: "#2563eb", amber: "#d97706", red: "#dc2626", purple: "#7c3aed" };

// ─── Sector-based Simulation Engine ──────────────────────────────────────────
/**
 * simulate(policy, seed) → [{ year, emissions, temperature, bysector }, …]
 *
 * Sector-based emissions model (IPCC AR6 sector shares):
 *
 *   INDUSTRY  38% → Carbon Tax:    $0 = no change, $200/t = −5%/yr
 *   ENERGY    34% → Renewables %:  0% = no change, 100%  = −6%/yr
 *   TRANSPORT 16% → EV Adoption:   fleet turnover model, ~15-yr cycle
 *   LAND      12% → Deforestation: positive = source, negative = sink
 *
 * Temperature model (calibrated annual delta):
 *   Anchored at BASE_TEMP = 1.15°C (NASA GISS 2024 observed).
 *   Each year adds a delta based on how far current emissions deviate
 *   from a "holding-steady" reference of ~37 GtCO₂/yr.
 *
 *   Calibration targets (no-action baseline, ~37 Gt/yr flat):
 *     2030 → ~1.3°C   (+0.15 over 6 yrs  → ~0.025°C/yr)
 *     2040 → ~1.5°C   (+0.35 over 16 yrs → ~0.022°C/yr avg)
 *     2050 → ~1.8°C   (+0.65 over 26 yrs → ~0.025°C/yr avg)
 *
 *   Formula per year:
 *     ratio   = thisYearEmissions / seed.totalEmissions   (1.0 = no change)
 *     tempDelta = BASE_ANNUAL_WARMING * ratio
 *     temp += tempDelta
 *
 *   BASE_ANNUAL_WARMING = 0.025°C/yr at baseline emissions.
 *   If emissions are halved → ratio=0.5 → 0.0125°C/yr added (still warming, slower).
 *   If net-zero → ratio≈0   → ~0°C/yr added (temperature plateaus).
 *   If reforestation drives negative → temp can slowly decline.
 *
 *   This keeps 2050 in the scientifically plausible 1.4–2.0°C range
 *   under realistic policy scenarios. No runaway to 400°C possible.
 */
function simulate({ carbonTax, renewables, ev, deforestation }, seed) {
  const total = seed.totalEmissions;

  // Starting sector emissions from total × IPCC sector shares
  let eEnergy    = total * SECTOR_SHARES.energy;
  let eTransport = total * SECTOR_SHARES.transport;
  let eLand      = total * SECTOR_SHARES.land;
  let eIndustry  = total * SECTOR_SHARES.industry;

  // EV fleet share starts at ~3% (current global car fleet)
  let evFleet = 0.03;

  // Temperature: anchored at observed 1.15°C, grows by calibrated annual delta
  const BASE_TEMP           = 1.15;  // °C — NASA GISS 2024
  const BASE_ANNUAL_WARMING = 0.025; // °C/yr at baseline emissions (~37 Gt/yr)
  let temp = BASE_TEMP;

  const results = [];

  for (let year = 2024; year <= 2050; year++) {

    // ── ENERGY: renewables-driven annual decline ──────────────────────────────
    const renewableDeclineRate = (renewables / 100) * 0.06; // 0–6%/yr
    eEnergy = Math.max(0, eEnergy * (1 - renewableDeclineRate));

    // ── TRANSPORT: EV fleet turnover model ───────────────────────────────────
    // 1/15 of fleet replaced per year; new purchases are ev% electric
    const fleetTurnover = 1 / 15;
    evFleet = evFleet * (1 - fleetTurnover) + (ev / 100) * fleetTurnover;
    eTransport = Math.max(0, (total * SECTOR_SHARES.transport) * (1 - evFleet));

    // ── LAND: deforestation rate → emissions or sink ──────────────────────────
    // At baseline deforest rate → full land emissions
    // At 0%/yr → 50% of land emissions remain (degraded land still emits)
    // Negative (reforestation) → net sink up to −50% of baseline land emissions
    const landBaseline = total * SECTOR_SHARES.land;
    const landFactor   = 0.5 + (deforestation / (FALLBACK.deforestation * 4)) * 0.5;
    eLand = landBaseline * Math.max(-0.5, Math.min(1.5, landFactor));

    // ── INDUSTRY: carbon tax price signal → annual decarbonisation ────────────
    const taxDeclineRate = (carbonTax / 200) * 0.05; // 0–5%/yr
    eIndustry = Math.max(0, eIndustry * (1 - taxDeclineRate));

    // ── TOTAL ─────────────────────────────────────────────────────────────────
    const totalEmissions = eEnergy + eTransport + eLand + eIndustry;

    // ── TEMPERATURE: calibrated annual delta, anchored at 1.15°C ─────────────
    // ratio = how emissions this year compare to the seed baseline.
    // At full baseline → adds 0.025°C. At net-zero → adds ~0°C. No runaway.
    const ratio = totalEmissions / total;
    temp = Math.max(BASE_TEMP, temp + BASE_ANNUAL_WARMING * ratio);
    const tempRounded = parseFloat(temp.toFixed(3));

    results.push({
      year,
      emissions:   parseFloat(totalEmissions.toFixed(2)),
      temperature: tempRounded,
      bysector: {
        energy:    parseFloat(eEnergy.toFixed(2)),
        transport: parseFloat(eTransport.toFixed(2)),
        land:      parseFloat(eLand.toFixed(2)),
        industry:  parseFloat(eIndustry.toFixed(2)),
      },
    });
  }
  return results;
}

// ─── useLiveSeed hook ─────────────────────────────────────────────────────────
function useLiveSeed() {
  const [seed,     setSeed]     = useState({ ...FALLBACK });
  const [statuses, setStatuses] = useState({
    emissions:     "loading",
    renewables:    "loading",
    ev:            "static",
    deforestation: "loading",
  });

  const update = (key, val) => setSeed(p => ({ ...p, [key]: val }));
  const setStatus = (key, s) => setStatuses(p => ({ ...p, [key]: s }));

  useEffect(() => {
    let alive = true;

    // CO₂ total emissions → seed.totalEmissions
    (async () => {
      try {
        const res  = await fetch(OWID_CO2_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const data = json?.World?.data;
        const latest = [...(data ?? [])].reverse().find(d => d.co2 > 0);
        if (!latest) throw new Error("no co2");
        if (alive) {
          update("totalEmissions", parseFloat(latest.co2.toFixed(2)));
          update("emissionsYear",  latest.year);
          setStatus("emissions", "live");
        }
      } catch (e) {
        console.warn("CO₂ fetch:", e.message);
        if (alive) setStatus("emissions", "fallback");
      }
    })();

    // Renewables share → seed.renewables
    (async () => {
      try {
        const res  = await fetch(OWID_ENERGY_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const data = json?.World?.data;
        const latest = [...(data ?? [])].reverse().find(d => d.renewables_share_energy > 0);
        if (!latest) throw new Error("no renewables");
        if (alive) {
          update("renewables",     parseFloat(latest.renewables_share_energy.toFixed(1)));
          update("renewablesYear", latest.year);
          setStatus("renewables", "live");
        }
      } catch (e) {
        console.warn("Renewables fetch:", e.message);
        if (alive) setStatus("renewables", "fallback");
      }
    })();

    // Forest area → derive annual deforestation %
    (async () => {
      try {
        const res     = await fetch(WB_FOREST_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json    = await res.json();
        const entries = (json?.[1] ?? []).filter(d => d.value !== null);
        if (entries.length < 2) throw new Error("insufficient data");
        entries.sort((a, b) => +a.date - +b.date);
        const older = entries[entries.length - 2];
        const newer = entries[entries.length - 1];
        const annualLoss = parseFloat((-(newer.value - older.value)).toFixed(3));
        if (alive) {
          update("deforestation", annualLoss);
          update("deforestYear",  +newer.date);
          setStatus("deforestation", "live");
        }
      } catch (e) {
        console.warn("Forest fetch:", e.message);
        if (alive) setStatus("deforestation", "fallback");
      }
    })();

    return () => { alive = false; };
  }, []);

  return { seed, statuses };
}

// ─── UI Components ────────────────────────────────────────────────────────────

function DataPill({ status, source, year }) {
  const cfg = {
    loading:  { bg: "#e9ecef", color: "#6c757d", dot: "⏳" },
    live:     { bg: "#d1fae5", color: "#065f46", dot: "🟢" },
    fallback: { bg: "#fff3cd", color: "#856404", dot: "⚠️" },
    static:   { bg: "#e0e7ff", color: "#3730a3", dot: "📌" },
  }[status];
  const label = status === "live"    ? `${source} (${year})`
              : status === "loading" ? "loading…"
              : status === "static"  ? `${source} — no free API`
              :                        "using estimate";
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      background: cfg.bg, color: cfg.color,
      fontSize: "0.67rem", fontWeight: 500,
      padding: "2px 8px", borderRadius: 5,
    }}>
      {cfg.dot} {label}
    </span>
  );
}

function ControlSlider({ label, unit, min, max, step, value, onChange, accent, pill, hint }) {
  return (
    <div className="mb-4">
      <div className="d-flex justify-content-between align-items-start mb-1">
        <div>
          <label className="form-label fw-semibold mb-0 small text-secondary d-block">{label}</label>
          <div className="d-flex align-items-center gap-2 mt-1">{pill}</div>
        </div>
        <span className="badge rounded-pill px-3 py-1 fw-bold ms-2"
          style={{ background: accent, fontSize: "0.82rem", minWidth: 76, textAlign: "center", flexShrink: 0 }}>
          {typeof value === "number" ? value.toFixed(step < 1 ? (step < 0.1 ? 2 : 1) : 0) : value}{unit}
        </span>
      </div>
      <input type="range" className="form-range"
        min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        style={{ accentColor: accent }} />
      <div className="d-flex justify-content-between" style={{ fontSize: "0.68rem", color: "#adb5bd" }}>
        <span>{min}{unit}</span>
        {hint && <span style={{ color: "#94a3b8", fontStyle: "italic" }}>{hint}</span>}
        <span>{max}{unit}</span>
      </div>
    </div>
  );
}

function ChartPanel({ title, dataKey, unit, defaultData, userData, color }) {
  const chartData = defaultData.map((d, i) => ({
    year:    d.year,
    default: d[dataKey],
    user:    userData[i]?.[dataKey],
  }));
  return (
    <div className="mb-4">
      <h6 className="fw-semibold text-muted mb-2"
        style={{ fontSize: "0.85rem", letterSpacing: "0.04em", textTransform: "uppercase" }}>
        {title}
      </h6>
      <ResponsiveContainer width="100%" height={210}>
        <LineChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
          <XAxis dataKey="year" tick={{ fontSize: 11, fill: "#6c757d" }}
            tickLine={false} axisLine={{ stroke: "#dee2e6" }} />
          <YAxis tick={{ fontSize: 11, fill: "#6c757d" }} tickLine={false}
            axisLine={false} unit={unit} width={54} />
          <Tooltip
            contentStyle={{ fontSize: 12, border: "1px solid #dee2e6", borderRadius: 8, boxShadow: "0 2px 8px rgba(0,0,0,.07)" }}
            labelStyle={{ fontWeight: 600, color: "#343a40" }}
            formatter={(v, n) => [`${v}${unit}`, n === "default" ? "Live Baseline" : "Your Scenario"]}
          />
          <Legend iconType="circle" iconSize={8}
            formatter={v => v === "default" ? "Live Baseline" : "Your Scenario"}
            wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="default" stroke="#adb5bd" strokeWidth={2}
            strokeDasharray="5 4" dot={false} activeDot={{ r: 4 }} />
          <Line type="monotone" dataKey="user" stroke={color} strokeWidth={2.5}
            dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: "#fff" }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function MetricBadge({ label, value, icon, color, sub }) {
  return (
    <div className="rounded-3 p-3 d-flex flex-column align-items-start"
      style={{ background: `${color}12`, border: `1.5px solid ${color}30`, flex: 1, minWidth: 0 }}>
      <span style={{ fontSize: "1.3rem" }}>{icon}</span>
      <div className="fw-bold mt-1" style={{ color, fontSize: "1.1rem", lineHeight: 1.2 }}>{value}</div>
      <div className="text-muted" style={{ fontSize: "0.72rem", marginTop: 2 }}>{label}</div>
      {sub && <div style={{ fontSize: "0.67rem", color: "#94a3b8", marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

// Sector bar — shows 2050 sector breakdown vs baseline
function SectorBar({ label, userVal, baseVal, color }) {
  const pct     = Math.min(100, (userVal / (baseVal || 1)) * 100);
  const change  = parseFloat((userVal - baseVal).toFixed(2));
  const improved = change < 0;
  return (
    <div className="mb-2">
      <div className="d-flex justify-content-between mb-1" style={{ fontSize: "0.75rem" }}>
        <span className="text-muted fw-semibold">{label}</span>
        <span style={{ color: improved ? C.teal : C.red, fontWeight: 600 }}>
          {userVal.toFixed(1)} Gt
          <span style={{ fontWeight: 400, marginLeft: 4, color: "#94a3b8" }}>
            ({improved ? "" : "+"}{change} vs baseline)
          </span>
        </span>
      </div>
      <div style={{ height: 6, background: "#e9ecef", borderRadius: 4, overflow: "hidden" }}>
        <div style={{
          width: `${pct}%`, height: "100%", borderRadius: 4,
          background: improved ? C.teal : color,
          transition: "width 0.3s ease",
        }} />
      </div>
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function App() {
  const { seed, statuses } = useLiveSeed();
  const touched = useRef({ renewables: false, ev: false, deforestation: false });

  const [carbonTax,     setCarbonTax]     = useState(20);
  const [renewables,    setRenewables]    = useState(FALLBACK.renewables);
  const [ev,            setEv]            = useState(FALLBACK.ev);
  const [deforestation, setDeforestation] = useState(FALLBACK.deforestation);

  // Sync sliders to live seed only if user hasn't manually touched them
  useEffect(() => { if (!touched.current.renewables)    setRenewables(seed.renewables);    }, [seed.renewables]);
  useEffect(() => { if (!touched.current.deforestation) setDeforestation(seed.deforestation); }, [seed.deforestation]);

  const baselinePolicy = useMemo(() => ({
    carbonTax: 20, renewables: seed.renewables, ev: seed.ev, deforestation: seed.deforestation,
  }), [seed]);

  const defaultScenario = useMemo(() => simulate(baselinePolicy, seed), [baselinePolicy, seed]);
  const userScenario    = useMemo(
    () => simulate({ carbonTax, renewables, ev, deforestation }, seed),
    [carbonTax, renewables, ev, deforestation, seed]
  );

  // Derived KPIs
  const netZeroYear = useMemo(() => {
    const f = userScenario.find(d => d.emissions <= 1);
    return f ? f.year : "Not by 2050";
  }, [userScenario]);

  const last        = userScenario[userScenario.length - 1];
  const lastDefault = defaultScenario[defaultScenario.length - 1];
  const temp2050    = last?.temperature.toFixed(2) ?? "—";
  const emis2050    = last?.emissions ?? "—";
  const saved2050   = lastDefault && last
    ? parseFloat((lastDefault.emissions - last.emissions).toFixed(2))
    : 0;

  function handleReset() {
    touched.current = { renewables: false, ev: false, deforestation: false };
    setCarbonTax(20);
    setRenewables(seed.renewables);
    setEv(seed.ev);
    setDeforestation(seed.deforestation);
  }

  return (
    <div style={{ background: "#f8fafc", minHeight: "100vh", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>

      {/* ── Header ── */}
      <header style={{
        background: "linear-gradient(135deg, #064e3b 0%, #065f46 50%, #0f4c81 100%)",
        color: "#fff", padding: "2rem 0 1.6rem", borderBottom: "4px solid #10b981",
      }}>
        <div className="container-xl">
          <div className="d-flex align-items-start gap-3 title">
            {/* <span style={{ fontSize: "2.4rem" }}>🌍</span> */}
            <div>
              <h1 className="mb-0 fw-bold" style={{ fontSize: "1.6rem", letterSpacing: "-0.01em" }}>
                Climate Policy Impact Simulator
              </h1>
              <p className="mb-0 mt-1" style={{ opacity: 0.75, fontSize: "0.9rem" }}>
                Each lever controls a distinct emissions sector — see how they combine to shape 2050 outcomes
              </p>
              <div className="d-flex flex-wrap gap-2 mt-2">
                <DataPill status={statuses.emissions}     source="OWID/GCP"   year={seed.emissionsYear}  />
                <DataPill status={statuses.renewables}    source="OWID/EI"    year={seed.renewablesYear} />
                <DataPill status={statuses.ev}            source="IEA 2024"   year={2024}                />
                <DataPill status={statuses.deforestation} source="World Bank" year={seed.deforestYear}   />
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="container-xl py-4">
        <div className="row g-4">

          {/* ── Controls Panel ── */}
          <div className="col-12 col-lg-4">
            <div className="card border-0 shadow-sm h-100" style={{ borderRadius: 14 }}>
              <div className="card-header border-0 pt-3 pb-2 px-4" style={{ background: "transparent" }}>
                <h5 className="mb-0 fw-bold"
                  style={{ fontSize: "0.95rem", letterSpacing: "0.03em", textTransform: "uppercase", color: "#495057" }}>
                  🎛 Policy Controls
                </h5>
                <p className="mb-0 mt-1 text-muted" style={{ fontSize: "0.78rem" }}>
                  Each slider targets a separate sector of global emissions
                </p>
              </div>
              <div className="card-body px-4 py-3">

                {/* Sector legend */}
                <div className="rounded-3 p-3 mb-4"
                  style={{ background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: "0.72rem" }}>
                  <div className="fw-semibold text-muted mb-2" style={{ textTransform: "uppercase", letterSpacing: "0.04em", fontSize: "0.67rem" }}>
                    Emission Sectors (IPCC AR6)
                  </div>
                  {[
                    { label: "⚡ Energy / Power",       share: "34%", color: C.blue,   ctrl: "→ Renewables slider"   },
                    { label: "🚗 Transport",             share: "16%", color: C.purple, ctrl: "→ EV Adoption slider"  },
                    { label: "🌳 Land Use / Forests",   share: "12%", color: C.teal,   ctrl: "→ Deforestation slider" },
                    { label: "🏭 Industry + Other",     share: "38%", color: C.amber,  ctrl: "→ Carbon Tax slider"   },
                  ].map(({ label, share, color, ctrl }) => (
                    <div key={label} className="d-flex align-items-center gap-2 mb-1">
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: color, flexShrink: 0, display: "inline-block" }} />
                      <span className="text-muted">{label}</span>
                      <span className="ms-auto fw-bold" style={{ color }}>{share}</span>
                      <span style={{ color: "#94a3b8", fontSize: "0.65rem" }}>{ctrl}</span>
                    </div>
                  ))}
                </div>

                {/* Carbon Tax → Industry sector */}
                <ControlSlider
                  label="🏭 Carbon Tax (Industry + Other)"
                  unit=" $/t"
                  min={0} max={200} step={1}
                  value={carbonTax} onChange={setCarbonTax}
                  accent={C.amber}
                  pill={<span style={{ fontSize: "0.67rem", color: "#94a3b8" }}>Policy variable — no live API</span>}
                  hint="38% of global emissions"
                />

                {/* Renewables → Energy sector */}
                <ControlSlider
                  label="⚡ Renewable Energy Share (Power)"
                  unit="%"
                  min={0} max={100} step={0.1}
                  value={renewables}
                  onChange={v => { touched.current.renewables = true; setRenewables(v); }}
                  accent={C.blue}
                  pill={<DataPill status={statuses.renewables} source="OWID/EI" year={seed.renewablesYear} />}
                  hint="34% of global emissions"
                />

                {/* EV → Transport sector */}
                <ControlSlider
                  label="🚗 EV Adoption (New Car Sales)"
                  unit="%"
                  min={0} max={100} step={0.5}
                  value={ev}
                  onChange={v => { touched.current.ev = true; setEv(v); }}
                  accent={C.purple}
                  pill={<DataPill status={statuses.ev} source="IEA 2024" year={2024} />}
                  hint="16% of global emissions"
                />

                {/* Deforestation → Land sector */}
                <ControlSlider
                  label="🌳 Deforestation Rate (Land Use)"
                  unit="%/yr"
                  min={-1} max={2} step={0.01}
                  value={deforestation}
                  onChange={v => { touched.current.deforestation = true; setDeforestation(v); }}
                  accent={deforestation > 0 ? C.red : C.teal}
                  pill={<DataPill status={statuses.deforestation} source="World Bank" year={seed.deforestYear} />}
                  hint="12% of global emissions"
                />

                <button
                  className="btn btn-outline-secondary btn-sm w-100 mt-1"
                  style={{ borderRadius: 8, fontSize: "0.82rem" }}
                  onClick={handleReset}
                >
                  ↺ Reset to Live Baseline
                </button>

                {/* Live seed summary */}
                <div className="mt-3 rounded-3 p-3"
                  style={{ background: "#f1f5f9", border: "1px solid #e2e8f0", fontSize: "0.73rem" }}>
                  <div className="fw-semibold text-muted mb-2"
                    style={{ textTransform: "uppercase", letterSpacing: "0.04em", fontSize: "0.67rem" }}>
                    Live Baseline Values
                  </div>
                  {[
                    { label: "Total CO₂",      value: `${seed.totalEmissions} GtCO₂/yr`, color: C.teal   },
                    { label: "Renewables",      value: `${seed.renewables}%`,              color: C.blue   },
                    { label: "EV Sales Share",  value: `${seed.ev}%`,                      color: C.purple },
                    { label: "Deforestation",   value: `${seed.deforestation}%/yr`,         color: seed.deforestation > 0 ? C.red : C.teal },
                  ].map(({ label, value, color }) => (
                    <div key={label} className="d-flex justify-content-between mt-1">
                      <span className="text-muted">{label}</span>
                      <span className="fw-bold" style={{ color }}>{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* ── Results Panel ── */}
          <div className="col-12 col-lg-8">
            <div className="card border-0 shadow-sm" style={{ borderRadius: 14 }}>
              <div className="card-header border-0 pt-3 pb-2 px-4" style={{ background: "transparent" }}>
                <h5 className="mb-0 fw-bold"
                  style={{ fontSize: "0.95rem", letterSpacing: "0.03em", textTransform: "uppercase", color: "#495057" }}>
                  Projected Outcomes (2024–2050)
                </h5>
              </div>
              <div className="card-body px-4 pt-2 pb-4">

                {/* KPI row */}
                <div className="d-flex gap-3 mb-4 flex-wrap">
                  <MetricBadge icon="🎯" label="Net Zero Year" value={netZeroYear}
                    color={typeof netZeroYear === "number" ? C.teal : C.amber} />
                  <MetricBadge icon="🌡️" label="Temp. by 2050" value={`${temp2050}°C`}
                    color={parseFloat(temp2050) < 1.5 ? C.teal : parseFloat(temp2050) < 2 ? C.amber : C.red}
                    sub="Calibrated: baseline ~1.8°C by 2050" />
                  <MetricBadge icon="💨" label="Emissions 2050" value={`${emis2050} Gt`}
                    color={C.blue} />
                  <MetricBadge
                    icon={saved2050 >= 0 ? "📉" : "📈"}
                    label="Saved vs Baseline 2050"
                    value={`${saved2050 >= 0 ? "-" : "+"}${Math.abs(saved2050)} Gt`}
                    color={saved2050 >= 0 ? C.teal : C.red}
                  />
                </div>

                {/* Emissions chart */}
                <ChartPanel
                  title="Total CO₂ Emissions (GtCO₂/yr)"
                  dataKey="emissions" unit=" Gt"
                  defaultData={defaultScenario} userData={userScenario}
                  color={C.teal}
                />

                <hr className="my-3" style={{ borderColor: "#e9ecef" }} />

                {/* Temperature chart */}
                <ChartPanel
                  title="Global Temperature Anomaly (°C above pre-industrial)"
                  dataKey="temperature" unit="°C"
                  defaultData={defaultScenario} userData={userScenario}
                  color={C.red}
                />

                <hr className="my-3" style={{ borderColor: "#e9ecef" }} />

                {/* Sector breakdown in 2050 */}
                <h6 className="fw-semibold text-muted mb-3"
                  style={{ fontSize: "0.85rem", letterSpacing: "0.04em", textTransform: "uppercase" }}>
                  Sector Breakdown in 2050
                </h6>
                {last && lastDefault && [
                  { label: "⚡ Energy / Power",     uk: last.bysector.energy,    bk: lastDefault.bysector.energy,    color: C.blue   },
                  { label: "🚗 Transport",           uk: last.bysector.transport, bk: lastDefault.bysector.transport, color: C.purple },
                  { label: "🌳 Land Use / Forests", uk: last.bysector.land,      bk: lastDefault.bysector.land,      color: C.teal   },
                  { label: "🏭 Industry + Other",   uk: last.bysector.industry,  bk: lastDefault.bysector.industry,  color: C.amber  },
                ].map(({ label, uk, bk, color }) => (
                  <SectorBar key={label} label={label} userVal={uk} baseVal={bk} color={color} />
                ))}

                <p className="text-muted mb-0 mt-3" style={{ fontSize: "0.71rem" }}>
                  <span style={{ color: "#adb5bd" }}>— — —</span>{" "}
                  Sector shares: IPCC AR6. Temperature anchored at 1.15°C (NASA GISS 2024); annual rise scales with emissions ratio — baseline reaches ~1.8°C by 2050 (IPCC AR6 intermediate scenario).
                  Baseline seeded from OWID (CO₂, renewables), IEA (EV), World Bank (forests).
                  Seeded from OWID (CO₂, renewables), IEA (EV), World Bank (forests). Illustrative model.
                </p>
              </div>
            </div>
          </div>

        </div>
      </main>
    </div>
  );
}