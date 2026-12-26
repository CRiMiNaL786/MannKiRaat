# Mann Ki Raat — Tamasha Mahal 2.2 character upgrade

A modular upgrade prepared for the existing `CRiMiNaL786/MannKiRaat` GitHub Pages site. It uses the previously developed detailed Tamasha Mahal build as the starting point. This package is **not a live GitHub commit**.

## Upload (GitHub Pages)

1. Download and extract this ZIP (do not upload the ZIP itself).
2. In your GitHub repository, keep the existing `audio/` directory and your old `amaan_mann_ki_raat_lowpoly.glb` as a fallback.
3. Copy the new `index.html`, `character-lab.html`, `css/`, `js/`, `models/` and `previews/` to the **root** of your existing main branch. Replace `index.html` when GitHub asks. Keep the folder structure exactly as shown.
4. Commit the files and wait for GitHub Pages to deploy. Test `https://criminal786.github.io/MannKiRaat/character-lab.html` before playing the full game. The lab can change model, rotate it, test animation clips and zoom to its face.
5. Open the main game; use 3P camera mode to see Amaan during play. The enemy should load automatically. If fetching a model fails, the original procedural model is still available.

For a local test, open the extracted folder in a terminal and run `python -m http.server 8000` (Python 3). Visit `http://localhost:8000/`. A web server is needed for JavaScript module and GLB loading. Online access to the original Three.js, Tailwind and font CDNs is required. The original audio is not bundled here; keep it from your repository.

## Files

- `index.html`: original gameplay interface; imports external styles and scripts.
- `css/game.css`: existing styles plus the 3D jumpscare overlay.
- `js/game.js`: existing map, rooms, collision, player, enemy AI, phone, objectives and audio integration; new character animation hookup.
- `js/characters.js`: named animation clips, model normalization, blend transitions, one-shot flash/attack and an isolated 3D capture scene.
- `models/amaan.glb`: original character derived from the user's prior design: white rolled-sleeve shirt, dark trousers, watch, camera, dark hair and beard. Rigged idle/walk/run/flash.
- `models/mitraman.glb`: original masked theatre-master variant, antique gold trim, burgundy split coat, amber eyes, rigged idle/walk/run/pose/attack. Distinct from the external video character.
- `previews/`: actual model renders (not concept illustrations).
- `source/`: editable Blender projects and the Python asset generator. These are optional for the game; you can keep them off GitHub Pages to reduce upload size.

## Known limitations

The characters are a first-pass stylized 3D prototype, not photoreal scanned characters. Motion is authored with keyframed skeleton poses, not motion capture or facial animation. In-place animation is mapped to the existing player/AI states, whose movement speed and collisions are unchanged. Custom GLBs lacking a named clip fall back to Idle/the first available clip. No new external recordings or music are included. This build has been statically validated and the models rendered; full browser playtesting on the target Android phone is still required.
