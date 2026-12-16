# 0001 · Rock Pool

**Historical proposal.** The shipped design uses a fully procedural, rock-free pool with two planted banks. The reference and takeover notes below describe the original brief.

The approved visual target is [Rock Pool B](../references/approved.png). The architecture below is proposed for the implementing agent. The experiment is partially scaffolded.

## Composition and camera

Use Meadow’s fixed, straight-down orthographic camera. In the reference, irregular basalt frames a broad patch of sunlit sand, with clearer turquoise water in the centre and a deeper current along the upper-right edge. Six translucent shrimp are individually readable by their eyes, antennae and offset shadows. Rose anemones occupy crevices and bright lettuce grows from several distinct anchor points. Preserve those proportions at the reference aspect ratio. On narrow screens, crop around the sandy opening while retaining a reachable plant and shrimp. Map input through the same camera transform used to draw the scene.

## Decision

Use Three.js for the animals, moving plants and water surface. A detailed static bed can carry sand, pebbles, shells and dry rock. Prepare a clean patch behind each moving animal or plant and remove its baked shadow. The current bed already removes the shrimp. Check the still for baked fronds, anemones, foam and sunlight before adding overlapping effects. Keep the supplied PNG as the comparison master.

A pointer drag deposits momentum along its path into a damped two-dimensional current field. Interpolate between input samples so a fast stroke leaves a continuous wake. Step the simulation at a fixed interval with a bounded catch-up after tab suspension. Use the shoreline mask for forcing, flow and refraction. Keep dry barnacles and rock edges stable. Current decays after release, while gentle ambient movement continues in the deeper channel.

Sample local flow at each lettuce blade. Pin its base, let the tip trail, then damp its return. Shrimp drift within the submerged region and tail-flick away from a nearby disturbance, with antennae leading during ordinary swimming. An anemone contracts after a nearby pulse and reopens slowly. Draw animal shadows onto the bed and refract submerged layers together. A horizon, camera tilt or whole-image ripple would lose the scale cues that make this view work.

A shallow two-dimensional field suits this camera and avoids the cost of volumetric water. Its tradeoff is that believable depth depends on consistent shadows, selective refraction and the changing light pattern on the bed.

## Starting point and handoff

`index.html` expects `pool.js`, which has not been created. `current.js` contains a preliminary raster shoreline and wave update. Its horizontal velocity currently decays in place. Add transport and verify the mask before relying on it for plant motion. `shrimp.js` contains preliminary segmented animals and separate shadows. Add shoreline avoidance and drive their response from the disturbed water. `public/pool.jpg` is the prepared shrimp-free bed. Scene assembly, optics, plant behaviour and browser validation remain open.

## Acceptance checks for takeover

- Capture the idle scene at the reference aspect ratio. Compare the exposed sand, upper-right channel, shoreline silhouettes, shrimp scale and shadow direction with the master. Inspect a moving shrimp’s former position for a duplicate or baked shadow.
- Drag from sand through lettuce into rock. The wake should remain in water, the frond tips should bend downstream, and the roots and dry rock should stay fixed.
- Sweep beside one shrimp and one anemone. Record the escape, contraction and return to rest. Animals across the pool should continue their own behaviour.
- Repeat the same recorded stroke at two frame rates. Compare wake travel and decay in seconds. Test touch release, pointer cancellation, resize and tab resume for jumps or persistent forcing.
- Supply local run and build commands, a desktop and portrait capture, and a short interaction recording. Record the device and observed frame time during a sustained drag so the reviewer can reproduce a performance issue.
