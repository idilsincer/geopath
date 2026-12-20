# GEOPATH

GEOPATH is a final-year project prototype that examines terrain using satellite imagery and elevation data. For a selected map area, it produces terrain layers, vehicle-specific mobility estimates, and route and site suggestions. The web interface lets users inspect results on a map and export them.

**What it is:** a deterministic geospatial analysis pipeline. It combines image processing, elevation derivatives, rule-based scoring, and A* graph search. 
**What it is not:** a trained AI model or a system validated against real-world ground conditions. Its outputs are estimates based on the available data and assumptions.

## How the project fits together

| Input | Processing | Output |
| --- | --- | --- |
| Selected area, imagery, elevation data, and vehicle profiles | Derive terrain indicators and slopes, then combine them with model rules | Map layers, summary scores, route and site suggestions, and exports |

The repository has two npm workspaces:

- `web` is the React interface. It manages the map, controls, and result panels.
- `server` is the Node.js API. It retrieves data, runs the calculations, and returns results to the browser.

For the mathematical assumptions and model details, see [docs/MODELS.md](docs/MODELS.md).

## Requirements

- Node.js 20 or newer and npm
- An internet connection for external imagery and elevation tiles during an analysis

The automated engine tests use synthetic data and do not need network access.

## Run locally

From the repository root:

```bash
npm install
npm run dev
```

Open the interface at <http://localhost:5173>. The API runs at <http://localhost:8787>.

To build and run the single-process version:

```bash
npm run build
npm start
```

After the build, the server also serves the interface at <http://localhost:8787>. Set the `PORT` environment variable to use a different server port.

## Run the tests

```bash
npm test
```

The tests check expected behavior of the math, terrain, scoring, and search components on synthetic inputs. Passing tests show that these code paths behave as specified; they do not establish accuracy on real terrain.

## Where to start reading the code

| Path | Purpose |
| --- | --- |
| `web/src/App.tsx` | Interface state and user flow |
| `web/src/components/` | Map and side panels |
| `web/src/api.ts` | Browser requests and response types |
| `server/src/index.ts` | API endpoints and server startup |
| `server/src/tiles.ts` | Imagery and elevation tile retrieval |
| `server/src/analysis.ts` | Terrain layer generation |
| `server/src/mobility.ts` | Scoring, graph search, and site evaluation |
| `server/src/sessions.ts` | Temporary in-memory analysis records |
| `server/tests/engine.test.ts` | Network-free engine tests |
| `docs/MODELS.md` | Model definitions and assumptions |

A useful reading order is `web/src/App.tsx` to see the interface flow, then `server/src/index.ts` to follow API requests, and finally the relevant calculation module.

## Current status and limitations

This is a research prototype, not a certified or field-validated system.

- Cloud, shadow, season, and image resolution can change the terrain indicators. Elevation data can miss small obstacles.
- Vehicle profiles use representative figures rather than a specific vehicle's official technical documentation.
- Analyses are held in server memory, not a persistent database. Expired records are removed when another analysis is saved; at most 12 records are retained.
- The project has no user accounts, ground-truth accuracy study, or automated deployment pipeline.

Treat all computed values as model estimates, not as confirmation of real-world conditions.
