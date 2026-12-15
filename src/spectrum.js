
function drawSpectrum(canvas) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const img = ctx.createImageData(width, height);
  const data = img.data;

  for (let y = 0; y < height; y++) {
    // Lightness: 1 (white) at top -> 0.5 (pure hue) at middle -> 0 (black) at bottom
    const l = 1 - y / (height - 1);
    const c = 1 - Math.abs(2 * l - 1); // Full saturation (s = 1)
    const m = l - c / 2;

    for (let x = 0; x < width; x++) {
      // Hue: 0 to 360 across width
      const h = (x / (width - 1)) * 360;
      const sector = h / 60;
      const xVal = c * (1 - Math.abs((sector % 2) - 1));

      let r = 0, g = 0, b = 0;
      if (sector < 1)      [r, g, b] = [c, xVal, 0];
      else if (sector < 2) [r, g, b] = [xVal, c, 0];
      else if (sector < 3) [r, g, b] = [0, c, xVal];
      else if (sector < 4) [r, g, b] = [0, xVal, c];
      else if (sector < 5) [r, g, b] = [xVal, 0, c];
      else                 [r, g, b] = [c, 0, xVal];

      const idx = (y * width + x) * 4;
      data[idx]     = (r + m) * 255;
      data[idx + 1] = (g + m) * 255;
      data[idx + 2] = (b + m) * 255;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

// Usage:
drawSpectrum(document.getElementById("main-canvas"));

