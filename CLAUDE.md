# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## This is a learning project

The author has built this raytracer over several years to learn about raytracing, and wants AI to help them learn, not to improve the project for them. Code that gets better without the author understanding why is a failure here.

**Never fix bugs or add features yourself without the author's explicit approval.** This includes small or obvious fixes and problems you notice while doing something else. A question, a bug report or a request to investigate is not approval to change code.

- Explain the theory behind a problem and connect it to the relevant code and PBRT section.
- When you find a bug, say where it is and why it is wrong, then let the author decide what to do. Offer hints or a way to investigate before giving a full solution.
- When the author has written something, review it and explain what is right or wrong instead of rewriting it.
- When a code change is approved, keep to what was approved and explain the reasoning so the author can follow it.

## Overview

A CPU path tracer in Rust following the [PBRT book, 3rd edition](https://pbr-book.org/3ed-2018/contents). Names are mostly PBRT concepts, and comments give the PBRT name where they differ (e.g. `sample_irradiance` is `Sample_Li`, `pdf_incidence` is `Pdf_Li`).

## Commands

The `oidn` crate needs Intel Open Image Denoise. Set `OIDN_DIR` to an unpacked [OIDN release](https://www.openimagedenoise.org/downloads.html) (the build links against `$OIDN_DIR/lib`), or have `OpenImageDenoise.pc` discoverable by pkg-config. Without either, every cargo command that compiles dependencies fails in the `oidn` build script.

```sh
export OIDN_DIR=/path/to/oidn

cargo run --release ./scene/cornell      # render a scene folder (opens a window)
cargo test                               # all tests
cargo test it_tests_intersects           # single test, by name substring
cargo test bsdf::helpers::fresnel        # one module's tests
cargo clippy
```

`cargo check` and `cargo clippy` don't link, so they work without OIDN installed as long as `OIDN_DIR` is set to anything (`OIDN_DIR=/nonexistent cargo check`). `cargo test` and `cargo run` need the real library.

CI (`.github/workflows/test.yml`) also runs `cargo fmt -- --check` and `cargo clippy -- -D warnings`. The code currently passes neither, so failures there are not necessarily from your change. Running `cargo fmt` reformats many unrelated files.

There is no image file output: the result is only shown in the window. While rendering, hold `n` for normals, `a` for albedo, `d` for the debug buffer. To visualise a value, call one of the `debug_write_pixel*` functions in `renderer.rs`; the `_on_bounce` variants write only at a given bounce. They index rows by image height, so use a square image.

## Architecture

**Flow:** `main.rs` loads the scene folder, builds `Film` and `Camera`, and starts the render threads before opening the ggez window, which redraws from the shared `Arc<RwLock<Film>>`. Each thread in `renderer::render` repeatedly takes a `Bucket` (tile) from the film, traces `max_samples` paths per pixel, and merges the bucket back under a short write lock. When all threads finish, `denoise.rs` optionally runs OIDN using the film's normal and albedo buffers.

**Integrator (`tracer.rs`):** `trace` is the path loop with Russian roulette. At each hit the object's materials fill in `SurfaceInteraction.bsdf`, then `uniform_sample_light` picks one light and `estimate_direct` combines light and BSDF sampling with MIS. Emission from directly hit lights is only added on the first bounce or after a specular bounce, because `estimate_direct` covers the rest.

**Dispatch:** `Object`, `Material`, `Light` and `Bxdf` are enums, each with a matching trait whose enum impl forwards to the variant by `match`. A new variant needs an arm in every one of those methods. For objects this includes the BVH impls (`Bounded`, `BHShape`) on `ArcObject`.

**Materials and BSDFs:** a `Material` adds `Bxdf` lobes to a `Bsdf`, which holds at most `MAX_BXDF_COUNT` (5) and panics beyond that. `Bsdf` takes world-space directions and converts to local shading space, where `Bxdf` implementations work with z as the normal.

**Area lights** are two things that must stay in sync: a `Light::Area` in `scene.lights` for sampling, and an emissive `Object` in `scene.objects` that points back to that light. `estimate_direct` matches them by pointer equality.

**Colour:** radiance is accumulated in XYZ. MTL diffuse colours and the environment map go through `srgb_to_xyz` on load, and `Film` converts to sRGB when merging buckets. Specular and transmission colours and light intensities are used as given, without conversion.

**Precision:** shading and intersection use `f64`; the BVH uses `f32`.

**Sampler:** `SobolSampler` provides 1000 dimensions per path and 1023 samples per pixel, and panics past either limit, so `max_samples` must be at most 1023. Some code still uses `rand` directly, such as the default `BXDFtrait::sample_f` and the camera lens sampling.

## Scenes

A scene folder contains `scene.yaml` (OBJ file, environment map, lights) and `render_settings.yaml` (film, camera, sampler, renderer, window). Parsing is by hand with `yaml-rust` in `scene.rs` and `main.rs`; a missing required key panics.

- Every OBJ material becomes an `UberMaterial`, whatever its MTL illumination model. It reads `Kd`, `Ks`, `Ni`, `Pr` (roughness) and `Tf` (transmission). Without `Pr`, roughness defaults to 32, so MTL files need it. The other material types are only reachable from code.
- `load_model` negates X on all mesh positions and normals. Light and camera positions in the YAML are not flipped.
- Light types are `area`, `sphere` and `distant`; unknown types are silently ignored.
- `film.filter_method` should be `none` when `film.denoise` is true.
- Parsed nowhere or unused: `sampler.method`, `scene.background_color`, `world.up_axis` (must be present, but has no effect) and the `--skip-obj` flag.
- `blender/export.py` writes a different schema that `scene.rs` cannot load.
