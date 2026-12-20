# GEOPATH — Models Reference

This document answers: *what does GEOPATH actually model?*

GEOPATH is **not a trained machine-learning system**. There is no neural network
and no training set. It is a **deterministic geospatial decision-support
pipeline**: image-processing indices + terrain derivatives + a multi-criteria
trafficability model + graph search. Every output is reproducible from the input
raster and the selected vehicle parameters.

That is a deliberate design choice: a commander needs to know *why* a cell was
classified no-go, and an analytical model gives an auditable answer.

---

## Model map

| # | Model | Type | Purpose | Implementation |
|---|-------|------|---------|----------------|
| 1 | Spectral indices | Image processing / remote sensing | Detect vegetation, water, built-up, bare soil, texture | `server/src/analysis.ts` |
| 2 | DEM derivatives | Terrain analysis (geomorphometry) | Slope, aspect, micro-relief, hillshade | `server/src/analysis.ts`, `server/src/overlay.ts` |
| 3 | Distance transform | Computational geometry (chamfer) | Metres to water / dry land / road | `server/src/analysis.ts` |
| 4 | Bearing capacity | Empirical geotechnical (exponential decay) | Can the ground carry the vehicle? | `server/src/mobility.ts` |
| 5 | Trafficability (MCDA) | Multi-criteria decision analysis | Per-cell 0–100 mobility score + hard gates | `server/src/mobility.ts` |
| 6 | Cost surface | Weighted cost model | Turn suitability into traversal cost | `server/src/mobility.ts` |
| 7 | A\* pathfinding | Graph search / heuristic shortest path | Least-cost route | `server/src/mobility.ts` |
| 8 | Speed & fuel | Empirical performance model | ETA, fuel, route duration | `server/src/mobility.ts` |
| 9 | Site suitability | Spatial convolution + peak selection | Basing / assembly areas | `server/src/mobility.ts` |

---

## 1. Spectral indices (what the satellite image tells us)

Implemented in `buildTerrainLayers()` — `server/src/analysis.ts`.

Input: true-colour RGB, normalised to `[0,1]`. `L` = luminance
`0.299R + 0.587G + 0.114B`. Local variance `σ²_L` and gradient magnitude are
computed from integral images / Sobel.

### 1.1 Vegetation — excess green

```
ExG      = 2G − R − B
veg_raw  = (ExG·1.6 + 0.12 − 0.03) / 0.34        clamped 0..1
veg      = veg_raw · (0.35 + 1.2·L)               clamped 0..1
```

Brightness weighting prevents deep shadow from reading as vegetation. `veg` is
the green-biomass / canopy-density proxy.

### 1.2 Water — spectral + topographic sink

Two independent detectors are summed, because turbid reservoirs and shadowed
ponds are not blue:

```
dark      = 1 − (L − 0.05)/0.34
smooth    = 1 − σ²_L / 0.0018
blue      = (B − (R+G)/2)·3.2 · 1.6 + 0.18
vegSupp   = 1 − 1.4·veg
spectral  = dark · smooth · blue · vegSupp · 2.2

lowness   = (localMeanₑₗₑᵥ − elev) / 3.0        local mean radius ≈ 22 m
flat      = 1 − slope/8
sink      = (lowness − 0.18)/0.55 · flat · smooth · (1 − 0.55·veg)

waterRaw  = spectral + 1.35·sink
water     = clamp( ((waterRaw ⊛ box₁) − 0.12) / 0.5 )
```

Then a 3×3 **morphological opening** (erode → dilate) removes 1-pixel drainage
streaks while preserving real water bodies.

*Why the sink term:* water occupies local topographic minima. A dark, smooth,
flat depression is water even when its reflectance is muddy brown.

### 1.3 Texture, built-up, bare soil, rock

```
texture   = √σ²_L / 0.13
builtup   = 0.55·edgeDensity + 0.25·texture + 0.35·grayish·midTone
            − 0.6·veg − 0.8·water
bare      = (0.45·warm + 0.4·L + 0.15·(1−sat)) · (1 − 1.8·veg)
rock      = (L − 0.55)·1.4 · dry · (0.5 + 0.5·sat)
```

