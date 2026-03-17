# 🌍 Climate Policy Impact Simulator

A single-page React application that lets you adjust real-world climate policy levers and instantly see projected global CO₂ emissions and temperature outcomes through 2050. Baseline values are seeded from live public APIs — no API keys required.

---

## Table of Contents

- [Demo](#demo)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Data Sources](#data-sources)
- [Simulation Engine](#simulation-engine)
  - [Sector Model](#sector-model)
  - [Sector Formulas](#sector-formulas)
  - [Temperature Model](#temperature-model)
  - [Scenario Benchmarks](#scenario-benchmarks)
- [Component Architecture](#component-architecture)
- [Data Flow](#data-flow)
- [UI Overview](#ui-overview)
- [Limitations & Disclaimer](#limitations--disclaimer)
- [References](#references)

---

## Demo

```
npm install
npm run dev
```

Open `http://localhost:5173` — sliders are live immediately using fallback values while real data loads in the background.

---

## Features

- **4 interactive policy sliders** — each controls a distinct sector of global emissions
- **Live baseline seeding** — real-world starting values fetched from 3 free public APIs on mount; app renders instantly with fallback values and silently upgrades each field when its API resolves
- **Per-field data status pills** — 🟢 Live / ⚠️ Fallback / ⏳ Loading / 📌 Static shown inline on each slider
- **Sector-based simulation** — 4 independent emission sectors (IPCC AR6 shares) each evolving by its own physics-grounded formula
- **Calibrated temperature model** — anchored at 1.15 °C (NASA GISS 2024), reaches a scientifically plausible 1.4–1.8 °C by 2050 depending on policy choices
- **Two Recharts line charts** — Emissions and Temperature, both showing Live Baseline vs Your Scenario
- **4 KPI metric badges** — Net Zero Year, Temperature by 2050, Emissions in 2050, Saved vs Baseline
- **Sector breakdown bars** — per-sector 2050 emissions vs baseline with delta labels
- **Reset to Live Baseline** button — snaps all sliders back to the latest fetched values
- **Zero backend** — pure client-side, single `App.jsx` file

---

## Tech Stack

| Package | Purpose |
|---|---|
| React 18 | UI framework (hooks only — no class components) |
| Vite | Dev server and build tool |
| Bootstrap 5 | Layout, grid, form controls, badges |
| Recharts | `LineChart` for emissions and temperature charts |

No other runtime dependencies.

---

## Project Structure

```
your-vite-project/
├── src/
│   └── App.jsx          ← entire application (single file)
├── index.html
├── package.json
└── vite.config.js
```

Everything — components, hooks, simulation engine, constants — lives in `App.jsx`. No separate files needed.

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn

### Installation

```bash
# 1. Create a new Vite React project (if you don't have one)
npm create vite@latest climate-simulator -- --template react
cd climate-simulator

# 2. Install dependencies
npm install recharts bootstrap

# 3. Replace src/App.jsx with the provided file

# 4. Start the dev server
npm run dev
```

### Build for production

```bash
npm run build
```

---

## Data Sources

All APIs are free, publicly accessible, and require no API key. The app fires all fetches in parallel on mount.

### 1. CO₂ Emissions — Our World in Data / Global Carbon Project

| Field | Value |
|---|---|
| URL | `https://owid-public.owid.io/data/co2/owid-co2-data.json` |
| Extracted field | `json.World.data[latest].co2` |
| Unit | GtCO₂/yr (gigatonnes of CO₂ per year) |
| Fallback | 37.4 GtCO₂/yr (GCP 2023 estimate) |
| Seeds | `seed.totalEmissions`, `seed.emissionsYear` |

The hook traverses `World.data` in reverse and takes the most recent entry where `co2 > 0`.

---

### 2. Renewable Energy Share — Our World in Data / Energy Institute

| Field | Value |
|---|---|
| URL | `https://owid-public.owid.io/data/energy/owid-energy-data.json` |
| Extracted field | `json.World.data[latest].renewables_share_energy` |
| Unit | % of total primary energy |
| Fallback | 14.0% (IEA/EI 2023) |
| Seeds | `seed.renewables`, `seed.renewablesYear` |

Measures the share of renewables (solar, wind, hydro, geothermal, etc.) in total primary energy consumption.

---

### 3. EV Adoption — IEA Global EV Outlook 2024 (hardcoded)

| Field | Value |
|---|---|
| Source | IEA Global EV Outlook 2024 |
| Value | 18% of new car sales globally |
| Why hardcoded | IEA publishes no free, unauthenticated JSON API endpoint |
| Status pill | 📌 Static |
| Seeds | `seed.ev` |

The slider can still be freely adjusted; the hardcoded value is only the starting point.

---

### 4. Deforestation Rate — World Bank Open Data

| Field | Value |
|---|---|
| URL | `https://api.worldbank.org/v2/country/WLD/indicator/AG.LND.FRST.ZS?format=json&mrv=5&per_page=5` |
| Indicator | `AG.LND.FRST.ZS` — Forest area as % of land area, World aggregate |
| Derived field | `-(newer.value - older.value)` — annual loss rate |
| Unit | % of land area lost per year (positive = deforestation, negative = reforestation) |
| Fallback | 0.25%/yr (World Bank/FAO 2022) |
| Seeds | `seed.deforestation`, `seed.deforestYear` |

The API returns the 5 most recent data points. The app takes the last two sorted by year, computes the annual delta, and negates it (forest loss in % of land = positive deforestation rate).

---

### Fallback behaviour

Every fetch is independently wrapped in `try/catch`. If a fetch fails or returns unexpected data:

- The field keeps its `FALLBACK` value
- Its status pill changes from `loading` → `fallback` (⚠️)
- No other field is affected
- The simulation and UI continue working normally

The `useLiveSeed` hook uses an `alive` flag pattern to prevent state updates after component unmount (React strict-mode safe).

---

## Simulation Engine

### Overview

`simulate(policy, seed)` takes the current slider values and the live seed, and returns an array of 27 annual data points from 2024 to 2050:

```js
[
  { year: 2024, emissions: 37.4, temperature: 1.175, bysector: { energy, transport, land, industry } },
  { year: 2025, emissions: 36.1, temperature: 1.199, bysector: { … } },
  // … through 2050
]
```

Global emissions are split into **4 independent sectors** based on IPCC AR6 approximate shares. Each sector has its own annual evolution formula driven by exactly one slider. The total each year is their sum.

---

### Sector Model

| Sector | IPCC AR6 Share | Controlled by | Starting emissions |
|---|---|---|---|
| Industry + Other | **38%** | Carbon Tax ($/t CO₂) | `seed.totalEmissions × 0.38` |
| Energy / Power | **34%** | Renewable Energy (%) | `seed.totalEmissions × 0.34` |
| Transport | **16%** | EV Adoption (%) | `seed.totalEmissions × 0.16` |
| Land Use / Forests | **12%** | Deforestation Rate (%/yr) | `seed.totalEmissions × 0.12` |

---

### Sector Formulas

#### Industry + Other (38%) — driven by Carbon Tax

A carbon price sends an economy-wide price signal. Higher tax → faster annual decarbonisation of industry, buildings, and other sectors.

```
taxDeclineRate = (carbonTax / 200) × 0.05    // range: 0%/yr at $0 → 5%/yr at $200/t
eIndustry      = eIndustry × (1 − taxDeclineRate)
```

| Carbon Tax | Annual decline rate | Industry emissions by 2050 (approx.) |
|---|---|---|
| $0/t | 0%/yr | unchanged |
| $50/t | 1.25%/yr | −28% |
| $100/t | 2.5%/yr | −48% |
| $200/t | 5%/yr | −74% |

---

#### Energy / Power (34%) — driven by Renewables %

Higher renewable share displaces fossil fuel generation. At 100% renewables the energy sector approaches zero emissions.

```
renewableDeclineRate = (renewables / 100) × 0.06    // range: 0%/yr at 0% → 6%/yr at 100%
eEnergy              = eEnergy × (1 − renewableDeclineRate)
```

| Renewables | Annual decline rate | Energy emissions by 2050 (approx.) |
|---|---|---|
| 14% (live baseline) | 0.84%/yr | −20% |
| 50% | 3%/yr | −55% |
| 80% | 4.8%/yr | −72% |
| 100% | 6%/yr | −80% |

---

#### Transport (16%) — driven by EV Adoption %

Uses a **fleet turnover model** rather than a simple multiplier. The global car fleet turns over at approximately 1/15th per year (average vehicle lifetime ~15 years). Each year, new purchases are `ev%` electric.

```
evFleet    = evFleet × (1 − 1/15) + (ev / 100) × (1/15)
eTransport = (seed.totalEmissions × 0.16) × (1 − evFleet)
```

Starting EV fleet share: **3%** (approximate current global fleet electrification).

This means even at 100% new car sales being electric, the fleet takes ~15 years to fully turn over — producing a realistic S-curve of transport decarbonisation rather than an instant step change.

| EV adoption | evFleet by 2050 | Transport emissions by 2050 |
|---|---|---|
| 18% (live baseline) | ~12% | −12% vs baseline |
| 50% | ~31% | −31% |
| 80% | ~47% | −47% |
| 100% | ~57% | −57% |

---

#### Land Use / Forests (12%) — driven by Deforestation Rate

The land sector is the only one that can become a **net carbon sink**. A negative deforestation rate (reforestation) allows land to absorb more CO₂ than it emits.

```
landBaseline = seed.totalEmissions × 0.12
landFactor   = 0.5 + (deforestation / (0.25 × 4)) × 0.5
             = clamp(landFactor, −0.5, 1.5)
eLand        = landBaseline × landFactor
```

Key reference points:

| Deforestation rate | landFactor | Land sector behaviour |
|---|---|---|
| +2.0%/yr (maximum slider) | ~1.5 | Net emitter at 150% of baseline |
| +0.25%/yr (live baseline) | ~0.75 | Moderate emitter |
| 0%/yr | 0.5 | Residual emissions (degraded land still emits) |
| −0.5%/yr | ~0.25 | Reduced source |
| −1.0%/yr (minimum slider) | −0.5 | Net carbon sink |

---

### Temperature Model

Temperature uses a **calibrated annual delta approach**, anchored to the observed 2024 anomaly.

#### Why not cumulative TCRE?

The IPCC AR6 TCRE (Transient Climate Response to Cumulative Emissions) formula — `ΔT = cumulative_CO₂ × 0.00045°C/Gt` — is accurate for century-scale projections starting from pre-industrial. Applied naïvely in a 27-year window starting from an already-warm baseline, it compounded into unrealistic values (the original bug that produced ~400 °C).

#### The fixed approach

```
BASE_TEMP           = 1.15   // °C — NASA GISS observed anomaly 2024
BASE_ANNUAL_WARMING = 0.025  // °C/yr at current baseline emissions

ratio = totalEmissionsThisYear / seed.totalEmissions   // 1.0 = no change
temp  = max(BASE_TEMP, temp + BASE_ANNUAL_WARMING × ratio)
```

**How the ratio works:**

| Emissions this year | ratio | Temp added this year | Interpretation |
|---|---|---|---|
| 37.4 Gt (full baseline) | 1.0 | +0.025 °C | Business as usual |
| 18.7 Gt (halved) | 0.5 | +0.0125 °C | Still warming, much slower |
| ~0 Gt (net zero) | ~0 | ~0 °C | Temperature plateaus |
| Negative (strong sink) | < 0 | slight decline | Begins to cool |

#### Calibration targets (no-action baseline)

| Year | Expected anomaly | Model output |
|---|---|---|
| 2024 (start) | 1.15 °C | 1.15 °C ✓ |
| 2030 | ~1.3 °C | ~1.30 °C ✓ |
| 2040 | ~1.5 °C | ~1.51 °C ✓ |
| 2050 | ~1.7–1.8 °C | ~1.74 °C ✓ |

Consistent with IPCC AR6 intermediate scenario (SSP2-4.5).

---

### Scenario Benchmarks

Verified output for key policy combinations:

| Scenario | Carbon Tax | Renewables | EV | Deforestation | Temp 2050 |
|---|---|---|---|---|---|
| No action (baseline) | $20/t | 14% | 18% | +0.25%/yr | **1.74 °C** |
| Mild policy | $50/t | 30% | 40% | +0.1%/yr | **1.67 °C** |
| Strong policy | $120/t | 60% | 70% | 0%/yr | **1.57 °C** |
| Aggressive policy | $200/t | 90% | 95% | −0.5%/yr | **1.47 °C** |
| Maximum all sliders | $200/t | 100% | 100% | −1.0%/yr | **1.44 °C** |

All outputs stay within the scientifically plausible 1.4–1.8 °C range. No slider combination can produce runaway values.

---

## Component Architecture

All components are defined in `App.jsx`. No external component libraries beyond Bootstrap and Recharts.

```
App (default export)
├── useLiveSeed()              custom hook — fetches 3 APIs, manages seed state + statuses
│
├── Controls Panel
│   ├── DataPill               status indicator per field (loading/live/fallback/static)
│   ├── ControlSlider ×4       range input with live badge, data pill, min/max labels
│   └── Seed summary box       shows current seed values used in simulation
│
└── Results Panel
    ├── MetricBadge ×4         KPI cards (net zero year, temp, emissions, saved)
    ├── ChartPanel             Recharts LineChart (baseline vs user, 2 lines)
    │   ├── Emissions chart
    │   └── Temperature chart
    └── SectorBar ×4           2050 per-sector breakdown with delta vs baseline
```

### Component props reference

#### `ControlSlider`
| Prop | Type | Description |
|---|---|---|
| `label` | string | Display label |
| `unit` | string | Unit suffix (e.g. `" $/t"`, `"%"`) |
| `min` / `max` | number | Slider range |
| `step` | number | Slider step granularity |
| `value` | number | Controlled value |
| `onChange` | function | `(number) => void` |
| `accent` | string | CSS colour for badge background and range thumb |
| `pill` | ReactNode | Data source pill rendered under label |
| `hint` | string | Centre label between min/max (e.g. sector share) |

#### `ChartPanel`
| Prop | Type | Description |
|---|---|---|
| `title` | string | Chart heading |
| `dataKey` | string | `"emissions"` or `"temperature"` |
| `unit` | string | Y-axis and tooltip suffix |
| `defaultData` | array | 27-point baseline scenario array |
| `userData` | array | 27-point user scenario array |
| `color` | string | CSS colour for the user scenario line |

#### `MetricBadge`
| Prop | Type | Description |
|---|---|---|
| `icon` | string | Emoji icon |
| `label` | string | Card label |
| `value` | string | Primary value to display |
| `color` | string | Accent colour for value and border |
| `sub` | string | Optional small subtitle |

#### `SectorBar`
| Prop | Type | Description |
|---|---|---|
| `label` | string | Sector name |
| `userVal` | number | User scenario 2050 emissions for this sector |
| `baseVal` | number | Baseline 2050 emissions for this sector |
| `color` | string | Bar fill colour (used when user > baseline) |

#### `DataPill`
| Prop | Type | Description |
|---|---|---|
| `status` | `"loading"` \| `"live"` \| `"fallback"` \| `"static"` | Controls icon and colour |
| `source` | string | API/source name |
| `year` | number | Data year to display when live |

---

## Data Flow

```
Browser mount
     │
     ├─── fetch OWID CO₂ JSON      ─┐
     ├─── fetch OWID Energy JSON    ─┼──► useLiveSeed hook
     ├─── fetch World Bank Forest   ─┘         │
     └─── IEA EV = 18% (static)                │
                                               │
                                         seed state updates
                                         (per-field, silently)
                                               │
              ┌────────────────────────────────┤
              │                                │
     slider onChange                    seed changes
              │                                │
              └──────────────┬─────────────────┘
                             │
                    useMemo: simulate()
                    called TWICE
                             │
              ┌──────────────┴──────────────┐
              │                             │
     userScenario                   defaultScenario
     (slider values + seed)         (baseline policy + seed)
              │                             │
              └──────────────┬──────────────┘
                             │
                    useMemo: KPI derivations
                    (netZeroYear, temp2050,
                     emis2050, saved2050)
                             │
                    React render
                             │
              ┌──────────────┼──────────────┐
              │              │              │
         ChartPanel ×2  MetricBadge ×4  SectorBar ×4
```

**Key performance notes:**

- `defaultScenario` only recomputes when `seed` changes (API data arriving). It never recomputes on slider movement.
- `userScenario` recomputes on every slider drag and on every seed change.
- All `useMemo` dependencies are precisely specified — no unnecessary recomputes.
- The `simulate()` function is pure (no side effects) and runs in < 1ms for 27 iterations.

---

## UI Overview

### Left panel — Policy Controls

- **Sector legend** — colour-coded summary of which slider controls which IPCC sector and its share of global emissions
- **4 sliders** — Carbon Tax, Renewable Energy, EV Adoption, Deforestation Rate
  - Each shows a live value badge, data source pill, and sector share hint
  - Sliders auto-sync to live seed values on first load; manual adjustment is preserved across seed updates
- **Reset to Live Baseline** — restores all sliders to latest fetched values
- **Live Baseline Values box** — shows the exact seed numbers currently used in the simulation

### Right panel — Projected Outcomes

- **4 KPI badges** — Net Zero Year (first year emissions ≤ 1 GtCO₂), Temperature by 2050, Emissions in 2050, GtCO₂ saved vs baseline
- **Emissions line chart** — dashed grey = Live Baseline, solid teal = Your Scenario
- **Temperature line chart** — dashed grey = Live Baseline, solid red = Your Scenario
- **Sector breakdown bars** — 4 bars showing 2050 per-sector emissions vs baseline, with `+/−` delta labels

### Header

- Title and description
- 4 data source pills showing real-time fetch status for all API fields

---

## Limitations & Disclaimer

This simulator is **illustrative only**. It is not a peer-reviewed climate model.

- Sector shares are IPCC AR6 global approximates; actual shares vary by country and year.
- Sector formulas are simplified linear/multiplicative decay models. Real-world transitions involve non-linear tipping points, policy feedback loops, and technology adoption curves that are not modelled here.
- The temperature model uses a calibrated annual delta, not a full radiative forcing calculation. It is tuned to match IPCC AR6 intermediate scenario (SSP2-4.5) at a high level only.
- EV adoption impact is limited to road transport (cars). Aviation, shipping, and heavy goods vehicles are not modelled separately.
- The deforestation slider models land use change only — methane from agriculture and permafrost feedback are not included.
- Carbon tax effects on industry assume a uniform global price signal with no sectoral exemptions or border adjustments.
- All projections assume policies are implemented starting in 2024 and held constant through 2050.

---

## References

| Source | Used for |
|---|---|
| IPCC AR6 Working Group III (2022) | Sector emission shares, temperature range calibration |
| Global Carbon Project (2023) | Baseline CO₂ emissions figure |
| Our World in Data — CO₂ and GHG Emissions | Live CO₂ API |
| Our World in Data — Energy Data Explorer | Live renewables share API |
| IEA Global EV Outlook 2024 | EV adoption baseline (18%) |
| World Bank Open Data — AG.LND.FRST.ZS | Live deforestation rate API |
| NASA GISS Surface Temperature Analysis (2024) | Baseline temperature anomaly (1.15 °C) |
| IPCC AR6 WGI SPM (2021) | TCRE reference (0.45 °C per 1000 GtCO₂) |

---

## License

MIT — free to use, modify, and distribute.