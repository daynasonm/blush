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
const screenshotBtn = document.getElementById("screenshotBtn");
const previewBtn = document.getElementById("previewBtn");
const polaroidPreview = document.getElementById("polaroidPreview");
const polaroidImage = document.getElementById("polaroidImage");
const downloadBtn = document.getElementById("downloadBtn");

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
let faceLandmarksForPetals = null;
const petalImages = [
  "images/petal1.png",
  "images/petal2.png",
  "images/petal3.png",
  "images/petal4.png",
  "images/petal5.png"
];
const fingerMotionState = new Map();
let screenshotData = null;

previewBtn.disabled = true;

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
  if (!results.multiFaceLandmarks?.length) {
    faceLandmarksForPetals = null;
    return;
  }

  faceLandmarksForPetals = results.multiFaceLandmarks[0];

  const sample = sampleSkinColor(faceLandmarksForPetals);
  if (!sample) return;

  targetColor = sample;
  hint.classList.add('hidden');
}

function isFingerNearCheek(tip) {
  if (!faceLandmarksForPetals || !tip) return false;

  const cheekPoints = [
    faceLandmarksForPetals[205],
    faceLandmarksForPetals[425],
  ].filter(Boolean);

  return cheekPoints.some((cheek) => {
    const dx = tip.x - cheek.x;
    const dy = tip.y - cheek.y;
    return Math.hypot(dx, dy) < 0.14;
  });
}

function onHandResults(results) {
  if (!hasStarted) return;
  if (!results.multiHandLandmarks?.length) {
    fingerMotionState.clear();
    return;
  }

  const activeFingerIds = new Set();

  results.multiHandLandmarks.forEach((handLandmarks, handIndex) => {
    const handLabel =
      results.multiHandedness?.[handIndex]?.[0]?.label ?? `hand-${handIndex}`;

    for (const fingerTipIndex of [8, 12]) {
      const tip = handLandmarks[fingerTipIndex];
      if (!tip) continue;

      const fingerId = `${handLabel}-${fingerTipIndex}`;
      activeFingerIds.add(fingerId);

      const previous = fingerMotionState.get(fingerId);
      const now = performance.now();

      if (!previous) {
        fingerMotionState.set(fingerId, { x: tip.x, y: tip.y, lastSpawnAt: 0 });
        continue;
      }

      const movement = Math.hypot(tip.x - previous.x, tip.y - previous.y);
      const movedEnough = movement > 0.012;
      const spawnCooldownPassed = now - previous.lastSpawnAt > 110;

      if (movedEnough && spawnCooldownPassed && isFingerNearCheek(tip)) {
        spawnPetal((1 - tip.x) * window.innerWidth, tip.y * window.innerHeight);
        previous.lastSpawnAt = now;
      }

      previous.x = tip.x;
      previous.y = tip.y;
    }
  });

  for (const fingerId of fingerMotionState.keys()) {
    if (!activeFingerIds.has(fingerId)) {
      fingerMotionState.delete(fingerId);
    }
  }
}

// ═══════════════════════════════════════════════
//   INIT
// ═══════════════════════════════════════════════
async function init() {
  smoothLoop();

  const faceMesh = new FaceMesh({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
  });
  const hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
  });

  faceMesh.setOptions({
    maxNumFaces:            1,
    refineLandmarks:        false,
    minDetectionConfidence: 0.6,
    minTrackingConfidence:  0.5,
  });
  hands.setOptions({
    maxNumHands:            2,
    modelComplexity:        1,
    minDetectionConfidence: 0.6,
    minTrackingConfidence:  0.5,
  });

  faceMesh.onResults(onResults);
  hands.onResults(onHandResults);

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: 640, height: 480 }
    });
    video.srcObject = stream;
    await video.play();

    hint.textContent = 'look at the lens · move fingers on cheeks';

    const camera = new Camera(video, {
      onFrame: async () => {
        await faceMesh.send({ image: video });
        await hands.send({ image: video });
      },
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

screenshotBtn.addEventListener("click", async () => {
  if (!hasStarted || typeof html2canvas !== "function") return;

  screenshotBtn.style.visibility = "hidden";
  previewBtn.style.visibility = "hidden";
  polaroidPreview.classList.add("hidden");

  try {
    const canvas = await html2canvas(document.body, {
      backgroundColor: null,
      useCORS: true
    });

    screenshotData = canvas.toDataURL("image/png");
    polaroidImage.src = screenshotData;
    polaroidPreview.classList.remove("hidden");
    previewBtn.disabled = false;
  } finally {
    screenshotBtn.style.visibility = "visible";
    previewBtn.style.visibility = "visible";
  }
});

previewBtn.addEventListener("click", () => {
  if (!screenshotData) return;
  polaroidPreview.classList.remove("hidden");
});

polaroidPreview.addEventListener("click", (event) => {
  if (event.target === polaroidPreview) {
    polaroidPreview.classList.add("hidden");
  }
});

downloadBtn.addEventListener("click", () => {
  if (!screenshotData) return;

  const link = document.createElement("a");
  link.href = screenshotData;
  link.download = "blush-in-bloom.png";
  link.click();
});

function spawnPetal(x, y) {
  const petal = document.createElement("img");
  petal.className = "petal";

  petal.style.left = `${x}px`;
  petal.style.top = `${y}px`;
  petal.style.width = `${110 + Math.random() * 45}px`;
  petal.style.transform = `
    translate(-50%, -50%)
    rotate(${Math.random() * 80 - 40}deg)
    scale(${0.45 + Math.random() * 0.35})
  `;

  petal.alt = "";
  petal.decoding = "async";
  petal.draggable = false;

  petal.onload = () => {
    document.body.appendChild(petal);

    setTimeout(() => {
      petal.remove();
    }, 10000);
  };

  petal.onerror = () => {
    console.warn("Petal image failed to load.");
  };

  const randomPetal = petalImages[Math.floor(Math.random() * petalImages.length)];
  petal.src = randomPetal;
}
