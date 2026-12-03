# 11:47 Laundromat

[Final project materials](https://mere0125.github.io/11-47-laundromat/final/) · [Semantic model](SEMANTIC-MODEL.md)

An interactive spatial-agent study by Mere Cui for Spatial AI.

Nine people share a late-night laundromat on a fictional side street in Kōenji, a real neighborhood in Tokyo’s Suginami ward. The Chūō Line and the neighborhood’s record shops, music venues, and secondhand clothing shops inform the setting. Occupants have live locations, the floor can be queried, and the room compares two distinct spatial metrics. [Suginami’s Kōenji guide](https://experience-suginami.tokyo/koenji/)

## Metrics

- **Isovist distance** compares two binary visibility fields. Sightlines are ray-cast against walls, washers, dryers, folding tables, carts, benches, and the utility room. The displayed percentage is their Jaccard difference: `0%` means the same visible set and `100%` means no visible sample is shared.
- **Attention-distribution distance** compares two normalized distributions across five attractors: wall clock, dryers, front door, phone glow, and soap machine. The displayed value is a 1-Wasserstein Earth Mover distance using attractor-to-attractor floor distance as transport cost.

The default pair is deliberately far by isovist but close by attention: machines divide their views while the wall clock occupies both waits. The attention distributions are authored behavioral assumptions, not measured cognition or eye-tracking.

## Proximity rules

- If two people are less than 1.2 meters apart, the room asks for personal space.
- If someone is within 0.8 meters of the exposed front of a running machine, its door is blocked.
- If someone leaves less than 0.9 meters at the entrance, the exit is marked as blocked.
- If two attention distributions are less than 30 plan units apart and share one dominant focus, their attention is marked as too close.

The modeled floor uses an average of approximately 1.71 centimeters per plan unit, derived from its 15.2 m by 9 m dimensions. The selected person’s location is shown from the room’s northwest corner and from their own starting point. Dragging a person recalculates the physical clearances in real time.

## Position and movement

- **Between** appears when a person occupies the open aisle separating the two folding tables.
- **Adjacent** appears when a person is within 28 plan units of the aisle-facing machine front, including door hardware, with no intervening fixture.
- **Among** appears when at least three people form a cluster whose largest pairwise separation is below 118 plan units.
- **Toward** and **away** compare the start and end distance to the closest reference object at the beginning of a drag.
- **Past** appears when the drag path enters and leaves the near field of a washer, dryer, or folding table.

The colored paths retain the last three movement events for fourteen seconds. They are computed from the actual drag trajectory rather than assigned as decorative labels.

The scene is drawn in browser code. Insert a coin to wake a drum, click a person to make them point A, and choose point B on the receipt.

## Walk inside

The opening scene is a navigable Three.js room. Walk with WASD or the arrow keys, drag to look, and use E near a person or object. Mobile controls provide a thumbstick. The floor-plan and private-memory views remain available from the room menu.

In **The last load**, find claim ticket 47 beside the night book, match its three care marks at Dryer 03, and return it to the customer once the attendant has repaired the machine. Choose whether the shop takes any more loads. The door sign and subsequent admissions follow that choice. The blue sock and the guest book are optional discoveries.

The journal's **Weather and arrivals** view shows the conditions and admissions for this shift. It can start a new run with an authored rainy night, a dry comparison, or a current [Open-Meteo Tokyo estimate](https://open-meteo.com/en/docs) when available. The dry comparison changes rain alone. The weather is fixed for the run. Rain sets the modeled interval between arrivals (60–90 simulation seconds) and adds time before late guests leave after finishing their laundry. These coefficients are authored assumptions. Weather comes from a Tokyo reference point. The layout comparison has its own historical rain inputs.

The shift opens with nine adult characters. Nine additional character models appear as late arrivals, including a bike courier, a stallholder, and a club DJ. Each model has its own build, face, hair, and clothing adapted from the [Microsoft Rocketbox library](https://github.com/microsoft/Microsoft-Rocketbox). Motion blends Quaternius's CC0 movement clips with planted steps, gaze, and gestures driven by agent state. See the [Rocketbox license](assets/people/residents/ROCKETBOX-LICENSE.txt).

Warm task lights sit among the cooler fixtures along the machine banks. The attendant dresses in ink-colored technical workwear and an olive apron. The student wears a two-tone windbreaker, and the woman in pink has an asymmetric wrap front. Tailored cloth shapes, collars, and panels follow the original body rigs. The head and hair materials use the source textures with higher-resolution color and facial normal maps. A backlit Japanese status sign follows the shop’s open or closed state.

The interior includes timber wall panels, worn tile, stitched laundry, canvas bags, wire carts, a reading lamp and an animated fan. The scene remains a modeled interpretation rather than a scan of a real Japanese shop. See [asset sources and license details](assets/people/SOURCES.txt).

## The cutaway room

The alternative 2.5D cutaway is built in Canvas. Furniture, enamel casings, clothes, paper figures, wall glazing, rain and light in this analytical view are drawn in code.

Choose a person and click an open floor tile to walk there. Routing uses an eight-neighbor grid with collision-checked edges against the same furniture footprints used by the distance calculations. Dragging is also available. Arrow keys move the selected person when the canvas is focused. Camera controls turn and zoom the scene. The floor-plan button exposes the same world from overhead, and the sight/attention button toggles analytical fields.

An adjacent person opens an idle machine door. A running machine stays locked, and a machine with its door open cannot start. The aisle lights up when someone is between the tables, and a shared ground shape appears for a three-person cluster.

Rendering and measurement share the same ground coordinates. The visibility model still treats furniture footprints as solid plan obstructions. It is a stylized planar simulation, not a full 3D visibility, lighting, eye-tracking, or pedestrian-behavior model. Decorative overhead fixtures do not block walking.

The pre-cutaway version is retained in the Git tag `before-spatial-stage-20261105`.

## A room with nine people

The original four are joined by a blue coat carrying a wash basket, a student with a phone and backpack, a seated reader, a red scarf with a laundry bag, and a yellow raincoat with a folded umbrella. Each has its own normalized five-part attention distribution. The figures have different clothes, hair, props, and standing or seated poses.

The register shows each person's current activity and remains selectable. It is three columns on desktop and two on narrow screens. Both distance selectors include the current population.

## Spatial agents

The Spatial Agents workshop replaces the earlier station scripts with two goal-driven types. The previous nine-person version is retained in `before-spatial-agents-20261105`.

- **Customers** discover a washer, wash, discover a dryer, dry, fold at a table, and return to their remembered starting place. Their performance target is all four steps within 240 simulation seconds, with shorter travel preferred.
- **The attendant** discovers and inspects all 14 machines, repairing faults encountered along the way. The inspection target is 180 simulation seconds; elapsed time, walked distance, inspection count and repairs remain visible. Inspection requires a recent visual observation within 75 plan units. Repair requires approaching the machine and spending four simulation seconds there.

Each person starts with a remembered home position and a partial first observation, not the complete map. Customers see a 100-degree cone up to 210 plan units; the attendant sees 125 degrees up to 250 units. Furniture footprints occlude these views. Recognizing an object reveals its own extent, a simplified object-recognition assumption. It does not reveal hidden neighboring furniture or machine states.

Every person has a separate 50-by-29 belief grid, object records, last-seen people, a movement trail and landmark snapshots. A landmark records the last observed affordance or machine state, observation time, and its offset from that person's starting place. An unseen machine can change without silently updating their memory. The pocket map visualizes unknown floor, remembered floor, current vision, obstacles, occupants and landmarks. Switching people changes the map.

Planning uses A* over that person's belief grid. Unknown cells cost 1.65 times remembered free cells, encouraging routes through already learned places. Only remembered object footprints and currently sensed people enter the planner. A separate physical collision gate stops penetration; a collision reveals local information and prompts replanning. The legacy full-map route finder is not used by these agents.

People yield when the next step would bring bodies within 24 plan units, try known free sidesteps, and retry temporarily blocked destinations. A finished person can receive a local request to make room. This body threshold is distinct from the broader 1.2-meter personal-space warning. Remembered landmarks guide later visits and the final return; the notebook reports the measured return distance. There is no claim that a particular remembered route is globally optimal.

### A busier room

**9 MORE PEOPLE** adds nine customers with independent maps, bringing the room to 18 distinct people when used from the starting population. Guests already in the room count toward that capacity. **Shared traces** overlays unique-person counts per traversed floor tile and counts of people who independently discovered the same landmark. This is an observer's aggregate, never a shared map supplied to agents. **START OVER** restores the original nine people and clears knowledge, machine ownership, goals and aggregate traces.

**LOOK AROUND** rotates the selected person's sensor. **JAM A DRYER** changes the world; an agent must observe the fault before knowing it. Clicking a remembered landmark requests a route using that person's knowledge. Manual floor clicks and dragging remain available; **let them decide** returns control to the agent. Pause freezes simulation time and movement.

The **time** button cycles between 1×, 4× and 8× observation speeds. Time targets and machine durations use simulation seconds at every speed, with physics substeps kept at 40 milliseconds or less. Reset returns to 1×.

### Scope and verification

Wash, dry and folding times are compressed to 16, 13 and 6 simulation seconds. These timings, vision ranges, movement rules and goal deadlines are authored workshop parameters, not measured laundry cycles or a validated model of human cognition. Visibility remains planar. Agents' body centers are tracked on the floor plan, with a 0.388-meter fixture clearance that includes machine handles and other protrusions. Route planning applies clearance to the fixtures each agent knows, and local swept collision checks stop steps that would hit an unseen fixture. The observer can see the room while each agent's decisions remain limited to private observations.

`node tests/agents.cjs` checks independent partial maps, cone direction and occlusion, stale observations, planning without the full-map oracle, obstacle and person avoidance, goal progression, all-machine inspection, repair, 18-person initialization, aggregate evidence and reset. `AGENT_TEST_STEPS=3000 node tests/agents.cjs` runs a 300-simulation-second baseline plus a 30-second crowd check. The baseline check requires a completed customer sequence, all 14 machine inspections, and a completed repair. Completion times and yields depend on traffic and interaction.

The implementation follows the two-page assignment in [Spatial Agents](https://awmartin-xyz.s3.amazonaws.com/spatial-ai/assignments/spai-workshop-agents.pdf). A separate editable screenshot deck documents the evolving maps and aggregate behavior for submission.

**Mere Cui — Spatial AI, November 2026**
