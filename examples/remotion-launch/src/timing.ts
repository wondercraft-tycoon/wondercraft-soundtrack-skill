export const FPS = 30;
export const sec = (seconds: number) => Math.round(seconds * FPS);

export const TRANSITION = sec(0.5);

export const SCENES = {
  hook: sec(4),
  feature: sec(3.5),
  cta: sec(4),
};

export const FEATURES = [
  { id: "record", title: "Drop in a recording" },
  { id: "find", title: "See the best moments" },
  { id: "edit", title: "Edit it like text" },
];

// There is one transition after the hook and one after each feature. Each one overlaps two scenes.
export const TOTAL =
  SCENES.hook +
  FEATURES.length * SCENES.feature +
  SCENES.cta -
  (FEATURES.length + 1) * TRANSITION;
