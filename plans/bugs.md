# Bugs found in the raytracer

Written 2026-12-25, from reading all of `src/`. Nothing in the source was changed.

Each entry says where the bug is, why it is wrong, and gives a hint instead of a patch.
Section numbers refer to PBRT 3rd edition.

**How sure is each one?**

- **Measured**: reproduced with a small numeric test in a throwaway copy of the code.
- **Cause confirmed**: also measured, and changing only the suspected cause gave the expected value.
- **From reading**: follows from the code, but not run.

## Overview

| # | Bug | Seen in | Confidence |
|---|---|---|---|
| 1 | Sphere lights ignore distance | `mis` | Cause confirmed |
| 2 | Environment light pdf is wrong | `triangle`, `buddha` | Cause confirmed |
| 3 | Lights in mirrors are counted twice | smooth materials | Cause confirmed |
| 4 | Smooth materials lose most of their diffuse light | `cornell`, `triangle` | Cause confirmed |
| 5 | Light sampling through rough glass is always zero | `cornell`, `buddha` | Cause confirmed |
| 6 | Colours are multiplied in XYZ | all scenes | Measured |
| 7 | Distant light makes the whole sky glow | `buddha` | Measured |
| 8 | Skewed area lights are hit in the wrong place | `buddha` | Measured |
| 9 | Shadow terminator fix is inverted for OBJ meshes | smooth-shaded meshes | Measured |
| 10 | Smooth and rough glass scale radiance differently | glass | Measured |
| 11 | Rounding can produce NaN in the microfacet code | rare bright pixels | Measured |
| 12 | Non-square images are stretched | any non-square image | Measured |
| 13 | Wrong lobe is sampled when some are filtered out | `GlassMaterial` | Cause confirmed |
| 14 | Oren-Nayar takes degrees as radians | `MatteMaterial` | Measured |

Smaller issues are at the end.

---

## Lights

### 1. Sphere lights ignore distance

**Where:** `src/objects/sphere.rs:181`, `Sphere::pdf`

`pdf` returns `1 / area`. That is a density over the *surface of the sphere*. `estimate_direct`
integrates over *directions*, so it needs a density over solid angle. The two differ by the
Jacobian

    pdf_solid_angle = distance² / (|cos θ_light| · area)

That `distance²` is where inverse-square falloff comes from. Without it, a sphere light is almost
equally bright at any distance. `Rectangle::pdf` and `Triangle::pdf` do this conversion correctly.

**Measured** (radius 0.5, L = 1, floor albedo 0.5):

| Distance | Got | Expected |
|---|---|---|
| 2 | 0.109 | 0.0313 |
| 5 | 0.115 | 0.0050 |
| 10 | 0.119 | 0.00125 |

**Hint:** compare with `Rectangle::pdf`. What should the pdf be for a direction that misses the sphere?

**Read:** 14.2.2. PBRT then improves on this by sampling only the cone the sphere covers.

### 2. Environment light pdf is wrong

**Where:** `src/lights/infinite_area.rs:66` (`sample_irradiance`) and `:86` (`pdf_incidence`)

The code picks θ and φ uniformly, so the solid angle pdf is `1 / (2π² sin θ)`. There are two problems:

1. `sample_irradiance` multiplies the pdf by the radiance found in that direction. The estimator then
   divides by it, so the radiance cancels out: bright and dark directions contribute the same.
2. `pdf_incidence` always returns `1.0`. MIS only works if both techniques report the real density
   for the same direction, otherwise the weights don't add up to 1.

PBRT has a `mapPdf` factor in this spot. That is the *normalised* density of a sampler that picks
bright pixels more often. This sampler doesn't do that, so its factor is 1.

**Measured** (constant environment, floor albedo 0.5):

| Environment L | Got | Expected |
|---|---|---|
| 1.000 | 0.113 | 0.500 |
| 0.502 | 0.045 | 0.251 |
| 0.125 | 0.006 | 0.063 |

**Hint:** both functions should give the same number for the same direction. A constant environment
is a good test, because the answer is simply `albedo · L`.

**Read:** 14.2.4, and 13.10 for MIS.

### 7. Distant light makes the whole sky glow

**Where:** `src/lights/distant.rs:62`, `environment_emitting`

This is PBRT's `Le`: the radiance a ray picks up when it leaves the scene. A distant light is a delta
light, shining from exactly one direction, so a random ray has zero chance of hitting it. PBRT leaves
`Le` at zero for it. Here it returns `self.intensity` for every direction.

**Measured:** a camera ray into empty sky returns 0.5 with a distant light of 0.5. In `buddha` this
adds 0.5 to the background and to what mirrors and smooth glass see.

