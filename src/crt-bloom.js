(() => {
  const sourceCanvas = document.getElementById("main-canvas");
  const stage = sourceCanvas?.parentElement;

  if (!sourceCanvas || !stage) {
    console.warn("CRT pipeline: #main-canvas or its stage is missing.");
    return;
  }

  const CRT_STYLES = getComputedStyle(document.documentElement);
  const LOGICAL_WIDTH = Number.parseFloat(CRT_STYLES.getPropertyValue("--crt-logical-width")) ||
    sourceCanvas.width / 2;
  const LOGICAL_HEIGHT = Number.parseFloat(CRT_STYLES.getPropertyValue("--crt-logical-height")) ||
    sourceCanvas.height / 2;
  const PHOSPHOR_TRIADS = Number.parseFloat(CRT_STYLES.getPropertyValue("--crt-phosphor-triads")) ||
    505;
  const damperWireSetting = Number.parseFloat(CRT_STYLES.getPropertyValue("--crt-damper-wire-strength"));
  const DAMPER_WIRE_STRENGTH = Number.isFinite(damperWireSetting)
    ? Math.max(0, Math.min(1, damperWireSetting))
    : 0.03;
  const originalSourceOpacity = sourceCanvas.style.opacity;
  const originalStagePosition = stage.style.position;
  const BLOOM_SCALE = 4;
  const MAX_OUTPUT_PIXELS = 8_000_000;
  const BLOOM_THRESHOLD = 0.68;
  const BLOOM_KNEE = 0.2;
  const BLOOM_INTENSITY = 0.38;
  const CURVATURE = 0.008;
  const SCANLINE_STRENGTH = 0.36;
  const PHOSPHOR_STRENGTH = 1.0;
  const PHOSPHOR_GAP = 0.06;
  const SCREEN_BRIGHTNESS = 1.06;
  const SCREEN_CONTRAST = 1.06;
  const SCREEN_SATURATION = 1.04;
  const VIGNETTE_STRENGTH = 0.2;

  // WebGL renders offscreen. A 2D presentation canvas receives the completed
  // frame synchronously, so the display remains stable without preserveDrawingBuffer.
  const outputCanvas = document.createElement("canvas");
  const displayCanvas = document.createElement("canvas");
  displayCanvas.id = "crt-display";
  displayCanvas.setAttribute("aria-hidden", "true");
  Object.assign(displayCanvas.style, {
    position: "absolute",
    inset: "0",
    display: "block",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    zIndex: "2",
    opacity: "0"
  });

  const displayContext = displayCanvas.getContext("2d", {
    alpha: false,
    desynchronized: true
  });

  if (!displayContext) {
    console.warn("CRT pipeline: 2D presentation is unavailable; the original canvas will remain visible.");
    return;
  }

  const gl = outputCanvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance"
  });

  if (!gl) {
    console.warn("CRT pipeline: WebGL is unavailable; the original canvas will remain visible.");
    return;
  }

  const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision
    ? "highp"
    : "mediump";

  const vertexShaderSource = [
    "attribute vec2 aPosition;",
    "varying vec2 vUv;",
    "void main() {",
    "  vUv = aPosition * 0.5 + 0.5;",
    "  gl_Position = vec4(aPosition, 0.0, 1.0);",
    "}"
  ].join("\n");

  const sceneShaderSource = [
    "precision " + precision + " float;",
    "uniform sampler2D uSource;",
    "uniform vec2 uOutputSize;",
    "uniform vec2 uLogicalSize;",
    "uniform float uPhosphorTriads;",
    "uniform float uDamperWireStrength;",
    "uniform float uCurvature;",
    "uniform float uScanlineStrength;",
    "uniform float uPhosphorStrength;",
    "uniform float uPhosphorGap;",
    "uniform float uBrightness;",
    "uniform float uContrast;",
    "uniform float uSaturation;",
    "uniform float uVignetteStrength;",
    "varying vec2 vUv;",
    "vec3 srgbToLinear(vec3 value) {",
    "  vec3 low = value / 12.92;",
    "  vec3 high = pow((value + 0.055) / 1.055, vec3(2.4));",
    "  return mix(high, low, 1.0 - step(vec3(0.04045), value));",
    "}",
    "vec3 linearToSrgb(vec3 value) {",
    "  value = max(value, vec3(0.0));",
    "  vec3 low = value * 12.92;",
    "  vec3 high = 1.055 * pow(value, vec3(1.0 / 2.4)) - 0.055;",
    "  return clamp(mix(high, low, 1.0 - step(vec3(0.0031308), value)), 0.0, 1.0);",
    "}",
    "void main() {",
    "  vec2 centered = vUv * 2.0 - 1.0;",
    "  // Trinitron-style aperture-grille geometry: cylindrical, not spherical.",
    "  // The tube face curves horizontally but is flat vertically.",
    "  float curvedX = centered.x * (1.0 + uCurvature * centered.x * centered.x);",
    "  vec2 curvedPosition = vec2(curvedX, centered.y);",
    "  vec2 sourceUv = curvedPosition * 0.5 + 0.5;",
    "  vec2 safeSourceUv = clamp(sourceUv, 0.0, 1.0);",
    "  // Snap to the center of each logical pixel. The source backing canvas is 2×",
    "  // in each dimension, so this prevents its duplicate texels being treated",
    "  // as extra image detail or accidentally softening the original pixel art.",
    "  vec2 logicalPixelUv = (floor(safeSourceUv * uLogicalSize) + 0.5) / uLogicalSize;",
    "  vec2 spotOffset = vec2(0.45 / uLogicalSize.x, 0.0);",
    "  // Consumer CRT reference: about 0.45 mm beam diameter on a 0.8 mm stripe pitch.",
    "  vec3 color = srgbToLinear(texture2D(uSource, logicalPixelUv).rgb) * 0.72;",
    "  color += srgbToLinear(texture2D(uSource, clamp(logicalPixelUv + spotOffset, 0.0, 1.0)).rgb) * 0.14;",
    "  color += srgbToLinear(texture2D(uSource, clamp(logicalPixelUv - spotOffset, 0.0, 1.0)).rgb) * 0.14;",
    "",
    "  // The raster is scanned in horizontal lines across the physical screen.",
    "  // Its count follows the 480×360 logical image, not the 960×720 backing store.",
    "  float linePosition = fract(vUv.y * uLogicalSize.y);",
    "  float lineDistance = abs(linePosition - 0.5) * 2.0;",
    "  float beamProfile = exp(-lineDistance * lineDistance * 3.2);",
    "  float scanlineResolution = smoothstep(0.65, 1.15, uOutputSize.y / uLogicalSize.y);",
    "  float beamStrength = uScanlineStrength * scanlineResolution;",
    "  float beam = mix(1.0, 0.36 + 0.64 * beamProfile, beamStrength);",
    "  color *= beam;",
    "",
    "  // Apply tube drive and colour calibration before spatially separating phosphors.",
    "  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));",
    "  color = mix(vec3(luminance), color, uSaturation);",
    "  color = (color - vec3(0.18)) * uContrast + vec3(0.18);",
    "  color *= uBrightness;",
    "",
    "  // Larger aperture-grille tubes use two fine horizontal damper wires.",
    "  // Keep them very subtle: they are only noticeable on bright, uniform areas.",
    "  float damperDistance = min(abs(vUv.y - 1.0 / 3.0), abs(vUv.y - 2.0 / 3.0));",
    "  float damperWire = 1.0 - uDamperWireStrength * (1.0 - smoothstep(0.0005, 0.00125, damperDistance));",
    "  color *= damperWire;",
    "",
    "  // Vertical RGB phosphor stripes are fixed to the tube face, not the source pixels.",
    "  // Their pitch is independent of input resolution and is measured in output pixels.",
    "  float phosphorPosition = vUv.x * uPhosphorTriads * 3.0;",
    "  float phosphorIndex = floor(phosphorPosition);",
    "  float phosphorPhase = fract(phosphorPosition);",
    "  float channelIndex = mod(phosphorIndex, 3.0);",
    "  vec3 phosphorChannel = vec3(",
    "    1.0 - step(0.5, abs(channelIndex - 0.0)),",
    "    1.0 - step(0.5, abs(channelIndex - 1.0)),",
    "    1.0 - step(0.5, abs(channelIndex - 2.0))",
    "  );",
    "  float subpixelPitch = uOutputSize.x / (uPhosphorTriads * 3.0);",
    "  float maskResolution = smoothstep(0.55, 1.15, subpixelPitch);",
    "  float gapEdge = uPhosphorGap * 0.5;",
    "  float distanceToStripeEdge = min(phosphorPhase, 1.0 - phosphorPhase);",
    "  float stripeCoverage = smoothstep(gapEdge, gapEdge + 0.045, distanceToStripeEdge);",
    "  float maskStrength = uPhosphorStrength * maskResolution;",
    "  // Compensate some of the mask's spatial fill factor. Real phosphors",
    "  // emit much more intensely than the gaps; SDR output cannot fully reproduce",
    "  // CRT peak luminance, so this is a restrained approximation.",
    "  color *= mix(vec3(1.0), phosphorChannel * 2.2, maskStrength);",
    "  color *= mix(1.0, stripeCoverage, maskStrength);",
    "",
    "  float edgeDistance = 1.0 - max(abs(curvedPosition.x), abs(curvedPosition.y));",
    "  float edgeWidth = 2.0 / max(1.0, min(uOutputSize.x, uOutputSize.y));",
    "  float screenEdge = smoothstep(0.0, edgeWidth, edgeDistance);",
    "  float vignette = 1.0 - uVignetteStrength * smoothstep(0.35, 1.25, length(centered));",
    "  color *= screenEdge * vignette;",
    "",
    "  gl_FragColor = vec4(linearToSrgb(color), 1.0);",
    "}"
  ].join("\n");

  const brightPassShaderSource = [
    "precision " + precision + " float;",
    "uniform sampler2D uScene;",
    "uniform vec2 uSceneTexel;",
    "uniform float uThreshold;",
    "uniform float uKnee;",
    "varying vec2 vUv;",
    "vec3 srgbToLinear(vec3 value) {",
    "  vec3 low = value / 12.92;",
    "  vec3 high = pow((value + 0.055) / 1.055, vec3(2.4));",
    "  return mix(high, low, 1.0 - step(vec3(0.04045), value));",
    "}",
    "vec3 linearToSrgb(vec3 value) {",
    "  value = max(value, vec3(0.0));",
    "  vec3 low = value * 12.92;",
    "  vec3 high = 1.055 * pow(value, vec3(1.0 / 2.4)) - 0.055;",
    "  return clamp(mix(high, low, 1.0 - step(vec3(0.0031308), value)), 0.0, 1.0);",
    "}",
    "vec3 brightSample(vec2 uv) {",
    "  vec3 color = srgbToLinear(texture2D(uScene, clamp(uv, 0.0, 1.0)).rgb);",
    "  float brightness = max(color.r, max(color.g, color.b));",
    "  float contribution = smoothstep(uThreshold - uKnee, uThreshold + uKnee, brightness);",
    "  return color * contribution;",
    "}",
    "void main() {",
    "  vec2 texel = uSceneTexel;",
    "  vec3 color = vec3(0.0);",
    "  color += brightSample(vUv + texel * vec2(-1.5, -1.5));",
    "  color += brightSample(vUv + texel * vec2(-0.5, -1.5));",
    "  color += brightSample(vUv + texel * vec2( 0.5, -1.5));",
    "  color += brightSample(vUv + texel * vec2( 1.5, -1.5));",
    "  color += brightSample(vUv + texel * vec2(-1.5, -0.5));",
    "  color += brightSample(vUv + texel * vec2(-0.5, -0.5));",
    "  color += brightSample(vUv + texel * vec2( 0.5, -0.5));",
    "  color += brightSample(vUv + texel * vec2( 1.5, -0.5));",
    "  color += brightSample(vUv + texel * vec2(-1.5,  0.5));",
    "  color += brightSample(vUv + texel * vec2(-0.5,  0.5));",
    "  color += brightSample(vUv + texel * vec2( 0.5,  0.5));",
    "  color += brightSample(vUv + texel * vec2( 1.5,  0.5));",
    "  color += brightSample(vUv + texel * vec2(-1.5,  1.5));",
    "  color += brightSample(vUv + texel * vec2(-0.5,  1.5));",
    "  color += brightSample(vUv + texel * vec2( 0.5,  1.5));",
    "  color += brightSample(vUv + texel * vec2( 1.5,  1.5));",
    "  gl_FragColor = vec4(linearToSrgb(color / 16.0), 1.0);",
    "}"
  ].join("\n");

  const blurShaderSource = [
    "precision " + precision + " float;",
    "uniform sampler2D uImage;",
    "uniform vec2 uTexel;",
    "uniform vec2 uDirection;",
    "uniform float uRadius;",
    "varying vec2 vUv;",
    "vec3 srgbToLinear(vec3 value) {",
    "  vec3 low = value / 12.92;",
    "  vec3 high = pow((value + 0.055) / 1.055, vec3(2.4));",
    "  return mix(high, low, 1.0 - step(vec3(0.04045), value));",
    "}",
    "vec3 linearToSrgb(vec3 value) {",
    "  value = max(value, vec3(0.0));",
    "  vec3 low = value * 12.92;",
    "  vec3 high = 1.055 * pow(value, vec3(1.0 / 2.4)) - 0.055;",
    "  return clamp(mix(high, low, 1.0 - step(vec3(0.0031308), value)), 0.0, 1.0);",
    "}",
    "void main() {",
    "  vec2 stepUv = uTexel * uDirection * uRadius;",
    "  vec3 color = srgbToLinear(texture2D(uImage, vUv).rgb) * 0.40;",
    "  color += srgbToLinear(texture2D(uImage, vUv + stepUv).rgb) * 0.24;",
    "  color += srgbToLinear(texture2D(uImage, vUv - stepUv).rgb) * 0.24;",
    "  color += srgbToLinear(texture2D(uImage, vUv + stepUv * 2.0).rgb) * 0.06;",
    "  color += srgbToLinear(texture2D(uImage, vUv - stepUv * 2.0).rgb) * 0.06;",
    "  gl_FragColor = vec4(linearToSrgb(color), 1.0);",
    "}"
  ].join("\n");

  const compositeShaderSource = [
    "precision " + precision + " float;",
    "uniform sampler2D uScene;",
    "uniform sampler2D uBloom;",
    "uniform float uBloomIntensity;",
    "varying vec2 vUv;",
    "vec3 srgbToLinear(vec3 value) {",
    "  vec3 low = value / 12.92;",
    "  vec3 high = pow((value + 0.055) / 1.055, vec3(2.4));",
    "  return mix(high, low, 1.0 - step(vec3(0.04045), value));",
    "}",
    "vec3 linearToSrgb(vec3 value) {",
    "  value = max(value, vec3(0.0));",
    "  vec3 low = value * 12.92;",
    "  vec3 high = 1.055 * pow(value, vec3(1.0 / 2.4)) - 0.055;",
    "  return clamp(mix(high, low, 1.0 - step(vec3(0.0031308), value)), 0.0, 1.0);",
    "}",
    "void main() {",
    "  vec3 base = srgbToLinear(texture2D(uScene, vUv).rgb);",
    "  vec3 bloom = srgbToLinear(texture2D(uBloom, vUv).rgb);",
    "  vec3 color = base + bloom * uBloomIntensity;",
    "  gl_FragColor = vec4(linearToSrgb(color), 1.0);",
    "}"
  ].join("\n");

  let sceneTarget = null;
  let brightTarget = null;
  let blurTarget = null;
  let outputWidth = 0;
  let outputHeight = 0;
  let sourceWidth = 0;
  let sourceHeight = 0;
  let hasSourceFrame = false;
  let pipelineEnabled = false;
  let scheduledFrame = 0;
  let resizeTimer = 0;
  let resizeObserver = null;

  const sourceTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  function createShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader) || "Unknown shader compilation error.";
      gl.deleteShader(shader);
      throw new Error("CRT shader compilation failed: " + error);
    }

    return shader;
  }

  function createProgram(fragmentSource, uniformNames) {
    const vertexShader = createShader(gl.VERTEX_SHADER, vertexShaderSource);
    const fragmentShader = createShader(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program) || "Unknown shader linking error.";
      gl.deleteProgram(program);
      throw new Error("CRT shader program linking failed: " + error);
    }

    const uniforms = {};
    for (const name of uniformNames) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }

    return {
      handle: program,
      positionLocation: gl.getAttribLocation(program, "aPosition"),
      uniforms
    };
  }

  function createRenderTarget(width, height) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      throw new Error("CRT render target is incomplete (status " + status + ").");
    }

    return { texture, framebuffer, width, height };
  }

  function destroyRenderTarget(target) {
    if (!target) return;
    gl.deleteFramebuffer(target.framebuffer);
    gl.deleteTexture(target.texture);
  }

  function bindProgram(program) {
    gl.useProgram(program.handle);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(program.positionLocation);
    gl.vertexAttribPointer(program.positionLocation, 2, gl.FLOAT, false, 0, 0);
  }

  function bindTexture(program, uniformName, texture, unit) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.uniforms[uniformName], unit);
  }

  function drawPass(target, program, width, height) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
    gl.viewport(0, 0, width, height);
    bindProgram(program);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  let sceneProgram;
  let brightPassProgram;
  let blurProgram;
  let compositeProgram;

  try {
    sceneProgram = createProgram(sceneShaderSource, [
      "uSource", "uOutputSize", "uLogicalSize", "uPhosphorTriads", "uDamperWireStrength", "uCurvature",
      "uScanlineStrength", "uPhosphorStrength", "uPhosphorGap",
      "uBrightness", "uContrast", "uSaturation", "uVignetteStrength"
    ]);

    brightPassProgram = createProgram(brightPassShaderSource, [
      "uScene", "uSceneTexel", "uThreshold", "uKnee"
    ]);

    blurProgram = createProgram(blurShaderSource, [
      "uImage", "uTexel", "uDirection", "uRadius"
    ]);

    compositeProgram = createProgram(compositeShaderSource, [
      "uScene", "uBloom", "uBloomIntensity"
    ]);
  } catch (error) {
    console.error("CRT shader initialization failed; the original editor canvas will remain visible.", error);
    return;
  }

  const quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1,
     1, -1,
    -1,  1,
     1,  1
  ]), gl.STATIC_DRAW);

  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.STENCIL_TEST);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  function resizeOutput() {
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const requestedPixelRatio = window.devicePixelRatio || 1;
    const maximumTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const pixelBudgetScale = Math.sqrt(MAX_OUTPUT_PIXELS / (rect.width * rect.height));
    const scale = Math.min(
      requestedPixelRatio,
      maximumTextureSize / rect.width,
      maximumTextureSize / rect.height,
      pixelBudgetScale
    );
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scale));

    if (width === outputWidth && height === outputHeight) return;

    outputWidth = width;
    outputHeight = height;
    outputCanvas.width = width;
    outputCanvas.height = height;
    displayCanvas.width = width;
    displayCanvas.height = height;

    destroyRenderTarget(sceneTarget);
    destroyRenderTarget(brightTarget);
    destroyRenderTarget(blurTarget);

    sceneTarget = createRenderTarget(width, height);
    const bloomWidth = Math.max(1, Math.ceil(width / BLOOM_SCALE));
    const bloomHeight = Math.max(1, Math.ceil(height / BLOOM_SCALE));
    brightTarget = createRenderTarget(bloomWidth, bloomHeight);
    blurTarget = createRenderTarget(bloomWidth, bloomHeight);

    if (hasSourceFrame) scheduleRender();
  }

  function uploadSourceFrame() {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    if (sourceCanvas.width !== sourceWidth || sourceCanvas.height !== sourceHeight) {
      sourceWidth = sourceCanvas.width;
      sourceHeight = sourceCanvas.height;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    }

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    hasSourceFrame = true;
  }

  function renderScenePass() {
    bindTexture(sceneProgram, "uSource", sourceTexture, 0);
    gl.uniform2f(sceneProgram.uniforms.uOutputSize, outputWidth, outputHeight);
    gl.uniform2f(sceneProgram.uniforms.uLogicalSize, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    gl.uniform1f(sceneProgram.uniforms.uPhosphorTriads, PHOSPHOR_TRIADS);
    gl.uniform1f(sceneProgram.uniforms.uDamperWireStrength, DAMPER_WIRE_STRENGTH);
    gl.uniform1f(sceneProgram.uniforms.uCurvature, CURVATURE);
    gl.uniform1f(sceneProgram.uniforms.uScanlineStrength, SCANLINE_STRENGTH);
    gl.uniform1f(sceneProgram.uniforms.uPhosphorStrength, PHOSPHOR_STRENGTH);
    gl.uniform1f(sceneProgram.uniforms.uPhosphorGap, PHOSPHOR_GAP);
    gl.uniform1f(sceneProgram.uniforms.uBrightness, SCREEN_BRIGHTNESS);
    gl.uniform1f(sceneProgram.uniforms.uContrast, SCREEN_CONTRAST);
    gl.uniform1f(sceneProgram.uniforms.uSaturation, SCREEN_SATURATION);
    gl.uniform1f(sceneProgram.uniforms.uVignetteStrength, VIGNETTE_STRENGTH);
    drawPass(sceneTarget, sceneProgram, outputWidth, outputHeight);
  }

  function renderBrightPass() {
    bindTexture(brightPassProgram, "uScene", sceneTarget.texture, 0);
    gl.uniform2f(brightPassProgram.uniforms.uSceneTexel, 1 / outputWidth, 1 / outputHeight);
    gl.uniform1f(brightPassProgram.uniforms.uThreshold, BLOOM_THRESHOLD);
    gl.uniform1f(brightPassProgram.uniforms.uKnee, BLOOM_KNEE);
    drawPass(brightTarget, brightPassProgram, brightTarget.width, brightTarget.height);
  }

  function renderBlurPasses() {
    bindTexture(blurProgram, "uImage", brightTarget.texture, 0);
    gl.uniform2f(blurProgram.uniforms.uTexel, 1 / brightTarget.width, 1 / brightTarget.height);
    gl.uniform2f(blurProgram.uniforms.uDirection, 1, 0);
    gl.uniform1f(blurProgram.uniforms.uRadius, 1.6);
    drawPass(blurTarget, blurProgram, blurTarget.width, blurTarget.height);

    bindTexture(blurProgram, "uImage", blurTarget.texture, 0);
    gl.uniform2f(blurProgram.uniforms.uTexel, 1 / blurTarget.width, 1 / blurTarget.height);
    gl.uniform2f(blurProgram.uniforms.uDirection, 0, 1);
    gl.uniform1f(blurProgram.uniforms.uRadius, 1.6);
    drawPass(brightTarget, blurProgram, brightTarget.width, brightTarget.height);
  }

  function compositePass() {
    bindTexture(compositeProgram, "uScene", sceneTarget.texture, 0);
    bindTexture(compositeProgram, "uBloom", brightTarget.texture, 1);
    gl.uniform1f(compositeProgram.uniforms.uBloomIntensity, BLOOM_INTENSITY);
    drawPass(null, compositeProgram, outputWidth, outputHeight);
  }

  function renderPipeline() {
    scheduledFrame = 0;
    if (!sceneTarget || !brightTarget || !blurTarget) return;

    uploadSourceFrame();
    renderScenePass();
    renderBrightPass();
    renderBlurPasses();
    compositePass();

    // Copy while the WebGL drawing buffer is still valid. The 2D canvas retains
    // these pixels between editor events without requiring a permanent render loop.
    displayContext.drawImage(outputCanvas, 0, 0, outputWidth, outputHeight);

    if (!pipelineEnabled) {
      if (getComputedStyle(stage).position === "static") {
        stage.style.position = "relative";
      }
      stage.classList.add("crt-enabled");
      sourceCanvas.style.opacity = "0";
      displayCanvas.style.opacity = "1";
      pipelineEnabled = true;
    }
  }

  function scheduleRender() {
    if (scheduledFrame) return;
    scheduledFrame = requestAnimationFrame(() => {
      try {
        renderPipeline();
      } catch (error) {
        disablePipeline(error);
      }
    });
  }

  function handleContextLost(event) {
    event.preventDefault();
    disablePipeline(new Error("WebGL context was lost; CRT effects have been disabled."));
  }

  function disablePipeline(error) {
    console.error("CRT pipeline failed; restoring the original editor canvas.", error);
    if (scheduledFrame) cancelAnimationFrame(scheduledFrame);
    scheduledFrame = 0;
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = 0;
    if (resizeObserver) resizeObserver.disconnect();
    window.removeEventListener("resize", handleResize);
    window.visualViewport?.removeEventListener("resize", handleResize);
    outputCanvas.removeEventListener("webglcontextlost", handleContextLost);
    sourceCanvas.removeEventListener("musicmaker:frame", scheduleRender);
    displayCanvas.remove();
    destroyRenderTarget(sceneTarget);
    destroyRenderTarget(brightTarget);
    destroyRenderTarget(blurTarget);
    gl.deleteTexture(sourceTexture);
    sourceCanvas.style.opacity = originalSourceOpacity;
    stage.style.position = originalStagePosition;
    stage.classList.remove("crt-enabled");
    pipelineEnabled = false;
  }

  function handleResize() {
    // Avoid reallocating full-resolution GPU buffers during continuous pinch zoom.
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      resizeTimer = 0;
      try {
        resizeOutput();
      } catch (error) {
        disablePipeline(error);
      }
    }, 120);
  }

  // Attach the retained presentation surface before the first completed frame.
  stage.appendChild(displayCanvas);

  sourceCanvas.addEventListener("musicmaker:frame", scheduleRender);
  outputCanvas.addEventListener("webglcontextlost", handleContextLost, false);

  resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(stage);
  window.addEventListener("resize", handleResize, { passive: true });
  window.visualViewport?.addEventListener("resize", handleResize, { passive: true });

  try {
    resizeOutput();
  } catch (error) {
    disablePipeline(error);
  }
})();