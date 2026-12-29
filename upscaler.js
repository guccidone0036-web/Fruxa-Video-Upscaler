const fileInput = document.getElementById("fileInput");
const dropzone = document.getElementById("dropzone");
const fileLabel = document.getElementById("fileLabel");
const startBtn = document.getElementById("startBtn");
const sharpSlider = document.getElementById("sharpSlider");
const sharpVal = document.getElementById("sharpVal");
const progressWrap = document.getElementById("progressWrap");
const barFill = document.getElementById("barFill");
const statusText = document.getElementById("statusText");
const pctText = document.getElementById("pctText");
const downloadBox = document.getElementById("downloadBox");
const downloadLink = document.getElementById("downloadLink");

let selectedFile = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

async function ensureLibraries() {
  if (typeof MP4Box === "undefined") {
    try {
      await loadScript("https://jsdelivr.net");
    } catch {
      await loadScript("https://cloudflare.com");
    }
  }
  if (typeof Mp4Muxer === "undefined") {
    await loadScript("https://jsdelivr.net");
  }
}

sharpSlider.oninput = () => (sharpVal.textContent = parseFloat(sharpSlider.value).toFixed(2));
dropzone.onclick = () => fileInput.click();
dropzone.ondragover = (e) => e.preventDefault();
dropzone.ondrop = (e) => {
  e.preventDefault();
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
};
fileInput.onchange = (e) => {
  if (e.target.files[0]) handleFile(e.target.files[0]);
};

function handleFile(file) {
  selectedFile = file;
  fileLabel.textContent = `Selected: ${file.name} (${(file.size / 1048576).toFixed(1)} MB)`;
  startBtn.disabled = false;
  downloadBox.style.display = "none";
  progressWrap.style.display = "none";
}