**Hint:** what does the default in `LightTrait` return?

**Read:** 12.4 and 12.6.

### 8. Skewed area lights are hit in the wrong place

**Where:** `src/objects/rectangle.rs:78`, `test_intersect`

The hit point is projected onto `side_a` and `side_b` separately. That only gives the right
coordinates when the sides are perpendicular. `sample_point` and `area` do handle a parallelogram, so
sampling and intersection disagree about the shape.

The first light in `scene/buddha/scene.yaml` has sides `[3,3,0]` and `[0,-3,3]`, with a dot product
of -9.

**Measured:** intersection accepts only 50% of the points sampled on that light. The rest get pdf 0
and are thrown away.

**Hint:** write the hit point as `p = a·side_a + b·side_b` and take the dot product with both sides.
You get two equations with two unknowns. Or decide that only rectangles are allowed and check on load.

---

## BSDFs

### 3. Lights in mirrors are counted twice

**Where:** `src/bsdf.rs:89`, `:143`, `:161`, `:195`, `:223`, together with `BXDFTYPES::ALL` at `:287`

`estimate_direct` asks for "everything except specular". The check is `intersects`, which means *at
least one flag in common*. A mirror is `REFLECTION | SPECULAR`, so it still matches on `REFLECTION`.
PBRT's `MatchesFlags` requires *all* of the lobe's flags to be allowed.

The mirror is therefore sampled in `estimate_direct`, which adds the light. Then `trace` sees
`specular_bounce == true` and adds the same light again.

**Measured:** a perfect mirror showing a light with L = 1 returns 2.0.

**Hint:** think about which side of `contains` each value belongs on. Then look at `ALL`: it includes
`REFRACTION` but not `TRANSMISSION`. With a strict check, transmission lobes would never match.

**Read:** 9.1 for `MatchesFlags`, 14.3 for why specular lobes are left out.

### 4. Smooth materials lose most of their diffuse light

**Where:** `src/bsdf/specular_reflection.rs:31`, `src/bsdf/specular_transmission.rs:50`,
and `src/bsdf.rs:140`

A perfect mirror reflects into a single direction. The chance that some *other* direction happens to
match it is zero, so `pdf()` must return 0. Only `sample_f` may report 1, because it chose that
direction itself. Here `pdf()` returns 1.0.

When a material has both a diffuse and a specular lobe, that 1.0 is added to the pdf of every diffuse
sample. The pdf is too high, so the result is too dark.

The condition at line 140 has a related problem. It uses `||` where PBRT uses `&&`, so other lobes'
pdfs are also added when a specular lobe was chosen.

**Measured** (`Kd` 0.8, `Ks` 0.5, roughness 0): total reflectance is 0.153 and should be 0.821. The
same material with roughness 0.5 gives 0.818, so brightness jumps when roughness crosses 0.001.

**Hint:** `test_specular_reflection_pdf` asserts the wrong value, so it will need to change too.

**Read:** 8.2 and 14.1.

### 5. Light sampling through rough glass is always zero

**Where:** `src/bsdf.rs:203` and `:273`, `shift_cos_in`

The shadow terminator factor uses `wi · shading_normal`. For transmitted light, `wi` is on the other
side of the surface, so that cosine is negative and `.max(0.0)` turns the result into zero.

This doesn't only add noise, it loses energy. MIS splits the light between two techniques, and one of
them always returns zero while the other is still weighted down.

**Measured:** for a light behind rough glass the estimate is 0.283, while BSDF sampling alone gives 0.410.

**Hint:** should this factor depend on which side `wi` is on? Also, `Bsdf::sample_f` doesn't apply it
at all, so the two MIS techniques use slightly different BSDFs. And at `cos_in == 0` it computes 0/0.

### 10. Smooth and rough glass scale radiance differently

**Where:** `src/materials/uber.rs:75`, `src/materials/glass.rs:35`, and `Bsdf::new(*si, None)` in all materials

Radiance is compressed or spread when light refracts, by a factor `(η_i / η_t)²`. A path tracer
that starts at the camera carries radiance, so it needs `TransportMode::Radiance`. The smooth
materials pass `Importance`, which skips the factor. `MicrofacetTransmission` always applies it.

**Measured** (entering glass, IOR 1.5): smooth gives 0.960, almost-smooth rough glass gives 0.427.

For a closed glass object the factor cancels when the ray leaves. You see the difference when a path
ends inside the glass, or with an open mesh.

**Hint:** when you change this, `eta_scale` in `trace` starts to matter. It is always 1 now, because
no material passes its IOR to `Bsdf::new`. Also check `tracer.rs:123`: it computes `q` from
`contribution`, where PBRT uses the scaled `rr_contribution`.

