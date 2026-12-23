import { Composition, registerRoot } from "remotion";
import { LaunchVideo } from "./LaunchVideo";
import { FPS, TOTAL } from "./timing";

const Root = () => (
  <Composition
    id="LaunchVideo"
    component={LaunchVideo}
    durationInFrames={TOTAL}
    fps={FPS}
    width={1920}
    height={1080}
  />
);

registerRoot(Root);