function createWebGLProcessor(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const gl = canvas.getContext("webgl2", { powerPreference: "high-performance", desynchronized: true });

  const vs = `#version 300 es
    in vec2 pos; out vec2 uv;
    void main() { uv = pos * 0.5 + 0.5; uv.y = 1.0 - uv.y; gl_Position = vec4(pos, 0.0, 1.0); }`;

  const fs = `#version 300 es
    precision highp float;
    uniform sampler2D tex;
    uniform vec2 texelSize;
    uniform float sharpness;
    in vec2 uv; out vec4 fragColor;
    void main() {
      vec3 c = texture(tex, uv).rgb;
      vec3 n = texture(tex, uv + vec2(0.0, -texelSize.y)).rgb;
      vec3 s = texture(tex, uv + vec2(0.0,  texelSize.y)).rgb;
      vec3 e = texture(tex, uv + vec2( texelSize.x, 0.0)).rgb;
      vec3 w = texture(tex, uv + vec2(-texelSize.x, 0.0)).rgb;
      vec3 blur = (n + s + e + w) * 0.25;
      vec3 sharp = clamp(c + (c - blur) * sharpness * 1.8, 0.0, 1.0);
      fragColor = vec4(sharp, 1.0);
    }`;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "pos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const uTexel = gl.getUniformLocation(prog, "texelSize");
  const uSharp = gl.getUniformLocation(prog, "sharpness");

  return {
    canvas,
    render(videoFrame, sharpness) {
      gl.viewport(0, 0, width, height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, videoFrame);
      gl.uniform2f(uTexel, 1.0 / width, 1.0 / height);
      gl.uniform1f(uSharp, sharpness);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return canvas;
    }
  };
}
startBtn.onclick = async () => {
  if (!selectedFile) return;
  if (!("VideoEncoder" in window)) {
    alert("Aapka browser WebCodecs support nahi karta. Latest Chrome ya Edge use karein.");
    return;
  }

  startBtn.disabled = true;
  downloadBox.style.display = "none";
  progressWrap.style.display = "block";

  const updateUI = (pct, msg) => {
    barFill.style.width = `${pct}%`;
    pctText.textContent = `${pct}%`;
    statusText.textContent = msg;
  };

  try {
    updateUI(1, "Loading video engine...");
    await ensureLibraries();
  } catch (e) {
    alert("CDN blocked hai ya internet off hai. Ek baar network check karke refresh karein.");
    startBtn.disabled = false;
    return;
  }

  const [targetW, targetH] = document.getElementById("resSelect").value.split("x").map(Number);
  const targetBitrate = Number(document.getElementById("bitrateSelect").value);
  const fpsChoice = document.getElementById("fpsSelect").value;
  const sharpness = parseFloat(sharpSlider.value);

  updateUI(2, "Reading video file...");

  const mp4boxfile = MP4Box.createFile();
  const glProc = createWebGLProcessor(targetW, targetH);
  const muxerTarget = new Mp4Muxer.ArrayBufferTarget();

  let videoTrack = null;
  let audioTrack = null;
  let totalSamples = 0;
  let decodedCount = 0;
  let encodedCount = 0;
  let muxer = null;
  let encoder = null;
  let decoder = null;

  const readyPromise = new Promise((resolve, reject) => {
    mp4boxfile.onError = (e) => reject(new Error("MP4 parse error: " + e));

    mp4boxfile.onReady = async (info) => {
      try {
        videoTrack = info.videoTracks[0];
        audioTrack = info.audioTracks[0];
        if (!videoTrack) throw new Error("Is video mein valid video track nahi mila.");

        totalSamples = videoTrack.nb_samples;
        const srcFps = Math.round(videoTrack.nb_samples / (videoTrack.duration / videoTrack.timescale)) || 30;
        const outFps = fpsChoice === "source" ? srcFps : Number(fpsChoice);

        const muxerConfig = {
          target: muxerTarget,
          video: { codec: "avc", width: targetW, height: targetH },
          fastStart: "in-memory"
        };

        if (audioTrack) {
          muxerConfig.audio = {
            codec: audioTrack.codec.startsWith("mp4a") ? "aac" : "opus",
            numberOfChannels: audioTrack.audio.channel_count,
            sampleRate: audioTrack.audio.sample_rate
          };
        }

        muxer = new Mp4Muxer.Muxer(muxerConfig);

        encoder = new VideoEncoder({
          output: (chunk, meta) => {
            muxer.addVideoChunk(chunk, meta);
            encodedCount++;
            const pct = Math.min(99, Math.max(2, Math.round((encodedCount / totalSamples) * 100)));
            updateUI(pct, `Upscaling 4K @ ${targetBitrate / 1e6} Mbps — Frame ${encodedCount}/${totalSamples}`);
          },
          error: (e) => reject(e)
        });

        encoder.configure({
          codec: "avc1.640033",
          width: targetW,
          height: targetH,
          bitrate: targetBitrate,
          bitrateMode: "constant",
          framerate: outFps,
          hardwareAcceleration: "prefer-hardware"
        });

        decoder = new VideoDecoder({
          output: async (frame) => {
            while (encoder.encodeQueueSize > 3) {
              await new Promise((r) => setTimeout(r, 8));
            }
            const upscaledCanvas = glProc.render(frame, sharpness);
            const outFrame = new VideoFrame(upscaledCanvas, {
              timestamp: frame.timestamp,
              duration: frame.duration
            });
            frame.close();

            const keyFrame = decodedCount % (outFps * 2) === 0;
            encoder.encode(outFrame, { keyFrame });
            outFrame.close();
            decodedCount++;
          },
          error: (e) => reject(e)
        });

        const trak = mp4boxfile.getTrackById(videoTrack.id);
        let description;
        for (const entry of trak.mdia.minf.stbl.stsd.entries) {
          const box = entry.avcC || entry.hvcC;
          if (box) {
            const stream = new DataStream(undefined, 0, DataStream.BIG_ENDIAN);
            box.write(stream);
            description = new Uint8Array(stream.buffer, 8);
            break;
          }
        }

        decoder.configure({
          codec: videoTrack.codec,
          codedWidth: videoTrack.video.width,
          codedHeight: videoTrack.video.height,
          description
        });

        mp4boxfile.setExtractionOptions(videoTrack.id, null, { nbSamples: 60 });
        if (audioTrack) mp4boxfile.setExtractionOptions(audioTrack.id, null, { nbSamples: 150 });
        mp4boxfile.start();
        resolve();
      } catch (err) {
        reject(err);
      }
    };
  });

  mp4boxfile.onSamples = (id, user, samples) => {
    if (videoTrack && id === videoTrack.id) {
      for (const s of samples) {
        decoder.decode(new EncodedVideoChunk({
          type: s.is_sync ? "key" : "delta",
          timestamp: (s.cts * 1_000_000) / s.timescale,
          duration: (s.duration * 1_000_000) / s.timescale,
          data: s.data
        }));
      }
      mp4boxfile.releaseUsedSamples(id, samples.length);
    } else if (audioTrack && id === audioTrack.id) {
      for (const s of samples) {
        muxer.addAudioChunk(new EncodedAudioChunk({
          type: "key",
          timestamp: (s.cts * 1_000_000) / s.timescale,
          duration: (s.duration * 1_000_000) / s.timescale,
          data: s.data
        }));
      }
      mp4boxfile.releaseUsedSamples(id, samples.length);
    }
  };

  try {
    const chunkSize = 4 * 1024 * 1024;
    let offset = 0;

    while (offset < selectedFile.size) {
      const slice = selectedFile.slice(offset, offset + chunkSize);
      const buf = await slice.arrayBuffer();
      buf.fileStart = offset;
      mp4boxfile.appendBuffer(buf);
      offset += chunkSize;
      while (decoder && decoder.decodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 10));
      }
    }

    await readyPromise;
    mp4boxfile.flush();

    await decoder.flush();
    await encoder.flush();
    muxer.finalize();

    const blob = new Blob([muxerTarget.buffer], { type: "video/mp4" });
    const sizeMB = (blob.size / (1024 * 1024)).toFixed(1);
    downloadLink.href = URL.createObjectURL(blob);
    downloadLink.download = `4K_80Mbps_${selectedFile.name.replace(/\.[^/.]+$/, "")}.mp4`;
    downloadLink.textContent = `Download 4K 80Mbps MP4 (${sizeMB} MB)`;
    downloadBox.style.display = "block";
    updateUI(100, `Complete! Final File Size: ${sizeMB} MB`);
  } catch (err) {
    console.error(err);
    updateUI(0, "Error: " + err.message);
    alert("Upscaling failed: " + err.message);
  } finally {
    if (decoder && decoder.state !== "closed") decoder.close();
    if (encoder && encoder.state !== "closed") encoder.close();
    startBtn.disabled = false;
  }
};