**Read:** 8.2 and 14.5.

### 11. Rounding can produce NaN in the microfacet code

**Where:** `src/bsdf/helpers.rs:18`, `sin_2_theta`

The code is `1.0 - cos_2_theta(w).max(0.0)`. The `max` applies to cos², which is never negative. It
should protect the whole subtraction. If rounding makes `w.z` slightly larger than 1, the result is
negative, its square root is NaN, and so are `D` and `lambda`.

**Measured:** when a direction equals the shading normal, `w.z` is above 1 in 18.7% of random cases. A
direction lining up that exactly is rare, so expect single pixels, not large areas.

The clamp in `trace` hides it: `NaN.min(15.0)` is 15, so a NaN becomes a very bright sample. This may
be part of the "creates spots" todo in `plastic.rs:43`, but I haven't shown that.

**Hint:** compare the position of the brackets with PBRT's `Sin2Theta`. In the same file, `sin_phi`
returns 1 at the pole where PBRT returns 0, so sin² + cos² is 2 there. "Microfacet normals spread too
wide" under Smaller issues shows what that does to sampling.

**Read:** 8 (introduction) and 8.4.

### 13. Wrong lobe is sampled when some are filtered out

**Where:** `src/bsdf.rs:118-127`

`chosen_index` is a position in the *filtered* list `bxdfs_matching`, but it is used to index the
*full* list `self.bxdfs`. That only works when the filter removes nothing before the chosen lobe.

**Measured:** asking a `GlassMaterial` for `REFLECTION` returns the transmission lobe.

**Hint:** `bxdfs_matching` already holds the index you need. The comparison at line 143 uses the same
variable. Scenes loaded from OBJ don't trigger this today, because of their lobe order.

### 14. Oren-Nayar takes degrees as radians

**Where:** `src/bsdf/oren_nayar.rs:17` and `src/materials/matte.rs:28-35`

`MatteMaterial` clamps roughness to 0-90, so it is meant as degrees. PBRT converts σ to radians before
computing A and B. Here σ = 20 is used as 20 radians, which is effectively maximum roughness.

**Measured** (one direction, σ = 20, white surface): `f·π` is 0.703, and 0.982 after converting to
radians.

**Hint:** the clamped value `sigma` is also never used, `self.roughness` is passed on instead.

**Read:** 8.4.1.

---

## Colour

### 6. Colours are multiplied in XYZ

**Where:** `src/scene.rs:252` (`Kd` to XYZ), then every `component_mul` in `src/tracer.rs`

XYZ is fine for *adding* light, because converting from RGB is linear. Reflection *multiplies* light
by a colour per channel, and that gives a different answer in XYZ than in RGB.

**Measured** (converted back to linear RGB):

| Calculation | Result | Expected |
|---|---|---|
| red × red | (0.48, -0.08, 0.00) | (1, 0, 0) |
| red × green | (0.24, 0.14, -0.02) | (0, 0, 0) |
| white, 5 bounces | (0.21, 1.19, 1.46) | (1, 1, 1) |

White has Z = 1.089, so a white surface reflects more Z than it receives and turns blue over several
bounces. In the other direction, a light of `[1,1,1]` is used as XYZ and looks pinkish:
(1.20, 0.95, 0.91).

