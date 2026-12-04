This Figma Make file includes components from [shadcn/ui](https://ui.shadcn.com/) used under [MIT license](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md).

This Figma Make file includes photos from [Unsplash](https://unsplash.com) used under [license](https://unsplash.com/license).

## 3D models

`public/models/red-dragon.glb` is based on ["Red Dragon"](https://sketchfab.com/3d-models/red-dragon-77e89ab9b88a444cb51339c2ed3959a3) by [GadgetHamster](https://sketchfab.com/GadgetHamster), licensed under [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/).

Changes: textures downscaled to 2048² and converted to WebP, unused UV sets pruned, geometry quantised and Meshopt-compressed (56 MB → 2.7 MB) with `gltf-transform optimize`. Wing rig repaired and new flap/glide animations authored in Blender (`scripts/blender/`). At runtime: procedural neck, jaw and tail motion, membrane translucency and a custom "shadow extraction" shader.

`public/models/jinwoo.glb` and `src/assets/jinwoo-poster.webp` are based on ["Sung Jinwoo"](https://sketchfab.com/3d-models/sung-jinwoo-4391ce6201aa440c8da94e552f7b58c4) by [pgmugo1998](https://sketchfab.com/pgmugo1998), licensed under [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/).

Changes: the uncoloured sculpt was painted per vertex (no textures), its creases darkened, loose fragments removed, the arms and hands cut free of the coat, then reduced from 430k to 110k triangles (`scripts/blender/jinwoo.py`). A skeleton, skin weights and two animations (idle, arise) were added and the model Meshopt-compressed (`scripts/blender/jinwoo_rig.py`). At runtime: a custom cel shader with an ink outline.
