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

  let targetHeight = parseInt(resolutionSelect.value, 10);
  const possibleTypes = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm'
  ];
  const mimeType = possibleTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const ext = (mimeType || 'video/mp4').includes('mp4') ? 'mp4' : 'webm';

  // Direct-to-disk stream on supported browsers (prevents RAM crash at 35 Mbps)
  let fileWritable = null;
  if ('showSaveFilePicker' in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: `fruxa-${targetHeight}p-35mbps.${ext}`,
        types: [{ description: 'Video File', accept: { [mimeType.split(';')[0] || 'video/mp4']: [`.${ext}`] } }]
      });
      fileWritable = await handle.createWritable();
    } catch (err) {
      if (err.name === 'AbortError') return; // User cancelled save dialog
    }
  }

  upscaleBtn.disabled = true;
  downloadBtn.style.display = 'none';
  statusBox.style.display = 'block';
  statusText.textContent = 'Preparing 35 Mbps 4K stream...';
  progressFill.style.width = '5%';

  const sourceVideo = document.createElement('video');
  const sourceUrl = URL.createObjectURL(selectedFile);
  sourceVideo.src = sourceUrl;
  sourceVideo.muted = true;
  sourceVideo.playsInline = true;

  await new Promise((resolve) => {
    sourceVideo.onloadedmetadata = resolve;
  });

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
  const canvasStream = canvas.captureStream(24);

  const recorderOptions = {
    videoBitsPerSecond: 35_000_000 // Full 35 Mbps bitrate
  };
  if (mimeType) recorderOptions.mimeType = mimeType;

  const recorder = new MediaRecorder(canvasStream, recorderOptions);
  const chunks = [];
  let writeChain = Promise.resolve();

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) {
      if (fileWritable) {
        writeChain = writeChain.then(() => fileWritable.write(e.data));
      } else {
        chunks.push(e.data);
      }
    }
  };

  recorder.onstop = async () => {
    if (fileWritable) {
      await writeChain;
      await fileWritable.close();
      statusText.textContent = `Saved directly to disk! (${targetWidth}x${finalHeight} @ 35 Mbps)`;
    } else {
      const blob = new Blob(chunks, { type: mimeType || 'video/mp4' });
      currentDownloadUrl = URL.createObjectURL(blob);
      downloadBtn.href = currentDownloadUrl;
      downloadBtn.download = `fruxa-${targetHeight}p-35mbps.${ext}`;
      downloadBtn.style.display = 'block';
      statusText.textContent = `Done! (${targetWidth}x${finalHeight} @ 35 Mbps)`;
    }

    progressFill.style.width = '100%';
    upscaleBtn.disabled = false;
    URL.revokeObjectURL(sourceUrl);
  };

  let isFinished = false;
  function finishProcessing() {
    if (isFinished) return;
    isFinished = true;
    statusText.textContent = 'Finalizing 35 Mbps file...';
    setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, 300);
  }

  sourceVideo.onended = finishProcessing;
  sourceVideo.onerror = () => {
    statusText.textContent = 'Error reading video.';
    upscaleBtn.disabled = false;
  };

  recorder.start(500); // Flush every 0.5s to keep RAM completely free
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
    statusText.textContent = `Upscaling (${targetWidth}x${finalHeight} @ 35 Mbps)... ${progress}%`;

    requestAnimationFrame(renderFrame);
  }

  renderFrame();
});

