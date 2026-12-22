export function sanitizeCompositionId(raw, fallback = "composition") {
  const cleaned = String(raw ?? "")
    .replace(/[^A-Za-z0-9_-]/g, "_")
    .slice(0, 64);
  return cleaned || fallback;
}

/**
 * Zero-dependency offline parsers for Remotion (.tsx/.jsx/.ts/.js) and
 * HyperFrames (.html/.htm) programmatic video compositions.
 *
 * Strictly offline: reads local text only, executes zero user code, makes zero network calls.
 */

const STRIP_TAGS_RE = /<[^>]+>/g;
const WHITESPACE_RE = /\s+/g;

function cleanText(raw) {
  return String(raw || "")
    .replace(STRIP_TAGS_RE, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(WHITESPACE_RE, " ")
    .trim();
}

function wordCount(text) {
  const cleaned = cleanText(text);
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Detect whether source text is a Remotion React composition or a HyperFrames HTML composition.
 */
export function detectFramework(sourceText, filePath = "") {
  const lowerPath = String(filePath).toLowerCase();
  if (
    /data-composition-id\s*=/.test(sourceText) ||
    /window\.__timelines/.test(sourceText) ||
    lowerPath.endsWith(".html") ||
    lowerPath.endsWith(".htm")
  ) {
    return "hyperframes";
  }
  if (
    /from\s+["']remotion["']/.test(sourceText) ||
    /<Sequence\b/.test(sourceText) ||
    /useCurrentFrame\s*\(/.test(sourceText) ||
    /\.(tsx|jsx|ts|js|mjs)$/.test(lowerPath)
  ) {
    return "remotion";
  }
  return "remotion";
}

function evalSimpleNumericExpr(expr, vars) {
  const trimmed = String(expr || "").trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed in vars) return Number(vars[trimmed]);

  // Support simple linear expressions like `i * 30`, `fps * 4`, `30 * 5`, `start + 90`
  const binaryMatch = trimmed.match(/^([A-Za-z_]\w*|\d+(?:\.\d+)?)\s*([*+\-/])\s*([A-Za-z_]\w*|\d+(?:\.\d+)?)$/);
  if (binaryMatch) {
    const left = /^\d/.test(binaryMatch[1]) ? Number(binaryMatch[1]) : vars[binaryMatch[1]];
    const right = /^\d/.test(binaryMatch[3]) ? Number(binaryMatch[3]) : vars[binaryMatch[3]];
    if (typeof left === "number" && !Number.isNaN(left) && typeof right === "number" && !Number.isNaN(right)) {
      if (binaryMatch[2] === "*") return left * right;
      if (binaryMatch[2] === "+") return left + right;
      if (binaryMatch[2] === "-") return left - right;
      if (binaryMatch[2] === "/" && right !== 0) return left / right;
    }
  }
  return null;
}

function extractConstNumbers(sourceText) {
  const vars = {};
  const re = /\b(?:const|let|export\s+const)\s+([A-Za-z_]\w*)\s*(?::\s*number)?\s*=\s*(\d+(?:\.\d+)?)\b/g;
  let m;
  while ((m = re.exec(sourceText)) !== null) {
    vars[m[1]] = Number(m[2]);
  }
  return vars;
}

/**
 * Parse a Remotion TSX/JSX composition into timed scenes.
 * Supports `<Sequence from={...} durationInFrames={...} name="...">...</Sequence>`,
 * optional `// @vo: ...` or `data-vo="..."` narration annotations, and JSX copy extraction.
 */
export function parseRemotion(sourceText, options = {}) {
  const vars = extractConstNumbers(sourceText);
  const fps = Number(options.fps || vars.FPS || vars.fps || 30);
  vars.fps = fps;
  vars.FPS = fps;

  const width = Number(vars.WIDTH || vars.width || 1920);
  const height = Number(vars.HEIGHT || vars.height || 1080);

  const compNameMatch =
    sourceText.match(/export\s+(?:const|function)\s+([A-Z][a-z][A-Za-z0-9_]*)/) ||
    sourceText.match(/export\s+default\s+function\s+([A-Z][A-Za-z0-9_]*)/) ||
    sourceText.match(/id\s*=\s*["']([^"']+)["']/);
  const compositionId = sanitizeCompositionId(compNameMatch ? compNameMatch[1] : "", "RemotionComposition");

  const scenes = [];
  const seqRe = /<Sequence\b([^>]*)>([\s\S]*?)<\/Sequence>/g;
  let match;
  let idx = 0;

  while ((match = seqRe.exec(sourceText)) !== null) {
    idx += 1;
    const attrs = match[1];
    const inner = match[2];

    const fromRaw = (attrs.match(/\bfrom=\{([^}]+)\}/) || attrs.match(/\bfrom=(\d+)/))?.[1];
    const durRaw = (attrs.match(/\bdurationInFrames=\{([^}]+)\}/) || attrs.match(/\bdurationInFrames=(\d+)/))?.[1];
    const nameRaw = (attrs.match(/\bname=["']([^"']+)["']/))?.[1];
    const sfxRaw = (attrs.match(/\bdata-sfx=["']([^"']+)["']/))?.[1] ||
      (inner.match(/\/\/\s*@sfx:\s*(.+)/))?.[1];

    const fromFrame = evalSimpleNumericExpr(fromRaw, vars) ?? (idx - 1) * fps * 3;
    const durationFrames = evalSimpleNumericExpr(durRaw, vars) ?? fps * 3;

    // Extract narration from explicit @vo comment or data-vo prop, falling back to visible JSX text
    const voCommentMatch = inner.match(/\/\/\s*@vo:\s*(.+)/) || inner.match(/\/\*\s*@vo:\s*([\s\S]*?)\*\//);
    const voAttrMatch = inner.match(/\b(?:vo|voiceover|narration|data-vo)=["']([^"']+)["']/);
    const textLiterals = [];
    const jsxTextRe = />([^<>{}]+)</g;
    let tm;
    while ((tm = jsxTextRe.exec(inner)) !== null) {
      const t = cleanText(tm[1]);
      if (t.length >= 2) textLiterals.push(t);
    }

    const onScreenText = textLiterals.join(" · ");
    const voiceover = cleanText(
      (voCommentMatch && voCommentMatch[1]) ||
      (voAttrMatch && voAttrMatch[1]) ||
      textLiterals.join(". ")
    );

    const startSec = Number((fromFrame / fps).toFixed(3));
    const durationSec = Number((durationFrames / fps).toFixed(3));
    const endSec = Number((startSec + durationSec).toFixed(3));

    scenes.push({
      scene_id: `scene_${String(idx).padStart(2, "0")}`,
      label: nameRaw || `Sequence ${idx}`,
      start_frame: Math.round(fromFrame),
      duration_frames: Math.round(durationFrames),
      end_frame: Math.round(fromFrame + durationFrames),
      start_sec: startSec,
      duration_sec: durationSec,
      end_sec: endSec,
      on_screen_text: onScreenText,
      voiceover,
      word_count: wordCount(voiceover),
      sfx_hint: sfxRaw ? cleanText(sfxRaw) : null,
    });
  }

  scenes.sort((a, b) => a.start_sec - b.start_sec);

  const declaredTotalFrames =
    evalSimpleNumericExpr(vars.DURATION_IN_FRAMES || vars.durationInFrames, vars) ||
    (scenes.length > 0 ? Math.max(...scenes.map((s) => s.end_frame)) : fps * 15);
  const totalDurationSec = Number((declaredTotalFrames / fps).toFixed(3));

  return {
    framework: "remotion",
    composition_id: compositionId,
    fps,
    width,
    height,
    aspect_ratio: width === height ? "1:1" : width > height ? "16:9" : "9:16",
    total_frames: Math.round(declaredTotalFrames),
    total_duration_sec: totalDurationSec,
    scenes,
  };
}

/**
 * Parse a HyperFrames HTML composition (`data-composition-id`, `class="clip"`, `data-start`, `data-duration`).
 */
export function parseHyperframes(sourceText, options = {}) {
  const fps = Number(options.fps || 30);

  const rootMatch = sourceText.match(/<[^>]*data-composition-id=["']([^"']+)["'][^>]*>/i);
  const rootTag = rootMatch ? rootMatch[0] : "";
  const compositionId = sanitizeCompositionId(rootMatch ? rootMatch[1] : "", "main");

  const width = Number((rootTag.match(/data-width=["'](\d+)["']/i))?.[1] || 1080);
  const height = Number((rootTag.match(/data-height=["'](\d+)["']/i))?.[1] || 1920);
  const rootDuration = Number((rootTag.match(/data-duration=["'](\d+(?:\.\d+)?)["']/i))?.[1] || 0);

  const scenes = [];
  const clipRe = /<([a-z0-9]+)\b((?:(?!data-composition-id)[^>])*\bdata-start=["'][^"']+["'](?:(?!data-composition-id)[^>])*)>([\s\S]*?)<\/\1>/gi;
  let match;
  let idx = 0;

  while ((match = clipRe.exec(sourceText)) !== null) {
    const attrs = match[2];
    const inner = match[3];
    // Skip root container itself if matched
    if (/data-composition-id=/i.test(attrs)) continue;

    const startVal = Number((attrs.match(/data-start=["'](\d+(?:\.\d+)?)["']/i))?.[1]);
    const durVal = Number((attrs.match(/data-duration=["'](\d+(?:\.\d+)?)["']/i))?.[1]);
    if (Number.isNaN(startVal) || Number.isNaN(durVal)) continue;

    idx += 1;
    const idAttr = (attrs.match(/\bid=["']([^"']+)["']/i))?.[1];
    const trackAttr = Number((attrs.match(/data-track-index=["'](\d+)["']/i))?.[1] ?? 0);
    const voAttr = (attrs.match(/data-vo=["']([^"']+)["']/i))?.[1];
    const sfxAttr = (attrs.match(/data-sfx=["']([^"']+)["']/i))?.[1];

    const visibleText = cleanText(inner);
    const voiceover = cleanText(voAttr || visibleText);
    const startSec = Number(startVal.toFixed(3));
    const durationSec = Number(durVal.toFixed(3));
    const endSec = Number((startSec + durationSec).toFixed(3));

    scenes.push({
      scene_id: `clip_${String(idx).padStart(2, "0")}`,
      label: idAttr || `Clip ${idx}`,
      track_index: trackAttr,
      start_frame: Math.round(startSec * fps),
      duration_frames: Math.round(durationSec * fps),
      end_frame: Math.round(endSec * fps),
      start_sec: startSec,
      duration_sec: durationSec,
      end_sec: endSec,
      on_screen_text: visibleText,
      voiceover,
      word_count: wordCount(voiceover),
      sfx_hint: sfxAttr ? cleanText(sfxAttr) : null,
    });
  }

  scenes.sort((a, b) => a.start_sec - b.start_sec);

  const totalDurationSec =
    rootDuration > 0
      ? rootDuration
      : scenes.length > 0
        ? Math.max(...scenes.map((s) => s.end_sec))
        : 15;

  return {
    framework: "hyperframes",
    composition_id: compositionId,
    fps,
    width,
    height,
    aspect_ratio: width === height ? "1:1" : width > height ? "16:9" : "9:16",
    total_frames: Math.round(totalDurationSec * fps),
    total_duration_sec: Number(totalDurationSec.toFixed(3)),
    scenes,
  };
}

export function parseComposition(sourceText, filePath = "", options = {}) {
  const framework = options.framework || detectFramework(sourceText, filePath);
  if (framework === "hyperframes") {
    return parseHyperframes(sourceText, options);
  }
  return parseRemotion(sourceText, options);
}
