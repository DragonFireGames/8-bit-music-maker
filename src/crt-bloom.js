
(() => {
  const canvas = document.querySelector("#canvas");
  if (!canvas) throw new Error("CRT bloom: #canvas not found");

  const glowCanvas = document.createElement("canvas");
  const glowContext = glowCanvas.getContext("2d");
  const processCanvas = document.createElement("canvas");
  const processContext = processCanvas.getContext("2d", {
    willReadFrequently: true
  });

  const stage = canvas.parentElement;

  Object.assign(glowCanvas.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    zIndex: "2",
    mixBlendMode: "screen",
    opacity: "0.55",
    filter: "blur(4px)"
  });

  if (getComputedStyle(stage).position === "static") {
    stage.style.position = "relative";
  }

  stage.appendChild(glowCanvas);

  function renderBloom() {
    const width = canvas.width;
    const height = canvas.height;

    if (glowCanvas.width !== width || glowCanvas.height !== height) {
      glowCanvas.width = width;
      glowCanvas.height = height;
      processCanvas.width = width;
      processCanvas.height = height;
    }

    processContext.clearRect(0, 0, width, height);
    processContext.drawImage(canvas, 0, 0);

    const image = processContext.getImageData(0, 0, width, height);
    const pixels = image.data;

    const threshold = 170;

    for (let i = 0; i < pixels.length; i += 4) {
      const brightness = Math.max(
        pixels[i],
        pixels[i + 1],
        pixels[i + 2]
      );

      const glow = Math.max(0, (brightness - threshold) / (255 - threshold));

      pixels[i] *= glow;
      pixels[i + 1] *= glow;
      pixels[i + 2] *= glow;
      pixels[i + 3] *= glow;
    }

    processContext.putImageData(image, 0, 0);

    glowContext.clearRect(0, 0, width, height);
    glowContext.drawImage(processCanvas, 0, 0);

    requestAnimationFrame(renderBloom);
  }

  renderBloom();
})();
