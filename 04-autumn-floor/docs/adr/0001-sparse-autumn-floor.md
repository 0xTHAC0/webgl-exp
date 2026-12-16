# 0001 · Sparse Autumn Floor

The approved visual target is the [five-leaf revision](../references/approved.png). The architecture below is proposed for the implementing agent. This directory currently contains the brief and reference.

## Composition and camera

Use Meadow’s fixed, straight-down orthographic view. Moss and exposed dark soil occupy most of the image. Place exactly five beech leaves in the initial desktop composition. The upper-left and right leaves are copper, the upper-middle and lower-right leaves are ochre, and the lower-middle leaf is russet. Preserve their different orientations, curled edges and fine veins. A metallic green beetle sits just right of centre. Tiny cream mushrooms provide scale. Keep the open ground between these subjects. On portrait screens, frame a playable patch at natural proportions.

## Decision

Build the moss, soil, stones and fine roots as a detailed static bed. Remove the five leaves, beetle and their shadows from any bed derived from the reference. Use separate, double-sided, curved leaf meshes with individually shaped outlines, stems, veins and undersides. Their cast shadows should move and soften with height. Keep mushrooms anchored with simple collision proxies where their caps or stems rise above the ground.

A sweep applies a local impulse at the point of contact. Give each leaf position, orientation, linear and angular velocity. An off-centre stroke produces torque. A flat leaf slides across damp soil, while an upturned edge catches a stronger sweep and briefly lifts. Gravity brings it down, contact friction slows it, and damping lets it settle. Vary mass, curl and friction across the five leaves. Use bounded fixed simulation steps, approximate leaf outlines for contact, and a sleep threshold to prevent idle jitter. Keep the leaves recoverable at the scene boundaries.

With only five leaves, rigid bodies with curved meshes are a practical first choice. A full deformable cloth simulation adds tuning cost and can make a dry leaf look limp. Model a little flex near the tip where it improves the silhouette. Model the beetle separately with six articulated legs, ground contact and a short avoidance response to a passing leaf. It can disappear under a leaf through depth occlusion and emerge at the far edge.

## Acceptance checks for takeover

- Compare the idle desktop capture against the master. Count five leaves, check the five placements, and confirm that moss, beetle and mushrooms are legible. Capture the portrait crop separately.
- Brush one leaf near the centre and repeat at its edge from the same starting pose. The first stroke should translate it more directly. The second should visibly rotate it. A distant leaf should remain at rest.
- Lift a curled leaf with a fast sweep and release it. Watch the underside, changing contact shadow, landing and eventual rest. Repeat against a twig, mushroom and another leaf to check clipping and ordering.
- Sweep all five aside. Inspect the uncovered bed for baked leaf silhouettes, repeated shadows or a second beetle. Let the beetle walk underneath a leaf and check that its legs and shadow disappear consistently.
- Replay a stroke at two frame rates, resize mid-interaction, cancel a touch and resume a suspended tab. Record any changes in travel distance, spinning or collision stability.
- Supply local run and build commands, desktop and portrait captures, and a short recording of the two stroke tests. List the sources and preparation steps for the bed, leaf materials and beetle so the reviewer can revise them independently.
