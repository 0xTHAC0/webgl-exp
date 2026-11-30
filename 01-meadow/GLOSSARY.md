# Meadow

The interactive, top-down procedural meadow rendered by this application.

## Language

**Meadow Field**:
The full browser viewport in which procedural vegetation is grown.
_Avoid_: canvas, map

**Vegetation Layer**:
A distinct visible population in the Meadow Field, such as grass blades, clover, or flowers.
_Avoid_: particle layer

**Fine Grass Layer**:
The dense, short vegetation layer that provides continuous meadow coverage beneath other plants.
_Avoid_: background grass

**Broadleaf Tuft**:
A deterministic cluster of larger, tapered leaf blades that establishes the meadow’s primary visual mass.
_Avoid_: grass clump, bush

**Accent Layer**:
The sparse clover and flower population placed within vegetation rather than across the field uniformly.
_Avoid_: decoration layer

**Undergrowth**:
The recessed dark-green field visible beneath and between vegetation layers.
_Avoid_: empty space, black hole

**Organic Boundary**:
The irregular seeded edge where vegetation density fades into the surrounding dark field.
_Avoid_: frame, mask

**Interaction Field**:
A GPU texture carrying transient movement or cut state that affects vegetation.
_Avoid_: mouse state, physics map

**Phase**:
One named lighting state of the meadow’s day-night cycle.
_Avoid_: theme, mode

**Scythe Path**:
The recent pointer trajectory sampled as the active scythe blade for cutting vegetation.
_Avoid_: cut line
