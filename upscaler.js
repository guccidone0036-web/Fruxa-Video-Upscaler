const videoInput = document.getElementById('videoInput');
const fileName = document.getElementById('fileName');
const previewVideo = document.getElementById('previewVideo');
const resolutionSelect = document.getElementById('resolutionSelect');
const sharpnessRange = document.getElementById('sharpnessRange');
const sharpVal = document.getElementById('sharpVal');
const upscaleBtn = document.getElementById('upscaleBtn');
const statusBox = document.getElementById('statusBox');
const statusText = document.getElementById('statusText');
const progressFill = document.getElementById('progressFill');
const downloadBtn = document.getElementById('downloadBtn');

let selectedFile = null;
let currentDownloadUrl = null;

sharpnessRange.addEventListener('input', () => {
  sharpVal.textContent = `${sharpnessRange.value}%`;
});

videoInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  selectedFile = file;
  fileName.textContent = file.name;
  previewVideo.src = URL.createObjectURL(file);
  previewVideo.style.display = 'block';
  upscaleBtn.disabled = false;
  downloadBtn.style.display = 'none';
});

upscaleBtn.addEventListener('click', async () => {
  if (!selectedFile) return;

  if (currentDownloadUrl) {
    URL.revokeObjectURL(currentDownloadUrl);
    currentDownloadUrl = null;
  }

  upscaleBtn.disabled = true;
  downloadBtn.style.display = 'none';
  statusBox.style.display = 'block';
  statusText.textContent = 'Preparing video...';
  progressFill.style.width = '5%';

  const sourceVideo = document.createElement('video');
  const sourceUrl = URL.createObjectURL(selectedFile);
  sourceVideo.src = sourceUrl;
  sourceVideo.muted = true; // Prevents browser autoplay & audio-context hang
  sourceVideo.playsInline = true;

  await new Promise((resolve) => {
    sourceVideo.onloadedmetadata = resolve;
  });

  // Cap max dimension to avoid browser RAM crash on CPU
  let targetHeight = parseInt(resolutionSelect.value, 10);
  const aspectRatio = sourceVideo.videoWidth / sourceVideo.videoHeight;
  let targetWidth = Math.round((targetHeight * aspectRatio) / 2) * 2;
  let finalHeight = Math.round(targetHeight / 2) * 2;

  if (targetWidth > 3840) {
    targetWidth = 3840;
    finalHeight = Math.round((3840 / aspectRatio) / 2) * 2;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sharpAmount = parseInt(sharpnessRange.value, 10) / 100;
  const canvasStream = canvas.captureStream(24); // 24 FPS keeps CPU & RAM stable

  // Safe codec fallback for Android/Chrome/Safari
  const possibleTypes = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp8',
    'video/webm'
  ];
  const mimeType = possibleTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';

  const recorderOptions = {
    videoBitsPerSecond: targetHeight >= 2160 ? 16_000_000 : 10_000_000 // Safe bitrate to prevent crash
  };
  if (mimeType) recorderOptions.mimeType = mimeType;

  const recorder = new MediaRecorder(canvasStream, recorderOptions);
  const chunks = [];

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.onstop = () => {
    const finalType = mimeType || 'video/webm';
    const ext = finalType.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: finalType });
    currentDownloadUrl = URL.createObjectURL(blob);

    downloadBtn.href = currentDownloadUrl;
    downloadBtn.download = `fruxa-${targetHeight}p.${ext}`;
    downloadBtn.style.display = 'block';

    statusText.textContent = `Done! (${targetWidth}x${finalHeight})`;
    progressFill.style.width = '100%';
    upscaleBtn.disabled = false;
    URL.revokeObjectURL(sourceUrl);
  };

  let isFinished = false;
  function finishProcessing() {
    if (isFinished) return;
    isFinished = true;
    statusText.textContent = 'Finalizing file...';
    setTimeout(() => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    }, 300);
  }

  sourceVideo.onended = finishProcessing;
  sourceVideo.onerror = () => {
    statusText.textContent = 'Error reading video. Try a shorter clip.';
    upscaleBtn.disabled = false;
  };

  // Record in 1-second chunks so RAM doesn't overflow
  recorder.start(1000);
  await sourceVideo.play();

  function renderFrame() {
    if (isFinished) return;

    if (sourceVideo.ended || sourceVideo.currentTime >= sourceVideo.duration) {
      finishProcessing();
      return;
    }

    if (sharpAmount > 0) {
      ctx.filter = `contrast(${100 + sharpAmount * 18}%) saturate(${100 + sharpAmount * 10}%)`;
    }
    ctx.drawImage(sourceVideo, 0, 0, targetWidth, finalHeight);

    const progress = Math.min(99, Math.round((sourceVideo.currentTime / sourceVideo.duration) * 100));
    progressFill.style.width = `${progress}%`;
    statusText.textContent = `Upscaling to ${targetWidth}x${finalHeight}... ${progress}%`;

    requestAnimationFrame(renderFrame);
  }

  renderFrame();
});