### 1.4 Soft ground (bogging risk)

```
organic       = 0.55·veg
sand          = clamp((L − 0.5)·1.2) · bare
wetProximity  = 1 − distToWater/120            (120 m falloff)
flatWet       = lowness · (1 − macroSlope/12)

softness = 0.36·flatWet + 0.26·wetProximity
         + 0.16·organic + 0.20·sand + 0.30·water      clamped 0..1
```

`softness → 1` means waterlogged / organic / low-bearing ground.

---

## 2. DEM derivatives

Elevation comes from **Terrarium-encoded tiles** (`elev = R·256 + G + B/256 − 32768`),
resampled bilinearly onto the imagery grid.

```
slope   = atan( hypot(∂z/∂x, ∂z/∂y) )            computed at two scales:
          • fine   (micro-relief, vehicle-relevant)
          • macro  (hillside grade)
aspect  = atan2(−∂z/∂x, ∂z/∂y)
relief  = |z − z_smooth| / max(2, 1.5·resolution)     micro-relief residual
```

Slope is computed on a DEM smoothed with a radius matched to the DEM posting,
otherwise tile stair-stepping produces false vertical faces.

Hillshade uses the standard Lambertian form:

```
shade = sin(alt)·cos(slope) + cos(alt)·sin(slope)·cos(azimuth − aspect)
```

---

## 3. Distance transform

Two-pass **chamfer distance** (3-4 approximation, diagonal weight √2) over a
binary mask, capped in metres. Produces:

* `distToWaterM` — distance to open water (bank proximity, wading depth proxy)
* `distToLandM` — distance to dry land (depth proxy *inside* water)
* `distToHardM` — distance to built-up / paved surface (access route proxy)

Complexity O(N) per layer; no external GIS library.

---

## 4. Bearing capacity model

An empirical exponential decay from softness index to allowable pressure:

```
bearing(softness) = 420 · e^(−3.0·softness) + 25     [kPa]

ratio = vehicleGroundPressure / bearing
```

Calibration anchors: dry firm soil ≈ 200–400 kPa, wet soil ≈ 80 kPa, mud ≈ 25 kPa.
A 6×6 truck (≈ 320 kPa static) fails on softness ≳ 0.6; a tracked IFV
(≈ 62 kPa) keeps going. This is the single biggest discriminator between wheeled
and tracked profiles.

> Note: static ground pressure only. Dynamic load transfer, tyre sinkage and
> slope-induced load shift are **not** modelled.

---

## 5. Trafficability — multi-criteria decision analysis

Six criteria per cell, each normalised to `[0,1]` by the **selected vehicle's
limits** (so the same terrain yields different maps per platform):

| Criterion | Formula | Hard gate |
|---|---|---|
| Slope `S` | `1 − (grade/gradeLimit)^1.5` | `grade > 1.02·limit` → no-go |
| Roughness `R` | `(1 − roughness·k_r)^1.1`, `k_r = 0.45 + 1.1·tol_r + 0.12·[wheeled]` | — |
| Water `W` | wade-relative depth; `0.62 − 0.42·(depth/wade)` if within wading depth | deeper than wading → no-go |
| Vegetation `V` | `(1 − veg·(0.3 + 0.7·tol_v))·(1 − 0.55·tol_v·stemBlock)` | — |
| Soil `G` | `1 − (ratio/1.9)^1.6` | `ratio > 1.9` → no-go |
| Obstacle `O` | `(1 − obstacleIdx·(0.5 + 0.6·tol_o))^1.2` | `O < 0.04` → no-go |

Aggregation is a **weighted arithmetic mean blended with a weighted harmonic
mean**:

```
A = Σ wᵢ·sᵢ / Σ wᵢ            (compensatory — good criteria compensate bad)
H = Σ wᵢ / Σ (wᵢ/sᵢ)          (non-compensatory — one bad criterion dominates)

score = 100 · (0.70·A + 0.30·H)
```

