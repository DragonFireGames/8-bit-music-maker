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
  const CHANNELS = [
    { id: "crt-phosphor-red", index: 0 },
    { id: "crt-phosphor-green", index: 1 },
    { id: "crt-phosphor-blue", index: 2 }
  ];
  const originalSourceOpacity = sourceCanvas.style.opacity;
  const originalStagePosition = stage.style.position;
  const layers = [];
  let pipelineEnabled = false;
  let scheduledFrame = 0;
  let sourceWidth = 0;
  let sourceHeight = 0;

  const vertexShaderSource = `
    attribute vec2 aPosition;
    varying vec2 vUv;

    void main() {
      vUv = aPosition * 0.5 + 0.5;
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `;

  const fragmentShaderSource = `
    precision highp float;

    uniform sampler2D uSource;
    uniform vec2 uLogicalSize;
    uniform float uPhosphorTriads;
    uniform float uChannel;
    uniform float uCurvature;
    uniform float uScanlineStrength;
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

      vec2 logicalPixel = min(floor(sourceUv * uLogicalSize), uLogicalSize - 1.0);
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
      float selectedStripe = 1.0 - step(0.5, abs(channelIndex - uChannel));

      float edgeDistance = min(stripePhase, 1.0 - stripePhase);
      float stripeCoverage = smoothstep(uPhosphorGap * 0.5, uPhosphorGap * 0.5 + 0.08, edgeDistance);

      float linePhase = fract(vUv.y * uLogicalSize.y);
      float lineDistance = abs(linePhase - 0.5) * 2.0;
      float beamProfile = exp(-lineDistance * lineDistance * 8.0);
      float scanlineCoverage = mix(1.0, mix(0.76, 1.0, beamProfile), uScanlineStrength);

      float damperDistance = min(abs(vUv.y - 1.0 / 3.0), abs(vUv.y - 2.0 / 3.0));
      float damperWire = 1.0 - uDamperWireStrength *
        (1.0 - smoothstep(0.0005, 0.00125, damperDistance));

      float vignette = 1.0 - 0.2 * smoothstep(0.35, 1.25, length(centered));
      float frameEdgeDistance = 1.0 - max(abs(centered.x), abs(centered.y));
      float edgeFade = smoothstep(0.0, 0.035, frameEdgeDistance);

      float channelValue = uChannel < 0.5 ? color.r : (uChannel < 1.5 ? color.g : color.b);
      float emittedIntensity = pow(max(channelValue, 0.0), 0.62) * uEmissionGain;
      float phosphorCoverage = selectedStripe * stripeCoverage * scanlineCoverage *
        damperWire * vignette * edgeFade;
      float alpha = phosphorCoverage * step(0.0001, emittedIntensity);

      vec3 phosphorColor = uChannel < 0.5
        ? vec3(1.0, 0.0, 0.0)
        : (uChannel < 1.5 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0));

      // Keep intensity in RGB and coverage in alpha. The browser's opacity
      // filter compensates the one-third triad fill factor after rasterization.
      gl_FragColor = vec4(phosphorColor * emittedIntensity * phosphorCoverage, alpha);
    }
  `;

  function createShader(gl, type, shaderSource) {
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

  function createProgram(gl) {
    const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
    const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);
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

    const uniformNames = [
      "uSource", "uLogicalSize", "uPhosphorTriads", "uChannel", "uCurvature",
      "uScanlineStrength", "uPhosphorGap", "uBrightness", "uContrast",
      "uSaturation", "uPosterizeLevels", "uDamperWireStrength", "uEmissionGain"
    ];
    const uniforms = {};
    for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(program, name);

    return {
      handle: program,
      positionLocation: gl.getAttribLocation(program, "aPosition"),
      uniforms
    };
  }

  function createLayer(channel) {
    const canvas = document.createElement("canvas");
    canvas.id = channel.id;
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
      position: "absolute",
      inset: "0",
      display: "block",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: String(2 + channel.index),
      opacity: "0",
      mixBlendMode: "plus-lighter"
    });

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance"
    });

    if (!gl) throw new Error("WebGL is unavailable for the " + channel.id + " layer.");

    const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision
      ? "highp"
      : "mediump";
    const shader = precision === "highp" ? fragmentShaderSource : fragmentShaderSource.replace("precision highp float;", "precision mediump float;");
    const originalFragmentShaderSource = fragmentShaderSource;
    const fragment = createShader(gl, gl.FRAGMENT_SHADER, shader);
    const vertex = createShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
    const programHandle = gl.createProgram();
    gl.attachShader(programHandle, vertex);
    gl.attachShader(programHandle, fragment);
    gl.linkProgram(programHandle);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    if (!gl.getProgramParameter(programHandle, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(programHandle) || "Unknown shader linking error.";
      gl.deleteProgram(programHandle);
      throw new Error("CRT shader program linking failed: " + error);
    }

    const uniformNames = [
      "uSource", "uLogicalSize", "uPhosphorTriads", "uChannel", "uCurvature",
      "uScanlineStrength", "uPhosphorGap", "uBrightness", "uContrast",
      "uSaturation", "uPosterizeLevels", "uDamperWireStrength", "uEmissionGain"
    ];
    const uniforms = {};
    for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(programHandle, name);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);

    const maximumTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const pixelBudgetScale = Math.sqrt(MAX_OUTPUT_PIXELS / (LOGICAL_WIDTH * LOGICAL_HEIGHT * 9));
    const scale = Math.min(
      OUTPUT_SCALE,
      maximumTextureSize / (LOGICAL_WIDTH * 3),
      maximumTextureSize / LOGICAL_HEIGHT,
      pixelBudgetScale
    );
    const outputWidth = Math.max(1, Math.round(LOGICAL_WIDTH * 3 * Math.min(1, scale)));
    const outputHeight = Math.max(1, Math.round(LOGICAL_HEIGHT * Math.min(OUTPUT_SCALE, scale)));
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    gl.viewport(0, 0, outputWidth, outputHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const layer = {
      ...channel, canvas, gl, programHandle, uniforms, positionLocation: gl.getAttribLocation(programHandle, "aPosition"),
      buffer, texture, outputWidth, outputHeight, sourceWidth: 0, sourceHeight: 0
    };
    canvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      disablePipeline(new Error("WebGL context was lost in " + channel.id + "."));
    }, false);
    return layer;
  }

  function uploadSourceFrame(layer) {
    const { gl, texture } = layer;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    if (sourceCanvas.width !== layer.sourceWidth || sourceCanvas.height !== layer.sourceHeight) {
      layer.sourceWidth = sourceCanvas.width;
      layer.sourceHeight = sourceCanvas.height;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  function renderLayer(layer) {
    const { gl } = layer;
    uploadSourceFrame(layer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, layer.outputWidth, layer.outputHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(layer.programHandle);
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.buffer);
    gl.enableVertexAttribArray(layer.positionLocation);
    gl.vertexAttribPointer(layer.positionLocation, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);

    gl.uniform1i(layer.uniforms.uSource, 0);
    gl.uniform2f(layer.uniforms.uLogicalSize, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    gl.uniform1f(layer.uniforms.uPhosphorTriads, PHOSPHOR_TRIADS);
    gl.uniform1f(layer.uniforms.uChannel, layer.index);
    gl.uniform1f(layer.uniforms.uCurvature, 0.008);
    gl.uniform1f(layer.uniforms.uScanlineStrength, 1.0);
    gl.uniform1f(layer.uniforms.uPhosphorGap, 0.06);
    gl.uniform1f(layer.uniforms.uBrightness, 1.12);
    gl.uniform1f(layer.uniforms.uContrast, 1.12);
    gl.uniform1f(layer.uniforms.uSaturation, 1.22);
    gl.uniform1f(layer.uniforms.uPosterizeLevels, 16.0);
    gl.uniform1f(layer.uniforms.uDamperWireStrength, 0.025);
    gl.uniform1f(layer.uniforms.uEmissionGain, 1.38);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.flush();
  }

  function renderFrame() {
    scheduledFrame = 0;
    for (const layer of layers) renderLayer(layer);

    if (!pipelineEnabled) {
      if (getComputedStyle(stage).position === "static") stage.style.position = "relative";
      stage.classList.add("crt-enabled");
      sourceCanvas.style.opacity = "0";
      for (const layer of layers) layer.canvas.style.opacity = "1";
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

  function disablePipeline(error) {
    console.error("CRT phosphor layer failed; restoring the original editor canvas.", error);
    if (scheduledFrame) cancelAnimationFrame(scheduledFrame);
    scheduledFrame = 0;
    sourceCanvas.removeEventListener("musicmaker:frame", scheduleRender);
    for (const layer of layers) {
      layer.canvas.remove();
      if (!layer.gl.isContextLost()) {
        layer.gl.deleteProgram(layer.programHandle);
        layer.gl.deleteBuffer(layer.buffer);
        layer.gl.deleteTexture(layer.texture);
      }
    }
    sourceCanvas.style.opacity = originalSourceOpacity;
    stage.style.position = originalStagePosition;
    stage.classList.remove("crt-enabled");
    pipelineEnabled = false;
  }

  try {
    for (const channel of CHANNELS) {
      const layer = createLayer(channel);
      layers.push(layer);
      stage.appendChild(layer.canvas);
    }
    sourceCanvas.addEventListener("musicmaker:frame", scheduleRender);
    scheduleRender();
  } catch (error) {
    disablePipeline(error);
  }
})();