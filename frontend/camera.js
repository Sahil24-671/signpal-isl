import { HandLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
               [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

let landmarker, video, canvas, ctx;
let latest = [];   // hands seen in the newest frame: [[ [x, y] x21 ], ...]
let lastTime = -1;
let animationFrame;
let onCameraError = () => {};
let onCameraStatus = () => {};

function waitForVideoMetadata(videoEl) {
  if (videoEl.readyState >= 1 && videoEl.videoWidth > 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      videoEl.removeEventListener("loadedmetadata", onLoaded);
      videoEl.removeEventListener("error", onError);
      window.clearTimeout(timer);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("The camera opened, but the browser could not read its video stream."));
    };

    videoEl.addEventListener("loadedmetadata", onLoaded, { once: true });
    videoEl.addEventListener("error", onError, { once: true });
    timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("The camera was allowed, but no video frames arrived. Check that another app is not using the webcam."));
    }, 10000);
  });
}

export async function initCamera(videoEl, canvasEl, callbacks = {}) {
  video = videoEl; canvas = canvasEl; ctx = canvas.getContext("2d");
  onCameraError = callbacks.onError || (() => {});
  onCameraStatus = callbacks.onStatus || (() => {});

  if (!ctx) throw new Error("The camera overlay could not be initialized.");
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera access requires HTTPS or localhost in a supported browser.");
  }

  const liveStream = video.srcObject
    && video.srcObject.getVideoTracks().some((track) => track.readyState === "live");
  if (!liveStream) {
    if (video.srcObject) video.srcObject.getTracks().forEach((track) => track.stop());
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480 },
      audio: false,
    });
    const metadataReady = waitForVideoMetadata(video);
    video.srcObject = stream;
    try {
      await metadataReady;
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      throw error;
    }
  }

  try {
    await video.play();
  } catch (error) {
    if (!liveStream && video.srcObject) {
      video.srcObject.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    }
    throw new Error(`Camera permission was granted, but video playback failed: ${error.message}`);
  }
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error("The camera is on, but the browser is not receiving video frames.");
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  if (!landmarker) {
    onCameraStatus("Camera is on. Loading hand tracking…");
    try {
      landmarker = await HandLandmarker.createFromOptions(
        await FilesetResolver.forVisionTasks(WASM),
        {
          baseOptions: { modelAssetPath: MODEL },
          runningMode: "VIDEO",
          numHands: 2,
        },
      );
    } catch (error) {
      throw new Error(`Camera is on, but hand tracking could not load: ${error.message}`);
    }
  }

  if (animationFrame === undefined) {
    lastTime = -1;
    loop();
  }
}

function loop() {
  if (!video?.srcObject) {
    animationFrame = undefined;
    return;
  }
  if (video.currentTime !== lastTime) {
    try {
      lastTime = video.currentTime;
      const res = landmarker.detectForVideo(video, performance.now());
      latest = res.landmarks.map((hand) => hand.map((p) => [p.x, p.y]));
      draw();
    } catch (error) {
      animationFrame = undefined;
      onCameraError(new Error(`Hand tracking stopped: ${error.message}`));
      return;
    }
  }
  animationFrame = requestAnimationFrame(loop);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const W = canvas.width, H = canvas.height;
  for (const hand of latest) {
    ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 4;
    for (const [a, b] of BONES) {
      ctx.beginPath();
      ctx.moveTo(hand[a][0] * W, hand[a][1] * H);
      ctx.lineTo(hand[b][0] * W, hand[b][1] * H);
      ctx.stroke();
    }
    ctx.fillStyle = "#2bb673";
    for (const [x, y] of hand) { ctx.beginPath(); ctx.arc(x * W, y * H, 5, 0, 7); ctx.fill(); }
  }
}

// Samples hand landmarks only; camera video is never recorded or uploaded.
export function recordLandmarks(ms = 3000) {
  return new Promise((resolve, reject) => {
    if (!video.srcObject) {
      reject(new Error("Start the camera before checking a sign."));
      return;
    }

    const frames = [];
    const timer = window.setInterval(() => {
      frames.push(latest.map((hand) => hand.map((point) => [...point])));
      if (frames.length >= Math.ceil(ms / 100)) {
        window.clearInterval(timer);
        resolve(frames);
      }
    }, 100);
  });
}

export function getLatestHandLandmarks() {
  return latest.map((hand) => hand.map((point) => [...point]));
}

export function stopCamera() {
  if (animationFrame !== undefined) {
    cancelAnimationFrame(animationFrame);
    animationFrame = undefined;
  }
  if (video?.srcObject) {
    video.srcObject.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  }
  latest = [];
  lastTime = -1;
  if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
  onCameraError = () => {};
  onCameraStatus = () => {};
}
