(() => {
  const sourceCanvas = document.getElementById("main-canvas");
  const stage = sourceCanvas?.parentElement;

  if (!sourceCanvas || !stage) {
    console.warn("CRT phosphor layer: #main-canvas or its stage is missing.");
    return;
  }

  const style = getComputedStyle(document.documentElement);
  const LOGICAL_WIDTH = Number.parseFloat(style.getPropertyValue("--crt-logical-width")) || sourceCanvas.width / 2;
  const LOGICAL_HEIGHT = Number.parseFloat(style.getPropertyValue("--crt-logical-height")) || sourceCanvas.height / 2;
  const PHOSPHOR_TRIADS = Number.parseFloat(style.getPropertyValue("--crt-phosphor-triads")) || LOGICAL_WIDTH;
  const OUTPUT_SCALE = 3;
  const MAX_OUTPUT_PIXELS = 12_000_000;
  const originalSourceOpacity = sourceCanvas.style.opacity;
  const originalStagePosition = stage.style.position;

  const outputCanvas = document.createElement("canvas");
  outputCanvas.id = "crt-display";
  outputCanvas.setAttribute("aria-hidden", "true");
  Object.assign(outputCanvas.style, {
    position: "absolute", inset: "0", display: "block",
    width: "100%", height: "100%", pointerEvents: "none",
    zIndex: "2", opacity: "0"
  });

  const glowCanvas = document.createElement("canvas");
  glowCanvas.id = "crt-glow";
  glowCanvas.setAttribute("aria-hidden", "true");
  Object.assign(glowCanvas.style, {
    position: "absolute", inset: "0", display: "block",
    width: "100%", height: "100%", pointerEvents: "none",
    zIndex: "1", opacity: "0"
  });

  const gl = outputCanvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance"
  });

  if (!gl) {
    console.warn("CRT phosphor layer: WebGL is unavailable; the original editor canvas will remain visible.");
    return;
  }

  const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision
    ? "highp"
    : "mediump";

  const vertexShaderSource = `
    attribute vec2 aPosition;
    varying vec2 vUv;

    void main() {
      vUv = aPosition * 0.5 + 0.5;
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `;

  const sceneShaderSource = `
    precision ${precision} float;

    uniform sampler2D uSource;
    uniform vec2 uLogicalSize;
    uniform vec2 uOutputSize;
    uniform float uPhosphorTriads;
    uniform float uCurvature;
    uniform float uPhosphorGap;
    uniform float uBrightness;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uPosterizeLevels;
    uniform float uDamperWireStrength;
    uniform float uEmissionGain;

    varying vec2 vUv;

    vec3 posterize(vec3 color, float levels) {
      return floor(clamp(color, 0.0, 1.0) * (levels - 1.0) + 0.5) / (levels - 1.0);
    }

    void main() {
      vec2 centered = vUv * 2.0 - 1.0;
      float curvedX = centered.x * (1.0 + uCurvature * centered.x * centered.x);
      vec2 sourceUv = vec2(curvedX, centered.y) * 0.5 + 0.5;

      if (sourceUv.x < 0.0 || sourceUv.x > 1.0 || sourceUv.y < 0.0 || sourceUv.y > 1.0) {
        gl_FragColor = vec4(0.0);
        return;
      }

      vec2 logicalPixel = floor(sourceUv * uLogicalSize);
      logicalPixel = min(logicalPixel, uLogicalSize - 1.0);
      vec2 sampleUv = (logicalPixel + 0.5) / uLogicalSize;
      vec3 color = texture2D(uSource, sampleUv).rgb;

      float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luminance), color, uSaturation);
      color = (color - vec3(0.18)) * uContrast + vec3(0.18);
      color = posterize(clamp(color * uBrightness, 0.0, 1.0), uPosterizeLevels);

      float stripePosition = vUv.x * uPhosphorTriads * 3.0;
      float stripeIndex = floor(stripePosition);
      float stripePhase = fract(stripePosition);
      float channelIndex = mod(stripeIndex, 3.0);
      vec3 phosphorColor = vec3(
        1.0 - step(0.5, abs(channelIndex - 0.0)),
        1.0 - step(0.5, abs(channelIndex - 1.0)),
        1.0 - step(0.5, abs(channelIndex - 2.0))
      );

      float edgeDistance = min(stripePhase, 1.0 - stripePhase);
      float stripeCoverage = smoothstep(uPhosphorGap * 0.5, uPhosphorGap * 0.5 + 0.08, edgeDistance);

      float linePhase = fract(vUv.y * uLogicalSize.y);
      float outputRowsPerLogicalLine = uOutputSize.y / uLogicalSize.y;
      float outputRowInLogicalLine = floor(linePhase * outputRowsPerLogicalLine);
      float activeRowsPerLogicalLine = max(1.0, floor(outputRowsPerLogicalLine) - 1.0);
      // The final output row of each logical line is a fully transparent scanline gap.
      float scanlineCoverage = 1.0 - step(activeRowsPerLogicalLine - 0.5, outputRowInLogicalLine);

      float damperDistance = min(abs(vUv.y - 1.0 / 3.0), abs(vUv.y - 2.0 / 3.0));
      float damperWire = 1.0 - uDamperWireStrength *
        (1.0 - smoothstep(0.0005, 0.00125, damperDistance));

      float vignette = 1.0 - 0.2 * smoothstep(0.35, 1.25, length(centered));
      // Feather the phosphor image into transparency over a visible edge band.
      // A one- or two-pixel fade still reads as a hard rectangular frame at this scale.
      float frameEdgeDistance = 1.0 - max(abs(centered.x), abs(centered.y));
      float edgeFade = smoothstep(0.0, 0.035, frameEdgeDistance);

      float channelIntensity = dot(color, phosphorColor);
      // A gentle emission curve restores midtone brightness while retaining dark detail.
      float emittedIntensity = pow(max(channelIntensity, 0.0), 0.62) * uEmissionGain;
      float alpha = emittedIntensity * stripeCoverage * scanlineCoverage *
        damperWire * vignette * edgeFade;

      // Premultiplied phosphor emission prevents transparent RGB stripes from
      // bleeding their colors into neighboring active stripes during CSS downsampling.
      float emissionAlpha = clamp(alpha, 0.0, 1.0);
      gl_FragColor = vec4(phosphorColor * emissionAlpha, emissionAlpha);
    }
  `;

  let sceneProgram = null;
  let quadBuffer = null;
  let sourceTexture = null;
  let outputWidth = 0;
  let outputHeight = 0;
  let sourceWidth = 0;
  let sourceHeight = 0;
  let pipelineEnabled = false;
  let scheduledFrame = 0;
  let glowContext = null;

  function createShader(type, shaderSource) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, shaderSource);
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
    for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(program, name);

    return {
      handle: program,
      positionLocation: gl.getAttribLocation(program, "aPosition"),
      uniforms
    };
  }

  function bindProgram() {
    gl.useProgram(sceneProgram.handle);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(sceneProgram.positionLocation);
    gl.vertexAttribPointer(sceneProgram.positionLocation, 2, gl.FLOAT, false, 0, 0);
  }

  function resizeOutput() {
    const maximumTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const pixelBudgetScale = Math.sqrt(MAX_OUTPUT_PIXELS / (LOGICAL_WIDTH * LOGICAL_HEIGHT));
    const scale = Math.min(
      OUTPUT_SCALE,
      maximumTextureSize / (LOGICAL_WIDTH * 3),
      maximumTextureSize / LOGICAL_HEIGHT,
      pixelBudgetScale
    );

    outputWidth = Math.max(1, Math.round(LOGICAL_WIDTH * 3 * Math.min(1, scale)));
    outputHeight = Math.max(1, Math.round(LOGICAL_HEIGHT * Math.min(OUTPUT_SCALE, scale)));
    outputCanvas.width = outputWidth;
    outputCanvas.height = outputHeight;
    glowCanvas.width = outputWidth;
    glowCanvas.height = outputHeight;
    glowContext = glowCanvas.getContext("2d");
    if (glowContext) glowContext.imageSmoothingEnabled = false;

    gl.viewport(0, 0, outputWidth, outputHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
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
  }

  function renderFrame() {
    scheduledFrame = 0;
    uploadSourceFrame();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, outputWidth, outputHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);
    bindProgram();

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
    gl.uniform1i(sceneProgram.uniforms.uSource, 0);
    gl.uniform2f(sceneProgram.uniforms.uLogicalSize, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    gl.uniform2f(sceneProgram.uniforms.uOutputSize, outputWidth, outputHeight);
    gl.uniform1f(sceneProgram.uniforms.uPhosphorTriads, PHOSPHOR_TRIADS);
    gl.uniform1f(sceneProgram.uniforms.uCurvature, 0.008);
    gl.uniform1f(sceneProgram.uniforms.uPhosphorGap, 0.06);
    gl.uniform1f(sceneProgram.uniforms.uBrightness, 1.12);
    gl.uniform1f(sceneProgram.uniforms.uContrast, 1.12);
    gl.uniform1f(sceneProgram.uniforms.uSaturation, 1.22);
    gl.uniform1f(sceneProgram.uniforms.uPosterizeLevels, 16.0);
    gl.uniform1f(sceneProgram.uniforms.uDamperWireStrength, 0.025);
    gl.uniform1f(sceneProgram.uniforms.uEmissionGain, 1.38);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.flush();

    if (glowContext) {
      // Copy the actual RGB phosphor emissions, not a luminance/white mask.
      // The 2D canvas premultiplies the transparent source correctly before CSS blur.
      glowContext.clearRect(0, 0, outputWidth, outputHeight);
      glowContext.globalCompositeOperation = "copy";
      glowContext.drawImage(outputCanvas, 0, 0);
      glowContext.globalCompositeOperation = "source-over";
    }

    if (!pipelineEnabled) {
      if (getComputedStyle(stage).position === "static") stage.style.position = "relative";
      stage.classList.add("crt-enabled");
      sourceCanvas.style.opacity = "0";
      glowCanvas.style.opacity = "";
      outputCanvas.style.opacity = "1";
      pipelineEnabled = true;
    }
  }

  function scheduleRender() {
    if (scheduledFrame) return;
    scheduledFrame = requestAnimationFrame(() => {
      try {
        renderFrame();
      } catch (error) {
        disablePipeline(error);
      }
    });
  }

  function handleContextLost(event) {
    event.preventDefault();
    disablePipeline(new Error("WebGL context was lost; the original editor canvas has been restored."));
  }

  function disablePipeline(error) {
    console.error("CRT phosphor layer failed; restoring the original editor canvas.", error);
    if (scheduledFrame) cancelAnimationFrame(scheduledFrame);
    scheduledFrame = 0;
    outputCanvas.removeEventListener("webglcontextlost", handleContextLost);
    sourceCanvas.removeEventListener("musicmaker:frame", scheduleRender);
    outputCanvas.remove();
    glowCanvas.remove();
    if (sceneProgram) gl.deleteProgram(sceneProgram.handle);
    if (quadBuffer) gl.deleteBuffer(quadBuffer);
    if (sourceTexture) gl.deleteTexture(sourceTexture);
    sourceCanvas.style.opacity = originalSourceOpacity;
    stage.style.position = originalStagePosition;
    stage.classList.remove("crt-enabled");
    pipelineEnabled = false;
  }

  try {
    sceneProgram = createProgram(sceneShaderSource, [
      "uSource", "uLogicalSize", "uOutputSize", "uPhosphorTriads",
      "uCurvature", "uPhosphorGap", "uBrightness",
      "uContrast", "uSaturation", "uPosterizeLevels", "uDamperWireStrength",
      "uEmissionGain"
    ]);

    quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 1, -1, -1, 1, 1, 1
    ]), gl.STATIC_DRAW);

    sourceTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    resizeOutput();
    stage.appendChild(glowCanvas);
    stage.appendChild(outputCanvas);
    sourceCanvas.addEventListener("musicmaker:frame", scheduleRender);
    outputCanvas.addEventListener("webglcontextlost", handleContextLost, false);
    scheduleRender();
  } catch (error) {
    disablePipeline(error);
  }
})();