The harmonic term is the key design decision: a pure weighted sum would let an
excellent slope score hide a fatal water obstacle. Weights come from the mission
profile (`balanced`, `speed`, `stealth`, `heavy`).

Classification: `≥ 62` GO, `38–62` RESTRICTED, `< 38` or gated NO-GO.

**Convoy model:** per cell, take the **minimum** score across selected vehicles
and record which platform is binding. This is a worst-case (bottleneck) model,
which is the correct semantics for a convoy — the column moves at the speed of
its most constrained vehicle.

---

## 6. Cost surface

```
terrainCost = 1 + 22·(1 − score)^2.2 · (0.4 + caution)
```

Quadratic-ish penalty: mildly restricted ground is cheap to cross, marginal
ground is expensive. `caution ∈ [0,1]` is the operator's risk appetite and is
exposed in the UI.

---

## 7. A\* least-cost path

8-connected grid, binary min-heap, admissible Euclidean heuristic.

```
stepCost = dist · (terrainCost + slopePenalty)

slopePenalty = (|grade|/gradeLimit)² · 2.4 + 0.25·[uphill]
```

* Cells with `mobilityClass = NO_GO` removed from the graph (unless override on)
* Multi-waypoint routes are solved leg by leg and chained
* Path is smoothed (3-tap ×2) then decimated for transport
* If a waypoint lands on untraversable ground it is snapped to the nearest usable
  cell and the move is reported as an advisory

Worst case is O(N log N) over the raster; the 1500-px raster cap keeps a 75 km²
AOI under ~1 s.

---

## 8. Speed and fuel

```
baseSpeed = classSpeed(terrainClass)                 paved / off-road / severe
baseSpeed = severe + (base − severe)·(score/0.85)
slopeFactor = clamp(1 − slope/gradeLimitDeg·0.75, 0.12, 1)
speed = baseSpeed · slopeFactor

fuel  = (length/1000) · (fuelPer100km/100) · (1 + 0.6·(1 − score))
```

This is a **relative** performance model for comparing routes — it is not a
validated vehicle-performance curve.

---

## 9. Basing / assembly area model

Site desirability is a weighted spatial field, then **box-averaged over the site
radius** (a convolution, so a single good pixel cannot create a site):

```
site = [ mobility·(1 − 0.55·cw)
       + concealment·0.55·cw
       + flatness·0.12
       + openness·0.05
       + airCover·0.05 ] · (1 − 0.8·softness)
```

with `cw` = operator concealment priority, `concealment = 0.75·veg + 0.25·roughness`.

Candidate selection: rank sampled positions, greedily accept peaks separated by
≥ 1.6 × site radius. Each accepted site is then measured for:

```
usable area      = Σ GO cells · cellArea
capacity         = floor(usableArea / spacing²)     spacing by element size
confidence       = 0.28 + 0.34·(score/100) + 0.20·(usable/area)
                 + 0.12·concealment + 0.08·[dry] + 0.06·[lowNoGo]
```

---

## What is deliberately *not* modelled

| Missing | Consequence |
|---|---|
| Clouds, haze, snow, shadows | Indices degrade; no cloud mask or temporal compositing |
| Canopy ground truth | Forest floor may be passable or impassable — hidden |
| Bridges, fords, culverts, ditches | Not in public imagery/DEM at this resolution |
| Soil type / geology / moisture time series | Softness is a proxy, not a measurement |
| Vehicle dynamics (sinkage, articulation, tyre pressure) | Static limits only |
| Enemy / threat / detection modelling | Not a tactical threat model |
| Trafficability validation against ground truth | No field calibration or accuracy metric yet |
| Time-of-day, weather, season | Imagery is a single snapshot |

These belong in the "future work" section of a report, and stating them
explicitly is usually worth more marks than pretending the model is complete.

---

## Reproducing the numbers

```bash
npm test                 # 14 engine tests, synthetic terrain, no network
npm run dev              # interactive
```

Every model above is deterministic: same bbox + same vehicle + same parameters
⇒ identical score field. That is what makes the outputs auditable.
