# Rules for implementation agents (OPG / opus 5.5)

Project root: `opus 5.5` (note the space — always quote paths).

1. **Hard rule:** the parent folder `..` contains other independent attempts. NEVER read, list,
   search, grep, run, build or look at anything outside `opus 5.5/` (except system tools, node_modules inside this folder,
   and Phaser docs/source in `opus 5.5/node_modules/phaser`). Scope every glob/grep/find to `opus 5.5/` or deeper. Do not edit
   `../prompt.md`, `../AGENTS.md`, `../.gitignore`, `../README.md`.
2. Read `PLAN.md` and `src/game/constants.js` first. They are the contract. You may ADD to `constants.js` (new keys,
   new tunables) but never rename/remove existing entries. Other agents work **in parallel** on other files right now.
3. Edit ONLY the files your brief says you own (plus new files you create inside your own module folder, and your own
   test scene `src/scenes/dev/<YourName>Test.js`). If you need a change in someone else's file, do NOT make it — describe
   it in your final report. Do not edit `package.json` / install npm packages unless your brief says so.
4. **Phaser 4.2.1** is installed. Its API differs from Phaser 3 in places (FX→Filters, DynamicTexture/RenderTexture need
   `.render()` after queuing draws, `setTintFill` changed to `setTint` + `setTintMode`, etc.). Before using any API you are not
   100 % sure about, check `node_modules/phaser/types/phaser.d.ts` or `node_modules/phaser/src/…`. Plain JS ES modules only.
5. Verify your work yourself, headlessly:
   - Start your own dev server in the background on YOUR port: `npx vite --config vite/config.dev.mjs --port <PORT> --strictPort`
   - Screenshot with `node tools/shot.mjs --url "http://localhost:<PORT>/?scene=<Key>" --out shots/<you>/x.png --wait 3000`
     (see the header of tools/shot.mjs for --keys/--mouse/--eval/--frames/--touch options) and LOOK at the PNG with the
     Read tool. Console errors and page errors are printed. Missing-audio decode errors are expected until audio lands.
   - Do NOT use the in-app browser pane tools or the iOS simulator (other agents share them) unless your brief says so.
   - Kill your dev server when done.
   - `npm run build` must succeed with your changes.
6. Do NOT git commit — the lead commits. Do not run `git checkout`/`reset`/`stash` or anything that touches other files.
7. Performance matters (target 60 fps with ~150 enemies on desktop, playable on iPhone): pool objects, avoid per-frame
   allocations, avoid per-frame canvas/texture regeneration.
8. Final report (≤ 350 words): what you built, the exact public API (exports, constructor/method signatures, events),
   any deviations from PLAN.md, known issues/TODOs, and requests for changes in files you don't own.
