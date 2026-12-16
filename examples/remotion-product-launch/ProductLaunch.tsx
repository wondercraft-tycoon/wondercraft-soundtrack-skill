import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const DURATION_IN_FRAMES = 450; // 15 seconds

export const ProductLaunch: React.FC = () => {
  const frame = useCurrentFrame();

  return (
    <AbsoluteFill style={{ backgroundColor: "#000423", color: "#FFFFFF" }}>
      <Sequence from={0} durationInFrames={120} name="Hook">
        {/* @vo: Your SaaS ships weekly. Launch videos should too. */}
        <h1>Weekly releases. Zero video bottleneck.</h1>
      </Sequence>

      <Sequence from={120} durationInFrames={180} name="Dashboard Demo" data-sfx="Crisp tactile UI click followed by subtle metric reveal shimmer">
        {/* @vo: Connect AcmeFlow to your GitHub API and SCORM portal to localize demos automatically. */}
        <h2>Automated API + SCORM Localization</h2>
        <p>Frame {frame} · Built for Marketing and L&amp;D teams</p>
      </Sequence>

      <Sequence from={300} durationInFrames={150} name="CTA">
        {/* @vo: Start free with AcmeFlow CLI and ship your demo in five minutes. */}
        <h2>Try AcmeFlow Free</h2>
      </Sequence>
    </AbsoluteFill>
  );
};