**Hint:** choose one space for all light transport (PBRT's `RGBSpectrum` uses linear RGB) and look at
where conversion is really needed. sRGB gamma and the RGB-to-XYZ matrix are separate steps, and
`srgb_to_xyz` does both. Check whether Blender's `Kd` values are gamma encoded or already linear.

**Read:** 5.2, 5.3 and 7.9.

---

## Geometry and camera

### 9. Shadow terminator fix is inverted for OBJ meshes

**Where:** `src/objects/triangle.rs:280`, `:304` and `:403`, caused by `src/scene.rs:229`

`compute_shading_position` moves the hit point outwards on convex surfaces. It decides what is convex
from a geometry normal based on vertex order. `load_model` negates X, which mirrors the mesh and
reverses that order, so this normal points inwards. `SurfaceInteraction::new` corrects the normal
later, but this check runs before that.

**Measured** (one triangle on a unit sphere):

| Mesh | Surface | Hit point moves |
|---|---|---|
| Not mirrored | convex | 0.0144 outwards, correct |
| Mirrored, as loaded | convex | not at all, so no fix |
| Mirrored, as loaded | concave | 0.0144 *into* the surface |

In the last case, the shadow ray and the next bounce both hit the triangle they started from. Expect
dark patches on smooth concave areas.

**Hint:** which normal is reliable at that point in the function? When this works, look at glass:
refracted rays would start above the surface and may hit the same triangle again. I expect this from
the code but haven't tested it.

**Read:** 3.1. PBRT tracks mirrored shapes with `transformSwapsHandedness`.

**See also:** "Convex shadow edges stay jagged" under Smaller issues. Fixing this bug is not enough for those.

### 12. Non-square images are stretched

**Where:** `src/camera.rs:42` and `src/main.rs:332`

`aspect_ratio` is passed to `Camera::new` but never used, and the screen window is always -1 to 1 on
both axes.

**Measured:** a 200×100 image has a field of view of 90° both horizontally and vertically. All
current scenes are square, so you don't see it.

**Hint:** PBRT makes the screen window wider on the longer axis and leaves the matrices alone.

**Read:** 6.2.

---

## Smaller issues

All from reading, unless noted.

- **Wasted samples** (`uber.rs:78`): opaque rough materials still get a transmission lobe with colour
  zero. About a third of their bounces choose it and end the path. This is noise, not a wrong average.
  Measured: 39% of bounce samples are zero, including other causes.
- **Convex shadow edges stay jagged** (`bsdf.rs:186`, `Bsdf::f`): the shadow terminator fix (bug 9) moves
  the hit point so it can see a light that is just behind the flat triangle. But `reflect` is decided with
  the geometry normal, so `f` calls that light transmission. A diffuse material has no transmission lobe
  and returns zero. Correcting the normal in bug 9 therefore fixes the dark concave areas, but not this.
  PBRT makes the same choice, to avoid light leaks. Hint: which light directions was the fix meant to rescue,
  and which normal says they are in front?
- **Microfacet normals spread too wide** (`microfacet_distribution.rs:115`, `helpers.rs:41`): when the view
  direction is exactly along the shading normal, `cos_phi` and `sin_phi` both return 1. The rotation that
  uses them then also scales the slopes by √2, so the sampled normals no longer match the pdf. Only that exact
  direction is affected, so it is rare. Hint: work out the length of (cos φ, sin φ) at the pole.
- **Environment map precision** (`infinite_area.rs:121`): linear XYZ values are stored in 8 bits, which
  causes banding in dark areas. Values above 1 are cut off, so a white sky turns yellowish. Measured:
  (1.04, 1.00, 0.91).
- **Whole numbers in YAML** (`main.rs:291`, `:297`, `:331`): `as_f64()` returns `None` for `15`, only
  `15.0` works. So `clamp: 15` silently turns clamping off, and `focal_distance: 5` is ignored.
- **Filtered images shift by half a pixel** (`film.rs:155`): the `- 0.5` is commented out. PBRT needs
  it because pixel centres are at 0.5. Only affects `gaussian` and `mitchell`.
- **Crop is too large** (`film.rs:280`): buckets are cut off at the image size, not at `crop_end`.
- **Denoiser input** (`denoise.rs:38`): `clean_aux(true)` promises noise-free normals and albedo, but
  each pixel only keeps its last sample. Albedo is also in XYZ, while the image is sRGB.
- **Normals and albedo at bucket edges** (`film.rs:229`): with a filter, overlapping buckets add these
  up without dividing by a weight.
- **Maximum distance** (`triangle.rs:202`): triangles more than 1000 units away are invisible. There is
  already a todo for this.
- **Debug buffer** (`renderer.rs:317` and three more): rows are indexed by height instead of width. Can
  go out of bounds when the image isn't square.

### In code that isn't used yet

- `RoughDielectric::sample_f` (`rough_dielectric.rs:105`) computes the remapped `u` but passes `sample_2`.
- `RoughDielectric` has the `REFRACTION` flag but not `TRANSMISSION`, so `Bsdf::f` skips its transmission.
- `has_bxdfs_with_flags` (`bsdf.rs:74`) panics on empty slots.
- `Plane` (`plane.rs:63`) always shades with +Y as the normal, whatever `normal` is.

---

## Suggested order

1. **Sphere light (1)** and **environment light (2)**. Both are self-contained, have a large effect,
   and have an exact answer to test against.
2. **Flags (3)**, then **lobe index (13)**, then **specular pdf (4)**. They are in the same functions
   and affect each other, so test after each step.
3. **Transmission (5)**, then **radiance scaling (10)**.
4. **Colour (6)** last of the big ones. It changes every image, which makes other comparisons harder.

The rest can be done in any order.

A useful test for most of these is the *furnace test*: put an object in a constant environment and
compare with the known answer. It needs bug 2 to be fixed first.
