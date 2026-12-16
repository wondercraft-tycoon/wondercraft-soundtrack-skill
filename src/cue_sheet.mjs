/**
 * Generate deterministic offline soundtrack artifacts for Remotion & HyperFrames:
 * 1. sound-cue-sheet.json   — frame & ms timeline of voiceover, SFX, ducking envelope, pacing checks
 * 2. pronunciation.pls      — W3C PLS 1.0 brand pronunciation dictionary
 * 3. captions.srt & .vtt    — frame-aligned subtitles
 * 4. SoundtrackTrack.tsx    — drop-in Remotion <Audio> + ducking component (or soundtrack-snippet.html)
 * 5. mcp-render-plan.json   — ready-to-run Wondercraft MCP call plan (verified tools only)
 */

export const WONDERCRAFT_MCP_URL = "https://mcp.wondercraft.ai/mcp";
export const WONDERCRAFT_DOCS_URL = "https://docs.wondercraft.ai/mcp-server";
export const WONDERCRAFT_MODELS_URL = "https://www.wondercraft.ai/ai-models";
export const WONDERCRAFT_START_URL =
  "https://www.wondercraft.ai/mcp?utm_source=soundtrack_skill&utm_medium=oss_cli&utm_campaign=exp07_soundtrack_skill&ref=exp07_soundtrack_skill";

const MAX_WORDS_PER_SEC = 2.6;

