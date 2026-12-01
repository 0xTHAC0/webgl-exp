# Meadow

The interactive, top-down meadow rendered by this application.

## Language

**Meadow Field**:
The area inside the Frame where plants grow, drawn at a fixed 100 px per world unit.
_Avoid_: canvas, map

**Tuft**:
A seeded cluster of grass blades fanning out from one centre and sharing a height, a tone and a softness. Tufts are the meadow's main visual mass.
_Avoid_: grass clump, bush

**Blade**:
One opaque grass ribbon that rises towards the camera and bends towards its tip.
_Avoid_: shard, particle

**Flower**:
A daisy, buttercup, lavender head, pink, or clover leaf on a stem. Each kind keeps to its own drifts.
_Avoid_: decoration

**Ground**:
The damp soil, thatch and moss visible between Tufts.
_Avoid_: empty space, background

**Frame**:
The watercolour-edged rectangle, generated as an SVG mask, that bounds the Meadow Field. Plants thin out towards its painted edge, and a fringe of Flowers leans out over it.
_Avoid_: border, vignette

**Interaction Field**:
A GPU texture over the field that plants read each frame. There are four: wind, spring, slow and cut.
_Avoid_: mouse state, physics map

**Vortex**:
The whirl of air that forms when the pointer is held still. Letting go releases it as a Burst.
_Avoid_: swirl effect

**Burst**:
A ring of air running outwards from a click or a released Vortex, scattering Petals, Clippings and Critters.
_Avoid_: explosion, puff

**Petal**:
A petal knocked off a Flower by a quick hand, a Vortex, a click or the scythe. Heads regrow their petals over time.

**Clipping**:
A piece of cut grass thrown forward by the scythe. It tumbles in the wind and dries to hay.
_Avoid_: debris

**Critter**:
A butterfly, dragonfly, bee or firefly. Fireflies only light up at night, and their light falls on the plants around them.

**Phase**:
One named lighting state of the 240-second day cycle: dawn, midday, golden hour, dusk or night. A double tap locks one.
_Avoid_: theme, mode

**Stroke**:
One forward sweep of the scythe along its own edge. Only a Stroke cuts.
_Avoid_: cut line
