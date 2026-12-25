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

  upscaleBtn.disabled = true;
  downloadBtn.style.display = 'none';
  statusBox.style.display = 'block';
  statusText.textContent = 'Preparing 4K canvas...';
  progressFill.style.width = '5%';

  const sourceVideo = document.createElement('video');
  sourceVideo.src = URL.createObjectURL(selectedFile);
  sourceVideo.muted = false;
  sourceVideo.playsInline = true;

  await new Promise((resolve) => {
    sourceVideo.onloadedmetadata = resolve;
  });

  const targetHeight = parseInt(resolutionSelect.value, 10);
  const aspectRatio = sourceVideo.videoWidth / sourceVideo.videoHeight;
  const targetWidth = Math.round((targetHeight * aspectRatio) / 2) * 2;
  const finalHeight = Math.round(targetHeight / 2) * 2;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sharpAmount = parseInt(sharpnessRange.value, 10) / 100;

  // Audio capture setup
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const sourceNode = audioCtx.createMediaElementSource(sourceVideo);
  const destNode = audioCtx.createMediaStreamDestination();
  sourceNode.connect(destNode);

  const canvasStream = canvas.captureStream(30);
  const audioTracks = destNode.stream.getAudioTracks();
  if (audioTracks.length > 0) {
    canvasStream.addTrack(audioTracks[0]);
  }

  const mimeType = MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')
    ? 'video/mp4;codecs=avc1'
    : 'video/webm;codecs=vp9';

  const recorder = new MediaRecorder(canvasStream, {
    mimeType,
    videoBitsPerSecond: 35_000_000 // 35 Mbps high-bitrate 4K output
  });

  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: mimeType });
    const url = URL.createObjectURL(blob);
    downloadBtn.href = url;
    downloadBtn.download = `fruxa-${targetHeight}p.${mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
    downloadBtn.style.display = 'block';
    statusText.textContent = `Done! Exported at ${targetWidth}x${finalHeight}`;
    progressFill.style.width = '100%';
    upscaleBtn.disabled = false;
    audioCtx.close();
  };

  function applySharpenFilter() {
    if (sharpAmount <= 0) return;
    ctx.filter = `contrast(${100 + sharpAmount * 18}%) saturate(${100 + sharpAmount * 10}%)`;
  }

  recorder.start();
  sourceVideo.play();

  function renderFrame() {
    if (sourceVideo.paused || sourceVideo.ended) {
      if (recorder.state === 'recording') recorder.stop();
      return;
    }

    applySharpenFilter();
    ctx.drawImage(sourceVideo, 0, 0, targetWidth, finalHeight);

    const progress = Math.min(99, Math.round((sourceVideo.currentTime / sourceVideo.duration) * 100));
    progressFill.style.width = `${progress}%`;
    statusText.textContent = `Upscaling to ${targetWidth}x${finalHeight}... ${progress}%`;

    requestAnimationFrame(renderFrame);
  }

  renderFrame();
});