const KNOWN_ACRONYM_ALIASES = {
  API: "A P I",
  SDK: "S D K",
  CLI: "C L I",
  MCP: "M C P",
  SSO: "S S O",
  SCORM: "skorm",
  LMS: "L M S",
  SQL: "sequel",
  SaaS: "sass",
  ARR: "A R R",
  MRR: "M R R",
  CTR: "C T R",
  ROAS: "row-az",
  CTA: "C T A",
  URL: "U R L",
  JSON: "jay-sawn",
  TSX: "T S X",
  HTML: "H T M L",
  CSS: "C S S",
  GSAP: "G-sap",
  SFX: "sound effects",
  "L&D": "L and D",
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatSrtTime(sec) {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function formatVttTime(sec) {
  return formatSrtTime(sec).replace(",", ".");
}

function inferSfxPreset(scene, index, totalScenes) {
  if (scene.sfx_hint) {
    return {
      type: "custom",
      prompt: scene.sfx_hint,
      gain_db: -8,
    };
  }
  const text = `${scene.label} ${scene.on_screen_text} ${scene.voiceover}`.toLowerCase();
  if (index === 0) {
    return {
      type: "hook_impact",
      prompt: "Crisp modern low-end whoosh and subtle glass chime opening impact, 0.8 seconds, commercial clean",
      gain_db: -9,
    };
  }
  if (index === totalScenes - 1 || /cta|try|start|demo|sign up|book|launch/.test(text)) {
    return {
      type: "cta_resolve",
      prompt: "Warm resolving synth chord swell with soft percussive tick for product end card, 1.2 seconds",
      gain_db: -8,
    };
  }
  if (/click|button|dashboard|toggle|ui|app|metric|chart|deploy/.test(text)) {
    return {
      type: "ui_click",
      prompt: "Clean tactile UI click and subtle upward confirmation pop, 0.4 seconds, minimal studio sound",
      gain_db: -10,
    };
  }
  return {
    type: "scene_transition",
    prompt: "Soft airy digital swipe whoosh transition between product slides, 0.5 seconds, clean",
    gain_db: -11,
  };
}

/**
 * Scan composition copy for acronyms, PascalCase/camelCase product terms, and hyphenated brand tokens
 * to seed a W3C PLS 1.0 pronunciation dictionary.
 */
export function extractPronunciationEntries(composition) {
  const combined = composition.scenes
    .map((s) => `${s.voiceover} ${s.on_screen_text}`)
    .join(" ");

  const entries = new Map();

  // 1. Known acronyms & technical terms present in text
  for (const [term, alias] of Object.entries(KNOWN_ACRONYM_ALIASES)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`);
    if (re.test(combined)) {
      entries.set(term, { grapheme: term, alias, reason: "technical_acronym" });
    }
  }

  // 2. CamelCase / PascalCase product identifiers (e.g., Wondercraft, HyperFrames, OpenTelemetry)
  const camelRe = /\b([A-Z][a-z]+[A-Z][A-Za-z0-9]*|[a-z]+[A-Z][A-Za-z0-9]*)\b/g;
  let m;
  while ((m = camelRe.exec(combined)) !== null) {
    const token = m[1];
    if (!entries.has(token)) {
      const spaced = token.replace(/([a-z])([A-Z])/g, "$1 $2");
      entries.set(token, { grapheme: token, alias: spaced, reason: "brand_or_product_name" });
    }
  }

  // 3. Unknown ALL-CAPS acronyms (2-5 letters)
  const capsRe = /\b([A-Z]{2,5})\b/g;
  while ((m = capsRe.exec(combined)) !== null) {
    const token = m[1];
    if (!entries.has(token) && !["THE", "AND", "FOR", "YOU", "NOW", "NEW", "PRO", "ALL", "ONE"].includes(token)) {
      entries.set(token, {
        grapheme: token,
        alias: token.split("").join(" "),
        reason: "uppercase_acronym",
      });
    }
  }

  return Array.from(entries.values());
}

export function buildPlsXml(entries, language = "en-US") {
  const lexemes = entries
    .map(
      (e) =>
        `  <!-- ${escapeXml(e.reason)} -->\n  <lexeme>\n    <grapheme>${escapeXml(e.grapheme)}</grapheme>\n    <alias>${escapeXml(e.alias)}</alias>\n  </lexeme>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<lexicon version="1.0"
      xmlns="http://www.w3.org/2005/01/pronunciation-lexicon"
      xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
      alphabet="ipa" xml:lang="${escapeXml(language)}">
${lexemes || "  <!-- Add brand names or acronyms below so narration pronounces them consistently -->"}
</lexicon>
`;
}

export function buildCaptions(scenes) {
  const spoken = scenes.filter((s) => s.voiceover && s.voiceover.trim().length > 0);
  const srtBlocks = [];
  const vttBlocks = ["WEBVTT\n"];

  spoken.forEach((sc, i) => {
    const idx = i + 1;
    srtBlocks.push(
      `${idx}\n${formatSrtTime(sc.start_sec)} --> ${formatSrtTime(sc.end_sec)}\n${sc.voiceover}\n`
    );
    vttBlocks.push(
      `${idx}\n${formatVttTime(sc.start_sec)} --> ${formatVttTime(sc.end_sec)}\n${sc.voiceover}\n`
    );
  });

  return {
    srt: srtBlocks.join("\n"),
    vtt: vttBlocks.join("\n"),
  };
}

export function buildRemotionTrackComponent(composition, cueSheet) {
  const voWindowsJson = JSON.stringify(
    cueSheet.voiceover_tracks.map((v) => ({
      id: v.id,
      from: v.start_frame,
      durationInFrames: v.duration_frames,
      file: v.expected_file,
    })),
    null,
    2
  );

  const sfxCuesJson = JSON.stringify(
    cueSheet.sfx_cues.map((c) => ({
      id: c.id,
      from: c.start_frame,
      durationInFrames: Math.max(15, Math.round(composition.fps * 1.2)),
      file: c.expected_file,
      volume: Number(Math.pow(10, c.gain_db / 20).toFixed(3)),
    })),
    null,
    2
  );

  return `import React from "react";
import { Audio, Sequence, staticFile } from "remotion";

/**
 * Generated by @wondercraft/soundtrack-skill (offline cue-sheet adapter)
 * Composition: ${String(composition.composition_id || "composition").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64)} (${composition.fps} fps, ${composition.total_duration_sec}s)
 *
 * Drop rendered audio files from Wondercraft Studio / MCP into public/audio/
 * and mount <SoundtrackTrack /> inside your root Remotion composition.
 */

const VOICEOVER_TRACKS = ${voWindowsJson};

const SFX_CUES = ${sfxCuesJson};

const MUSIC_BASE_VOLUME = 0.5;   // -6 dB during silent gaps
const MUSIC_DUCKED_VOLUME = 0.13; // -18 dB under narration

function musicVolumeAtFrame(frame: number): number {
  const inSpeech = VOICEOVER_TRACKS.some(
    (v) => frame >= v.from && frame <= v.from + v.durationInFrames
  );
  return inSpeech ? MUSIC_DUCKED_VOLUME : MUSIC_BASE_VOLUME;
}

export const SoundtrackTrack: React.FC = () => {
  return (
    <>
      {/* Background underscore generated via Wondercraft MCP generate_music (Google Lyria / ElevenLabs Music — https://www.wondercraft.ai/ai-models) */}
      <Audio
        src={staticFile("audio/underscore.mp3")}
        volume={(f) => musicVolumeAtFrame(f)}
      />

      {/* Scene-locked voiceover narration (Wondercraft Studio Speech / ElevenLabs / Google Gemini TTS) */}
      {VOICEOVER_TRACKS.map((track) => (
        <Sequence
          key={track.id}
          from={track.from}
          durationInFrames={track.durationInFrames}
          name={\`VO: \${track.id}\`}
        >
          <Audio src={staticFile(\`audio/\${track.file}\`)} volume={1.0} />
        </Sequence>
      ))}

      {/* Transition & UI SFX generated via Wondercraft MCP generate_sound_effect */}
      {SFX_CUES.map((cue) => (
        <Sequence
          key={cue.id}
          from={cue.from}
          durationInFrames={cue.durationInFrames}
          name={\`SFX: \${cue.id}\`}
        >
          <Audio src={staticFile(\`audio/\${cue.file}\`)} volume={cue.volume} />
        </Sequence>
      ))}
    </>
  );
};
`;
}

export function buildHyperframesAudioSnippet(composition, cueSheet) {
  const voLines = cueSheet.voiceover_tracks
    .map(
      (v) =>
        `  <audio id="${v.id}" class="clip" src="./audio/${v.expected_file}" data-start="${v.start_sec}" data-duration="${v.duration_sec}" data-track-index="10"></audio>`
    )
    .join("\n");

  const sfxLines = cueSheet.sfx_cues
    .map(
      (c) =>
        `  <audio id="${c.id}" class="clip" src="./audio/${c.expected_file}" data-start="${c.start_sec}" data-duration="1.0" data-track-index="11"></audio>`
    )
    .join("\n");

  return `<!-- Generated by @wondercraft/soundtrack-skill for HyperFrames (${String(composition.composition_id || "main").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64)}) -->
<!-- Paste inside #root after visual clips; place rendered audio files in ./audio/ -->
  <audio id="underscore" class="clip" src="./audio/underscore.mp3" data-start="0" data-duration="${composition.total_duration_sec}" data-track-index="9"></audio>
${voLines}
${sfxLines}
`;
}

export function buildSoundtrackBundle(composition, options = {}) {
  const voiceDirection =
    options.voiceDirection ||
    "Confident, crisp commercial brand narrator — clear articulation, natural cadence, zero hype";
  const musicPrompt =
    options.musicPrompt ||
    `Modern commercial product underscore, subtle pulse, clean percussion, ${Math.ceil(composition.total_duration_sec)} seconds, leaves midrange clear for narration`;

  const pacingWarnings = [];
  const voiceoverTracks = [];
  const sfxCues = [];

  composition.scenes.forEach((sc, idx) => {
    const wps = sc.duration_sec > 0 ? Number((sc.word_count / sc.duration_sec).toFixed(2)) : 0;
    if (wps > MAX_WORDS_PER_SEC) {
      const maxWords = Math.floor(sc.duration_sec * MAX_WORDS_PER_SEC);
      pacingWarnings.push({
        scene_id: sc.scene_id,
        label: sc.label,
        severity: "warning",
        words: sc.word_count,
        duration_sec: sc.duration_sec,
        words_per_sec: wps,
        message: `${sc.label} has ${sc.word_count} words in ${sc.duration_sec}s (${wps} wps > ${MAX_WORDS_PER_SEC} wps). Trim to <= ${maxWords} words or extend scene duration so narration does not overlap the next cut.`,
      });
    }

    if (sc.voiceover) {
      voiceoverTracks.push({
        id: `vo_${String(idx + 1).padStart(2, "0")}`,
        scene_id: sc.scene_id,
        label: sc.label,
        start_frame: sc.start_frame,
        duration_frames: sc.duration_frames,
        start_sec: sc.start_sec,
        duration_sec: sc.duration_sec,
        end_sec: sc.end_sec,
        text: sc.voiceover,
        word_count: sc.word_count,
        words_per_sec: wps,
        expected_file: `vo_${String(idx + 1).padStart(2, "0")}.mp3`,
      });
    }

    const sfx = inferSfxPreset(sc, idx, composition.scenes.length);
    sfxCues.push({
      id: `sfx_${String(idx + 1).padStart(2, "0")}`,
      scene_id: sc.scene_id,
      type: sfx.type,
      start_frame: sc.start_frame,
      start_sec: sc.start_sec,
      gain_db: sfx.gain_db,
      prompt: sfx.prompt,
      expected_file: `sfx_${String(idx + 1).padStart(2, "0")}.mp3`,
    });
  });

  const pronunciationEntries = extractPronunciationEntries(composition);
  const plsXml = buildPlsXml(pronunciationEntries);
  const captions = buildCaptions(composition.scenes);

  const cueSheet = {
    schema_version: "wondercraft-sound-cue-sheet/v1",
    framework: composition.framework,
    composition_id: composition.composition_id,
    fps: composition.fps,
    dimensions: {
      width: composition.width,
      height: composition.height,
      aspect_ratio: composition.aspect_ratio,
    },
    total_frames: composition.total_frames,
    total_duration_sec: composition.total_duration_sec,
    ducking_envelope: {
      music_base_db: -6,
      music_ducked_under_vo_db: -18,
      attack_ms: 120,
      release_ms: 280,
    },
    music_bed: {
      expected_file: "underscore.mp3",
      duration_sec: composition.total_duration_sec,
      prompt: musicPrompt,
      recommended_models: ["Google Lyria", "ElevenLabs Music"],
      models_catalog_url: WONDERCRAFT_MODELS_URL,
    },
    voiceover_tracks: voiceoverTracks,
    sfx_cues: sfxCues,
    pronunciation_count: pronunciationEntries.length,
    pacing_warnings: pacingWarnings,
  };

  const mcpRenderPlan = {
    schema_version: "wondercraft-mcp-soundtrack-plan/v1",
    mcp_server_url: WONDERCRAFT_MCP_URL,
    docs_url: WONDERCRAFT_DOCS_URL,
    start_url: WONDERCRAFT_START_URL,
    auth_env_var: "WONDERCRAFT_API_KEY",
    setup_commands: {
      claude_code: `claude mcp add --transport http wondercraft ${WONDERCRAFT_MCP_URL}`,
      gemini_cli: `gemini mcp add --transport http wondercraft ${WONDERCRAFT_MCP_URL}`,
    },
    free_discovery_steps: [
      {
        mcp_tool: "search_voices",
        purpose: "Find a studio commercial voice (ElevenLabs / Google Gemini TTS) or custom cloned brand voice",
        suggested_direction: voiceDirection,
      },
      {
        mcp_tool: "list_music_models",
        purpose: "List live music generation models (Google Lyria, ElevenLabs Music — see https://www.wondercraft.ai/ai-models)",
      },
      {
        mcp_tool: "list_sound_effect_models",
        purpose: "List live SFX generation models for UI clicks, transitions, and stingers",
      },
    ],
    billable_steps_require_user_confirmation: true,
    music_generation: {
      mcp_tool: "generate_music",
      poll_tool: "get_music_job",
      prompt: musicPrompt,
      duration_sec: Math.ceil(composition.total_duration_sec),
      output_target: "audio/underscore.mp3",
    },
    sfx_generations: sfxCues.map((cue) => ({
      id: cue.id,
      mcp_tool: "generate_sound_effect",
      poll_tool: "get_sound_effect_job",
      prompt: cue.prompt,
      output_target: `audio/${cue.expected_file}`,
    })),
    voiceover_narration: {
      surface: "Wondercraft Studio Speech (word-level pauses, emphasis, pronunciation.pls, custom brand voices)",
      recommended_engines: ["ElevenLabs", "Google Gemini TTS"],
      pronunciation_lexicon: "pronunciation.pls",
      tracks: voiceoverTracks.map((v) => ({
        id: v.id,
        start_sec: v.start_sec,
        duration_sec: v.duration_sec,
        text: v.text,
        output_target: `audio/${v.expected_file}`,
      })),
    },
    optional_broll_tools: {
      keyframes: "generate_image (Nano Banana, FLUX, ByteDance Seedream — https://www.wondercraft.ai/ai-models)",
      video_clips: "generate_video (ByteDance Seedance, Kling, MiniMax Hailuo, Google Gemini, HeyGen Avatar — https://www.wondercraft.ai/ai-models)",
    },
  };

  const integrationCode =
    composition.framework === "remotion"
      ? {
          filename: "SoundtrackTrack.tsx",
          content: buildRemotionTrackComponent(composition, cueSheet),
        }
      : {
          filename: "soundtrack-snippet.html",
          content: buildHyperframesAudioSnippet(composition, cueSheet),
        };

  return {
    composition,
    cueSheet,
    pronunciationEntries,
    plsXml,
    captions,
    mcpRenderPlan,
    integrationCode,
  };
}
