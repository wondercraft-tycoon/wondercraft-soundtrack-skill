import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import { Fragment } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { FEATURES, SCENES, sec, TRANSITION } from "./timing";

const Card = ({ title, color }: { title: string; color: string }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, sec(0.4)], [0, 1], {
    extrapolateRight: "clamp",
  });
  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        backgroundColor: color,
        color: "white",
        fontFamily: "sans-serif",
        fontSize: 90,
        justifyContent: "center",
      }}
    >
      <div style={{ opacity }}>{title}</div>
    </AbsoluteFill>
  );
};

const timing = linearTiming({ durationInFrames: TRANSITION });

export const LaunchVideo = () => (
  <AbsoluteFill>
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={SCENES.hook}>
        <Card title="Three weeks for one film?" color="#1b1b2f" />
      </TransitionSeries.Sequence>
      {FEATURES.map((feature) => (
        <Fragment key={feature.id}>
          <TransitionSeries.Transition presentation={slide()} timing={timing} />
          <TransitionSeries.Sequence durationInFrames={SCENES.feature}>
            <Card title={feature.title} color="#23395b" />
          </TransitionSeries.Sequence>
        </Fragment>
      ))}
      <TransitionSeries.Transition presentation={fade()} timing={timing} />
      <TransitionSeries.Sequence durationInFrames={SCENES.cta}>
        <Card title="Cutroom" color="#1b1b2f" />
      </TransitionSeries.Sequence>
    </TransitionSeries>
    {/* After build, import Soundtrack and mount <Soundtrack /> here. */}
  </AbsoluteFill>
);
