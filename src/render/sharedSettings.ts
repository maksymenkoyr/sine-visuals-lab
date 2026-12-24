import type { SceneSetting } from "./sceneSettings.ts";

/**
 * Settings that every scene has without declaring them: the same slider on
 * all of them, resting where the scene's own card says. `registerScene`
 * (scene.ts) appends them to a scene's `settings`, so a shared one is stored
 * per scene, saved in looks and share codes, sent to the pop-out and a TV,
 * glided and reset by the code that already does it for the scene's own. The
 * body never sees them: whoever draws the finished picture reads them
 * (compositor.ts). The panel shows them in the Master card, not with the
 * scene's own rows.
 */

export const FINISH_KEY = "finish";

/** The house finish's amount (pictureStage.ts has what it does). `rest` is the
 *  scene's own default, `SceneCard.finish`; 0 leaves the picture untouched. */
function finishSetting(rest: number): SceneSetting {
  return {
    key: FINISH_KEY,
    label: "Finish",
    description: "A soft glow round the bright parts, a fine grain, darker edges and softer whites. 0 is the scene as drawn.",
    group: "Post",
    min: 0,
    max: 1,
    step: 0.05,
    default: rest,
    masterScale: false,
    shared: true,
  };
}

export function sharedSettings(card: { finish?: number }): SceneSetting[] {
  return [finishSetting(card.finish ?? 0)];
}
