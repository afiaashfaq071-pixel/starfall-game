# GRIPLINE asset licence register

Status values: **original** (made by the project), **licensed** (licence evidence on file), **awaiting-approval** (supplied, rights not yet confirmed), **awaiting-supply** (needed, not yet provided).
No asset is claimed to be commercially licensed without evidence. Nothing here is legal advice.

| Asset | Type | File | Source | Licence | Commercial use | Attribution | Status |
|---|---|---|---|---|---|---|---|
| GRIPLINE circular emblem (Supra MK4 and GT-R R35 inspired cars) | Brand image, JPEG 1024x1024 | `public/assets/branding/gripline-logo.jpg` | Supplied by the project owner in chat as `17516.jpg`; approved as final branding | Not documented. Creation method and ownership evidence not provided | NOT VERIFIED. Owner to confirm | None known | awaiting-approval |
| GRIPLINE cinematic splash ("PRESENTED BY AK GAMING") | Brand image, JPEG 1280x720 | `public/assets/branding/gripline-splash.jpg` | Supplied by the project owner in chat as `17513.jpg`; approved as final branding | Not documented. Creation method and ownership evidence not provided | NOT VERIFIED. Owner to confirm | None known | awaiting-approval |
| Toyota Supra MK4 car model | 3D model | (none yet) | Not supplied | n/a | n/a | n/a | awaiting-supply |
| Nissan GT-R R35 car model | 3D model | (none yet) | Not supplied | n/a | n/a | n/a | awaiting-supply |
| Engine, tyre, exhaust, gear-shift, collision, ambience, menu audio | Audio | (none yet) | Not supplied | n/a | n/a | n/a | awaiting-supply |
| Fonts | Font | (none yet) | Not chosen | n/a | n/a | n/a | awaiting-supply |
| Map textures, landmark models, vegetation, building kits | Textures and models | (none yet) | Not supplied | n/a | n/a | n/a | awaiting-supply |
| Sky gradient, mountain backdrop, cloud, rain and snow visuals | Code-generated geometry and canvas-drawn sprites | `src/render/environment-build.ts` | Written in this project, no external files | Project code | Yes, project-owned | None | original |
| Test arena and placeholder car geometry | Code-generated geometry | `src/maps/content/test-arena.ts`, `src/render/car-view.ts` | Written in this project, no external files | Project code | Yes, project-owned | None | original |

## Notes
- The two branding images are stored byte-for-byte as supplied. Their SHA-256 values are checked by `tests/brand.test.ts`, so any edit or re-encode is caught.
- The splash image visibly shows Toyota and Nissan badges and the logo names the car models. Whether and how those marks may be used in a released game is an open decision for the owner; this register makes no claim either way.
- Do not add any model, texture or audio file without a row here. Source and licence must be recorded first.

## Asset folders
Only `public/assets/branding/` exists today. Planned, to be created when the first real file arrives (empty folders are not kept by Git): `cars/`, `maps/<map-id>/`, `audio/`, `fonts/`, `ui/`.
