// ═══════════════════════════════════════════════
//   SKIN — sample face pixels, set as background
// ═══════════════════════════════════════════════

const video    = document.getElementById('video');
const sampler  = document.getElementById('sampler');
const fillEl   = document.getElementById('fill');
const hint     = document.getElementById('hint');
const hexEl    = document.getElementById('hex');
const landing  = document.getElementById('landing');
const enterBtn = document.getElementById('enterBtn');

const samplerCtx = sampler.getContext('2d', { willReadFrequently: true });

// FaceMesh landmark indices for skin regions (not eyes, mouth, nostrils)
// Forehead, cheeks, temples, chin — the clearest skin areas.
const SKIN_LANDMARKS = [
  10, 151, 9, 8,           // forehead / glabella
  234, 123, 147, 187, 205, // right cheek
  454, 352, 376, 411, 425, // left cheek
  50, 280,                 // upper cheek ridges
  213, 433,                // temple-side cheek
  172, 397,                // lower jawline cheek
  136, 365,                // mid-cheek lower
];

const SAMPLE_RADIUS = 5; // pixels around each landmark to average

// Exponential moving average for smoothing
let currentColor = { r: 216, g: 192, b: 168 };
let targetColor  = null;
const SMOOTH     = 0.06; // lower = slower, more stable
let hasStarted   = false;
const petalImages = [
  "images/petal1.png",
  "images/petal2.png",
  "images/petal3.png",
  "images/petal4.png",
  "images/petal5.png"
];

// ───────────────────────────────────────────────
//   SAMPLE PIXELS FROM VIDEO AT LANDMARK POSITIONS
// ───────────────────────────────────────────────
function sampleSkinColor(landmarks) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  // Resize sampler canvas if needed, draw current video frame
  if (sampler.width !== vw || sampler.height !== vh) {
    sampler.width  = vw;
    sampler.height = vh;
  }
  samplerCtx.drawImage(video, 0, 0, vw, vh);

  let rSum = 0, gSum = 0, bSum = 0, count = 0;

  for (const idx of SKIN_LANDMARKS) {
    const pt = landmarks[idx];
    if (!pt) continue;

    const px = Math.round(pt.x * vw);
    const py = Math.round(pt.y * vh);

    // Clip to frame
    const x0 = Math.max(0, px - SAMPLE_RADIUS);
    const y0 = Math.max(0, py - SAMPLE_RADIUS);
    const w  = Math.min(vw - x0, SAMPLE_RADIUS * 2);
    const h  = Math.min(vh - y0, SAMPLE_RADIUS * 2);
    if (w <= 0 || h <= 0) continue;

    try {
      const data = samplerCtx.getImageData(x0, y0, w, h).data;
      for (let i = 0; i < data.length; i += 4) {
        // Skip fully-transparent / pure-black pixels (rare but can happen)
        if (data[i + 3] < 10) continue;
        rSum += data[i];
        gSum += data[i + 1];
        bSum += data[i + 2];
        count++;
      }
    } catch (_) { /* out of bounds */ }
  }

  if (count === 0) return null;

  return {
    r: rSum / count,
    g: gSum / count,
    b: bSum / count,
  };
}

// ───────────────────────────────────────────────
//   SMOOTH UPDATE LOOP — exponential blend
// ───────────────────────────────────────────────
function toHex(n) {
  const v = Math.max(0, Math.min(255, Math.round(n)));
  return v.toString(16).padStart(2, '0');
}

function smoothLoop() {
  requestAnimationFrame(smoothLoop);
  if (!targetColor) return;

  currentColor.r += (targetColor.r - currentColor.r) * SMOOTH;
  currentColor.g += (targetColor.g - currentColor.g) * SMOOTH;
  currentColor.b += (targetColor.b - currentColor.b) * SMOOTH;

  const r = Math.round(currentColor.r);
  const g = Math.round(currentColor.g);
  const b = Math.round(currentColor.b);

  fillEl.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;
  hexEl.textContent = `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// ───────────────────────────────────────────────
//   FACEMESH RESULTS HANDLER
// ───────────────────────────────────────────────
function onResults(results) {
  if (!results.multiFaceLandmarks?.length) return;

  const sample = sampleSkinColor(results.multiFaceLandmarks[0]);
  if (!sample) return;

  targetColor = sample;
  hint.classList.add('hidden');
}

// ═══════════════════════════════════════════════
//   INIT
// ═══════════════════════════════════════════════
async function init() {
  smoothLoop();

  const faceMesh = new FaceMesh({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
  });

  faceMesh.setOptions({
    maxNumFaces:            1,
    refineLandmarks:        false,
    minDetectionConfidence: 0.6,
    minTrackingConfidence:  0.5,
  });

  faceMesh.onResults(onResults);

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: 640, height: 480 }
    });
    video.srcObject = stream;
    await video.play();

    hint.textContent = 'hold still · look at the lens';

    const camera = new Camera(video, {
      onFrame: async () => { await faceMesh.send({ image: video }); },
      width:  640,
      height: 480,
    });
    camera.start();

    setTimeout(() => hint.classList.add('hidden'), 5000);

  } catch (err) {
    hint.textContent = 'camera access required';
    console.warn('Camera unavailable:', err);
  }
}

async function startExperience() {
  if (hasStarted) return;
  hasStarted = true;

  landing.style.opacity = '0';
  landing.style.pointerEvents = 'none';

  await init();
}

enterBtn.addEventListener('click', startExperience);

document.addEventListener("pointerdown", (e) => {
  if (document.getElementById("landing")?.style.pointerEvents !== "none") return;
  spawnPetal(e.clientX, e.clientY);
});

function spawnPetal(x, y) {
  const petal = document.createElement("img");
  petal.className = "petal";

  const randomPetal = petalImages[Math.floor(Math.random() * petalImages.length)];
  petal.src = randomPetal;

  petal.style.left = `${x}px`;
  petal.style.top = `${y}px`;
  petal.style.transform = `
    translate(-50%, -50%)
    rotate(${Math.random() * 80 - 40}deg)
    scale(${0.45 + Math.random() * 0.35})
  `;

  document.body.appendChild(petal);

  setTimeout(() => {
    petal.remove();
  }, 10000);
}
