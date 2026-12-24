// Side-effect import: registers every built-in widget (mirrors
// src/render/scenes/index.ts's own registration pattern) so importing this
// one module is enough to reach the full registry — tests/sceneKeys.test.ts
// imports this rather than each widget file by name. deviceMenu.ts fetches it
// after the page's first paint (src/lateModule.ts): some widgets bring a
// scene's whole tables with them, which no first load should carry. Nothing
// else in src/ may import a file that registers one.
import "./itemBoxes.ts";
import "./sandZones.ts";
import "./danceMove.ts";
import "./alienPlay.ts";
import "./sweepPath.ts";
import "./presetPills.ts";
import "./modeLadder.ts";
import "./photos.ts";
