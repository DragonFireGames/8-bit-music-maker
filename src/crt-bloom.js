
(() => {
  const canvas = document.querySelector("#main-canvas");
  if (!canvas) throw new Error("CRT bloom: #canvas not found");

  const stage = canvas.parentElement;
  const glowCanvas = document.createElement("canvas");

  Object.assign(glowCanvas.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    zIndex: "2",
    mixBlendMode: "screen",
    opacity: "0.55",
    filter: "blur(3px)"
  });

  if (getComputedStyle(stage).position === "static") {
    stage.style.position = "relative";
  }

  stage.appendChild(glowCanvas);

  const gl = glowCanvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false
  });

  if (!gl) throw new Error("CRT bloom: WebGL unavailable");

  const vertexShaderSource = `
    attribute vec2 aPosition;
    varying vec2 vUv;

    void main() {
      vUv = aPosition * 0.5 + 0.5;
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `;

  const fragmentShaderSource = `
    precision mediump float;

    uniform sampler2D uImage;
    uniform vec2 uTexel;
    uniform float uThreshold;
    uniform float uRadius;

    varying vec2 vUv;

    vec4 getBrightPixel(vec2 uv) {
      vec4 color = texture2D(uImage, uv);

      float brightness = max(
        color.r,
        max(color.g, color.b)
      );

      float intensity = smoothstep(
        uThreshold,
        1.0,
        brightness
      );

      return vec4(
        color.rgb * intensity,
        color.a * intensity
      );
    }

    void main() {
      vec2 stepSize = uTexel * uRadius;

      vec4 glow = vec4(0.0);

      glow += getBrightPixel(vUv + vec2(-1.0, -1.0) * stepSize) * 1.0;
      glow += getBrightPixel(vUv + vec2( 0.0, -1.0) * stepSize) * 2.0;
      glow += getBrightPixel(vUv + vec2( 1.0, -1.0) * stepSize) * 1.0;

      glow += getBrightPixel(vUv + vec2(-1.0,  0.0) * stepSize) * 2.0;
      glow += getBrightPixel(vUv) * 4.0;
      glow += getBrightPixel(vUv + vec2( 1.0,  0.0) * stepSize) * 2.0;

      glow += getBrightPixel(vUv + vec2(-1.0,  1.0) * stepSize) * 1.0;
      glow += getBrightPixel(vUv + vec2( 0.0,  1.0) * stepSize) * 2.0;
      glow += getBrightPixel(vUv + vec2( 1.0,  1.0) * stepSize) * 1.0;

      gl_FragColor = glow / 16.0;
    }
  `;

  function createShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error("CRT bloom shader compilation failed: " + error);
    }

    return shader;
  }

  const program = gl.createProgram();

  gl.attachShader(
    program,
    createShader(gl.VERTEX_SHADER, vertexShaderSource)
  );

  gl.attachShader(
    program,
    createShader(gl.FRAGMENT_SHADER, fragmentShaderSource)
  );

  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(
      "CRT bloom program linking failed: " +
      gl.getProgramInfoLog(program)
    );
  }

  gl.useProgram(program);

  const vertices = new Float32Array([
    -1, -1,
     1, -1,
    -1,  1,
     1,  1
  ]);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

  const positionLocation = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(positionLocation);
  gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  gl.uniform1i(gl.getUniformLocation(program, "uImage"), 0);
  gl.uniform1f(gl.getUniformLocation(program, "uThreshold"), 0.68);
  gl.uniform1f(gl.getUniformLocation(program, "uRadius"), 2.5);

  const texelLocation = gl.getUniformLocation(program, "uTexel");

  let previousWidth = 0;
  let previousHeight = 0;
  let lastFrame = 0;

  function renderBloom(timestamp) {
    requestAnimationFrame(renderBloom);

    if (timestamp - lastFrame < 1000 / 30) return;
    lastFrame = timestamp;

    const width = canvas.width;
    const height = canvas.height;

    if (!width || !height) return;

    if (width !== previousWidth || height !== previousHeight) {
      glowCanvas.width = width;
      glowCanvas.height = height;

      previousWidth = width;
      previousHeight = height;

      gl.viewport(0, 0, width, height);
      gl.uniform2f(texelLocation, 1 / width, 1 / height);

      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        canvas
      );
    } else {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        canvas
      );
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  requestAnimationFrame(renderBloom);
})();
