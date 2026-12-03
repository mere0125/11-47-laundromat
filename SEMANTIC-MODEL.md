# 11:47 Laundromat — Semantic model

Mere Cui — Spatial AI, Columbia GSAPP, Fall 2026

[Open the simulation](https://mere0125.github.io/11-47-laundromat/) · [Read the implementation notes](README.md)

## The room and what it contains

The model asks how a room’s arrangement changes the routes people discover, where they wait, and what they can finish. Its baseline is a fictional 15.2 m × 9 m coin laundry in Kōenji, Tokyo. The 3D walkthrough, cutaway, floor plan, and private maps represent the same room. The Layout Studio replays the same agent rules in separate copies of the room. The geometry and character behavior are designed for the simulation. The shop has no surveyed counterpart.

| Entity | State used by the simulation |
| --- | --- |
| Room | A 900 × 520 plan, a clock, a front door and admission state, named locations, and fixture geometry. |
| Person | Stable ID, current and starting positions, heading, role, task phase, and five attention weights. Customers and the attendant occupy floor space. The player can walk through and talk to people. |
| Fixture | A labeled footprint with a type and dimensions. Washers, dryers, tables, carts, bench, utility room, and detergent machine obstruct travel. Appliance hardware extends the movement envelope beyond the cabinet footprint. |
| Appliance | A fixture with a machine ID, owner, running state, remaining cycle time, finished load, and repair fault. A fault changes whether a dryer can be used. |
| Terrain | A wet entrance and an overlapping dry mat in the layout trials. Wet ground reduces walking speed. The mat restores the normal speed over the ground it covers. |
| Landmark | A remembered place with an ID, coordinates, relative offset from a person’s start, first and last observation times, observed status, and visit count. |
| Layout trial | A copy of the room, a fixed rain input, a simulation horizon, replay frames, aggregate results, and individual agent results. |

The opening shift has eight customers and one attendant. Weather-driven arrivals and the crowd control can take the live population to 18. The room is dynamic through travel, occupancy, laundry cycles, faults, and admission decisions. A fixed Layout Studio input produces a deterministic replay. Live data and player actions can change a live run. [Room state](app.js) · [Agent state](agents.js) · [Trial state](layout-experiment.js)

## Location and reference frames

- **Room coordinates.** `(x, y)` reports a person’s absolute ground position from the modeled room’s northwest corner. The axes run east and south. The floor-plan cursor can identify the occupant or fixture at a place or describe it by a nearby named area. Readouts use an average scale of about 0.01710 m per plan unit. The 3D scene maps the axes separately to its 15.2 m and 9 m spans.
- **Starting-point coordinates.** Each person has their own fixed origin `(homeX, homeY)`. Their current location in this frame is `(x − homeX, y − homeY)`, reported in meters east/west and south/north. The selected person’s two readouts move together, with different origins. The notebook uses the same personal origin for remembered landmarks.
- **Companion-relative coordinates.** The live room’s notebook reports the selected person’s position relative to the position and heading of another occupant. Choose a person as B in the distance receipt to use that person’s viewpoint. The floor plan recognizes qualitative relationships. Between is the aisle between the folding tables. Adjacent means within 28 plan units of an aisle-facing machine front with a clear line to it. Among means three occupants have all pairwise separations under 118 plan units.

The path recorder describes movement as toward or away when the start-to-end distance to a reference changes by more than 28 plan units. It recognizes past when a recorded path approaches the near field of a fixture and leaves on the other side. [Location and movement rules](app.js) · [Notebook coordinate readouts](layout-studio.js)

## Distance metrics

### Isovist distance

For a selected person or named place, `V(p)` is the set of floor sample points within 325 plan units that have an unobstructed planar sightline from `p`. Samples are spaced 28 plan units apart and omit fixture interiors. The displayed distance is the Jaccard difference.

```text
D_sight(A, B) = |V(A) symmetric difference V(B)| / |V(A) union V(B)|
```

The receipt reports this as a percentage. An empty union is displayed as zero. The visible-space outlines use 96 rays for drawing and the numeric comparison uses the sample sets. The isovist is an observer measurement on the ground plane. Agent sensing separately applies their heading, cone angle, and range. [Visibility calculation](app.js)

### Attention-distribution distance

Attention is a probability distribution across the clock, dryer bank, front door, phone glow, and detergent machine. A person’s weights are authored. A named place gets weights proportional to `exp(−distance to attractor / 145)`, normalized to sum to one. The minimum-cost flow computes 1-Wasserstein distance with Euclidean plan distances as the cost of transporting unit mass.

```text
D_attention(A, B) = min sum[T(i,j) × ground_distance(i,j)]
                    over flows whose row totals equal A's weights
                    and column totals equal B's weights
```

Distance is given in plan units. The percentage comparison divides by the maximum pairwise separation of the five attractors. For the starting Mere/window pair, the views differ on 171 of the 198 samples visible to at least one of them, giving 86.36% isovist distance. Their attention transport cost is 17.777 plan units, or 3.06379% of the maximum. Both weight the clock highly even though the room divides what they can see. This attention metric describes the simulation’s weights. There is no observed gaze or pedestrian survey. [Attention and receipt logic](app.js)

## Agents, memory, and movement

| Agent | Goal | Performance measure |
| --- | --- | --- |
| Customer | Find an available washer, wash and collect the load, find a dryer, dry and collect it, fold, and return near the remembered start. | Four completed steps and completion time against a 240-second target. Distance walked, yields, and any manual interventions are recorded. |
| Attendant | Locate and inspect all 14 machines, prioritizing observed faults, and repair them. | Inspected machines out of 14, repairs, time against a 180-second inspection target, and distance walked. |

Each mind has its own 50 × 29 belief grid of 18-unit cells, a starting place, a list of remembered fixtures and machine states, last-seen people, and a trail. Customers see up to 210 units through a 100° cone. The attendant sees up to 250 units through a 125° cone. They turn to scan and record only what falls within range, cone, and an unobstructed sightline. Recognizing a fixture supplies its footprint. Remembered machine states can become stale until that person sees or checks the item again.

A* finds a path through known and unknown cells using eight-neighbor steps. Unknown cells cost 1.65 times equivalent known cells. Observed wet terrain raises movement cost. Only the agent’s remembered fixture shapes and currently sensed people are available to the route planner. At execution, a swept collision check with a standing-body radius of about 0.388 m against the fixture and hardware envelope can stop a step at an unseen obstruction. That contact can reveal the newly encountered fixture and prompt replanning. People yield when moving closer than 24 plan units to another person, temporarily reconsider blocked destinations, and can use remembered side routes. The observer can see shared traffic traces and landmark discovery counts. Those aggregates stay outside every agent’s private map.

The observer shows personal space below 1.2 m between centers, machine clearance below 0.8 m to an accessible running-machine face, and exit clearance below 0.9 m from the door referent. An attention proximity flag requires transport cost below 30 plan units and a shared dominant attractor with at least 45% of each person’s weight. These display rules use wider clearances than the physical route solver.

Washing, drying, and folding take 16, 13, and 6 simulation seconds. Repair takes four seconds after the attendant reaches the remembered working position. Technologies and timing are modeled assumptions. The 3D animation follows the simulation route while checking rendered body position, shoe swing, and arm reach near fixtures. [Sensing, decisions, and route execution](agents.js) · [Physical geometry](app.js) · [Animation clearance](night-avatar-motion.js)

## Environmental design and evidence

Open the Layout Studio, choose a rain record, and select **Run both plans**. Both workers start with the same population, starting positions, laundry timings, and observation rules. Their layouts differ in the selected fixture or mat arrangement. Compare synchronized replay, individual cones and routes, traffic overlay, finished loads, attendant inspections, and yielding. Keep a plan to make it the parent of two new alternatives. The log records the choice and metrics. This is human-directed variation and selection.

The following four-minute results use the same 5.1 mm historical rain input and nine initial people. Yields count episodes across the whole room.

| Layout | Generated from | Finished customers | Yields | What the comparison shows |
| --- | --- | ---: | ---: | --- |
| The room tonight | Baseline | 8/8 | 243 | A reference run with complete customer throughput and measurable contention. |
| Cart out of the crossing | Baseline | 5/8 | 332 | Clearing one visible bottleneck can shift conflicts to another shared route. |
| Table toward the back | Baseline | 6/8 | 363 | An apparent diagonal opening can still concentrate crossings near the tables. |
| Dry route toward the washers | Cart out of the crossing | 5/8 | 326 | Expanding dry footing changed yielding relative to the retained cart plan while completion stayed equal. |
| Cart at the back | Cart out of the crossing | 0/8 | 555 | Moving the same cart again produced a much more congested run. |

All five trials recorded 14 inspections and one repair, with zero sampled agent-fixture overlaps. Repeating the baseline under identical conditions reproduced the same layout-trial frames and counters. These are conditional outcomes for an authored room and a particular input. The baseline outperformed all four variants on finished loads and yields in this run. Future rounds can explore why a change redirects traffic and how outcomes differ under another rain input. [Variation generator and replay metrics](layout-experiment.js) · [Compare, keep, and generate](layout-studio.js)

## External weather inputs and limits

**Historical driving input for Layout Studio.** The selectable records are NOAA Global Hourly observations from Central Park, New York, station `72505394728`. They are external forcing data for controlled trials of the Tokyo-set room. The ISD `AA1` field stores accumulation period in hours and depth in tenths of a millimeter. The selected records are 0.0 mm ending September 11, 2023 at 11:51 p.m. EDT, 0.3 mm ending September 17 at 11:51 p.m. EDT, and 5.1 mm ending September 10 at 11:51 p.m. EDT. Their `AA1` values are `01,0000,9,5`, `01,0003,9,5`, and `01,0051,9,5` respectively. The model sets the wet-tile speed multiplier to `max(0.58, 1 − 0.035 × rain_mm)`. At 5.1 mm, the wet floor runs at about 82.2% of normal walking speed. The coefficient and wet boundary are authored. [NOAA station CSV](https://noaa-global-hourly-pds.s3.amazonaws.com/2023/72505394728.csv) · [ISD data definitions](https://www.ncei.noaa.gov/pub/data/noaa/isd-format-document.pdf) · [Selected records](weather-data.js)

**Current input for the live story.** The journal can start a run using Open-Meteo’s weather-model output for a fixed Tokyo reference point at 35.6762° N, 139.6503° E, or use a labeled authored rainy or dry replay. Rain plus showers from the returned interval are converted to an equivalent hourly rate, frozen at the start of that run, and mapped to a modeled arrival interval of 60–90 simulation seconds and sheltering time after a late guest finishes. The dry comparison sets rain to zero while holding the reference temperature and wind values. The fallback is an authored rainy scenario. Neither data source measures behavior or weather inside the fictional shop. [Open-Meteo current weather specification](https://open-meteo.com/en/docs#current_weather) · [Live-weather rules and provenance](weather-shift.js)

## Verification

`node tests/agents.cjs` checks the two roles, private partial maps, occlusion, stale observations, planning without full-map knowledge, fixture and person clearance, goal progress, repair, larger crowds, and reset. The scene can also be inspected by selecting a person in the cutaway, switching to the private map, toggling the viewing cone, comparing distances on the receipt, and replaying two Layout Studio alternatives. [Agent tests](tests/agents.cjs)
