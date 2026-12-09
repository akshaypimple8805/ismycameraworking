(() => {
  "use strict";

  const studio = document.getElementById("cameraStudio");
  if (!studio) return;

  const cfg = window.CAMERA_CONFIG || {};
  const el = {
    camSelect: document.getElementById("camDeviceSelect"),
    micSelect: document.getElementById("micDeviceSelect"),
    startBtn: document.getElementById("startCamBtn"),
    stopBtn: document.getElementById("stopCamBtn"),
    mirrorBtn: document.getElementById("mirrorToggleBtn"),
    flipVBtn: document.getElementById("flipVBtn"),
    gridBtn: document.getElementById("gridOverlayBtn"),
    snapBtn: document.getElementById("snapBtn"),
    dlSnapBtn: document.getElementById("dlSnapBtn"),
    recBtn: document.getElementById("recClipBtn"),
    dlClipBtn: document.getElementById("dlClipBtn"),
    micCanvas: document.getElementById("micCanvas"),
    micDbBadge: document.getElementById("micDbBadge"),
    micPlayBtn: document.getElementById("micPlayBtn"),
    speakerBtn: document.getElementById("speakerTestBtn"),
    probeResBtn: document.getElementById("probeResBtn"),
    resMatrixBody: document.getElementById("resMatrixBody"),
    video: document.getElementById("videoPreview"),
    privacyGate: document.getElementById("stagePrivacyGate"),
    gridOverlay: document.getElementById("gridOverlay"),
    brightRange: document.getElementById("brightRange"),
    contrastRange: document.getElementById("contrastRange"),
    satRange: document.getElementById("satRange"),
    resetFiltersBtn: document.getElementById("resetFiltersBtn"),
    statusPill: document.getElementById("camStatusPill"),
    resReadout: document.getElementById("resReadout"),
    fpsReadout: document.getElementById("fpsReadout"),
    aspectReadout: document.getElementById("aspectReadout"),
    lightReadout: document.getElementById("lightReadout"),
    diagBanner: document.getElementById("diagBanner"),
    snapWrap: document.getElementById("snapPreviewWrap"),
    snapImg: document.getElementById("snapPreviewImg"),
    zoomCallViewBtn: document.getElementById("zoomCallViewBtn")
  };

  const state = {
    stream: null,
    audioOnlyStream: null,
    mirrored: cfg.autoMirror !== false,
    flippedV: false,
    gridVisible: cfg.defaultMode === "zoomprep",
    brightness: 100,
    contrast: 100,
    saturation: 100,
    lastErrorCode: "",
    activeMode: cfg.defaultMode || studio.dataset.defaultMode || "diagnostics",
    fpsRafId: 0,
    vfcId: 0,
    frameCount: 0,
    fpsWindowStart: 0,
    measuredFps: 0,
    lumTimerId: 0,
    lastLum: null,
    audioCtx: null,
    analyser: null,
    micSource: null,
    micRafId: 0,
    micLoopRecording: false,
    micPlaybackAudio: null,
    recorder: null,
    recordedChunks: [],
    snapUrl: "",
    clipUrl: "",
    probing: false
  };

  const lumCanvas = document.createElement("canvas");
  lumCanvas.width = 32;
  lumCanvas.height = 18;
  const lumCtx = lumCanvas.getContext("2d", { willReadFrequently: true });

  function gcd(a, b) {
    let x = Math.abs(a) || 1;
    let y = Math.abs(b) || 1;
    while (y) {
      const t = y;
      y = x % y;
      x = t;
    }
    return x;
  }

  function formatAspect(w, h) {
    if (!w || !h) return "--";
    const ratio = w / h;
    if (Math.abs(ratio - 16 / 9) < 0.03) return "16:9";
    if (Math.abs(ratio - 4 / 3) < 0.03) return "4:3";
    if (Math.abs(ratio - 16 / 10) < 0.03) return "16:10";
    if (Math.abs(ratio - 1) < 0.03) return "1:1";
    if (Math.abs(ratio - 9 / 16) < 0.03) return "9:16";
    const d = gcd(w, h);
    return `${Math.round(w / d)}:${Math.round(h / d)}`;
  }

  function setStatusPill(text, tone) {
    if (!el.statusPill) return;
    el.statusPill.textContent = text;
    el.statusPill.classList.remove("is-live", "is-warn", "is-err");
    if (tone === "live") el.statusPill.classList.add("is-live");
    else if (tone === "warn") el.statusPill.classList.add("is-warn");
    else if (tone === "err") el.statusPill.classList.add("is-err");
  }

  function setDiagBanner(text, tone) {
    if (!el.diagBanner) return;
    el.diagBanner.textContent = text;
    el.diagBanner.classList.remove("is-ok", "is-warn", "is-error");
    if (tone === "ok") el.diagBanner.classList.add("is-ok");
    else if (tone === "warn") el.diagBanner.classList.add("is-warn");
    else if (tone === "error") el.diagBanner.classList.add("is-error");
  }

  function emitDiagnostic(detail) {
    window.dispatchEvent(new CustomEvent("camera:diagnostic", { detail }));
  }

  function applyVideoTransforms() {
    if (el.video) {
      el.video.classList.toggle("is-mirrored", state.mirrored);
      el.video.classList.toggle("is-flipped-v", state.flippedV);
      el.video.style.filter = `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturation}%)`;
    }
    if (el.mirrorBtn) {
      el.mirrorBtn.setAttribute("aria-pressed", String(state.mirrored));
      const label = el.mirrorBtn.textContent || "";
      if (/\b(ON|OFF)\s*$/i.test(label)) {
        el.mirrorBtn.textContent = label.replace(/\b(ON|OFF)\s*$/i, state.mirrored ? "ON" : "OFF");
      }
    }
    if (el.flipVBtn) {
      el.flipVBtn.setAttribute("aria-pressed", String(state.flippedV));
    }
    if (el.zoomCallViewBtn) {
      el.zoomCallViewBtn.setAttribute("aria-pressed", String(!state.mirrored));
    }
  }

  function applyGridVisibility() {
    if (el.gridOverlay) {
      el.gridOverlay.toggleAttribute("hidden", !state.gridVisible);
    }
    if (el.gridBtn) {
      el.gridBtn.setAttribute("aria-pressed", String(state.gridVisible));
    }
  }

  function setDownloadButtonState(btn, url, filename) {
    if (!btn) return;
    const enabled = Boolean(url);
    if (btn.tagName === "A") {
      if (enabled) {
        btn.href = url;
        btn.download = filename;
        btn.removeAttribute("aria-disabled");
        btn.classList.remove("is-disabled");
      } else {
        btn.removeAttribute("href");
        btn.setAttribute("aria-disabled", "true");
        btn.classList.add("is-disabled");
      }
    } else {
      btn.disabled = !enabled;
      btn.dataset.dlUrl = url || "";
      btn.dataset.dlName = filename || "";
    }
  }

  function triggerBtnDownload(btn) {
    if (!btn || btn.tagName === "A") return;
    const url = btn.dataset.dlUrl;
    const name = btn.dataset.dlName || "capture";
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function updateControlsEnabled() {
    const live = Boolean(state.stream && state.stream.getVideoTracks().some((t) => t.readyState === "live"));
    if (el.stopBtn) el.stopBtn.disabled = !live && !state.audioOnlyStream;
    if (el.snapBtn) el.snapBtn.disabled = !live;
    if (el.recBtn) el.recBtn.disabled = !live || typeof MediaRecorder === "undefined";
    if (el.privacyGate) el.privacyGate.toggleAttribute("hidden", live);
  }

  function resetTelemetry() {
    if (el.resReadout) el.resReadout.textContent = "--";
    if (el.fpsReadout) el.fpsReadout.textContent = "--";
    if (el.aspectReadout) el.aspectReadout.textContent = "--";
    if (el.lightReadout) el.lightReadout.textContent = "--";
  }

  function stopFpsAndLumLoops() {
    if (state.fpsRafId) {
      cancelAnimationFrame(state.fpsRafId);
      state.fpsRafId = 0;
    }
    if (state.vfcId && el.video && typeof el.video.cancelVideoFrameCallback === "function") {
      try {
        el.video.cancelVideoFrameCallback(state.vfcId);
      } catch (_) {}
      state.vfcId = 0;
    }
    if (state.lumTimerId) {
      clearInterval(state.lumTimerId);
      state.lumTimerId = 0;
    }
  }

  function startFpsLoop() {
    stopFpsAndLumLoops();
    if (!el.video) return;
    state.frameCount = 0;
    state.fpsWindowStart = performance.now();
    state.measuredFps = 0;

    const recordTick = (now) => {
      state.frameCount += 1;
      const elapsed = now - state.fpsWindowStart;
      if (elapsed >= 1000) {
        state.measuredFps = Math.round((state.frameCount * 1000) / elapsed);
        state.frameCount = 0;
        state.fpsWindowStart = now;
        if (el.fpsReadout) {
          el.fpsReadout.textContent = `${state.measuredFps} fps`;
        }
      }
    };

    if (typeof el.video.requestVideoFrameCallback === "function") {
      const onFrame = (now) => {
        if (!state.stream) return;
        recordTick(now);
        state.vfcId = el.video.requestVideoFrameCallback(onFrame);
      };
      state.vfcId = el.video.requestVideoFrameCallback(onFrame);
    } else {
      const onRaf = (now) => {
        if (!state.stream) return;
        if (el.video.readyState >= 2) recordTick(now);
        state.fpsRafId = requestAnimationFrame(onRaf);
      };
      state.fpsRafId = requestAnimationFrame(onRaf);
    }

    state.lumTimerId = setInterval(sampleFrameTelemetry, 650);
  }

  function sampleFrameTelemetry() {
    if (!el.video || !state.stream || el.video.readyState < 2 || !el.video.videoWidth) return;

    const w = el.video.videoWidth;
    const h = el.video.videoHeight;
    if (el.resReadout) el.resReadout.textContent = `${w} x ${h}`;
    if (el.aspectReadout) el.aspectReadout.textContent = formatAspect(w, h);

    if (el.fpsReadout && state.measuredFps === 0) {
      const vTrack = state.stream.getVideoTracks()[0];
      const fpsSetting = vTrack && vTrack.getSettings ? vTrack.getSettings().frameRate : 0;
      if (fpsSetting) el.fpsReadout.textContent = `~${Math.round(fpsSetting)} fps`;
    }

    if (!lumCtx) return;
    try {
      lumCtx.drawImage(el.video, 0, 0, lumCanvas.width, lumCanvas.height);
      const data = lumCtx.getImageData(0, 0, lumCanvas.width, lumCanvas.height).data;
      let sum = 0;
      const pixels = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      const avg = sum / pixels;
      state.lastLum = avg;

      if (avg < 18) {
        if (el.lightReadout) el.lightReadout.textContent = `Dark (${Math.round(avg)}/255)`;
        setStatusPill("Dark Frame Warning", "warn");
        setDiagBanner(
          `Black or covered frame detected (avg brightness ${Math.round(avg)}/255). Slide open your physical webcam privacy shutter, remove lens tape, or select the real camera in the device dropdown.`,
          "warn"
        );
        state.lastErrorCode = "DarkFrame";
        emitDiagnostic({ status: "warn", errorCode: "DarkFrame", width: w, height: h, fps: state.measuredFps, avgLum: avg });
      } else if (avg < 52) {
        if (el.lightReadout) el.lightReadout.textContent = `Dim (${Math.round(avg)}/255)`;
        setStatusPill("Camera Live", "live");
        setDiagBanner(`Camera live at ${w} x ${h}. Room lighting is slightly dim (${Math.round(avg)}/255); face a window or desk lamp for sharper video.`, "ok");
        state.lastErrorCode = "";
        emitDiagnostic({ status: "ok", errorCode: "", width: w, height: h, fps: state.measuredFps, avgLum: avg });
      } else {
        if (el.lightReadout) el.lightReadout.textContent = `Good (${Math.round(avg)}/255)`;
        setStatusPill("Camera Live", "live");
        setDiagBanner(`Camera working normally at ${w} x ${h} (${formatAspect(w, h)}) with balanced exposure.`, "ok");
        state.lastErrorCode = "";
        emitDiagnostic({ status: "ok", errorCode: "", width: w, height: h, fps: state.measuredFps, avgLum: avg });
      }
    } catch (_) {}
  }

  function stopMicVisualizer() {
    if (state.micRafId) {
      cancelAnimationFrame(state.micRafId);
      state.micRafId = 0;
    }
    if (state.micSource) {
      try {
        state.micSource.disconnect();
      } catch (_) {}
      state.micSource = null;
    }
    if (el.micDbBadge) el.micDbBadge.textContent = "Mic Idle";
    if (el.micCanvas) {
      const ctx = el.micCanvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#0b1120";
        ctx.fillRect(0, 0, el.micCanvas.width, el.micCanvas.height);
      }
    }
  }

  function startMicVisualizer(stream) {
    stopMicVisualizer();
    const audioTracks = stream ? stream.getAudioTracks() : [];
    if (!audioTracks.length) return;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!state.audioCtx || state.audioCtx.state === "closed") {
      state.audioCtx = new AudioCtx();
    }
    if (state.audioCtx.state === "suspended") {
      state.audioCtx.resume().catch(() => {});
    }

    state.analyser = state.audioCtx.createAnalyser();
    state.analyser.fftSize = 1024;
    state.micSource = state.audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
    state.micSource.connect(state.analyser);

    const buf = new Uint8Array(state.analyser.fftSize);

    const draw = () => {
      if (!state.micSource || !state.analyser) return;
      state.analyser.getByteTimeDomainData(buf);

      let sumSq = 0;
      for (let i = 0; i < buf.length; i += 1) {
        const v = (buf[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / buf.length);
      const db = rms > 0.0001 ? Math.max(-60, Math.round(20 * Math.log10(rms))) : -60;

      if (el.micDbBadge) {
        el.micDbBadge.textContent = db > -48 ? `${db} dBFS • Active` : `${db} dBFS • Quiet`;
      }

      if (el.micCanvas) {
        const ctx = el.micCanvas.getContext("2d");
        if (ctx) {
          const cw = el.micCanvas.width;
          const ch = el.micCanvas.height;
          ctx.fillStyle = "#0b1120";
          ctx.fillRect(0, 0, cw, ch);

          ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, ch / 2);
          ctx.lineTo(cw, ch / 2);
          ctx.stroke();

          ctx.strokeStyle = db > -45 ? "#10b981" : "#60a5fa";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          const slice = cw / buf.length;
          for (let i = 0; i < buf.length; i += 2) {
            const y = (buf[i] / 128) * (ch / 2);
            const x = i * slice;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      state.micRafId = requestAnimationFrame(draw);
    };

    state.micRafId = requestAnimationFrame(draw);
  }

  async function refreshDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === "videoinput");
      const mics = devices.filter((d) => d.kind === "audioinput");

      if (el.camSelect && cams.length) {
        const prev = el.camSelect.value;
        el.camSelect.innerHTML = "";
        cams.forEach((cam, idx) => {
          const opt = document.createElement("option");
          opt.value = cam.deviceId;
          opt.textContent = cam.label || `Camera ${idx + 1}`;
          el.camSelect.appendChild(opt);
        });
        if (prev && cams.some((c) => c.deviceId === prev)) el.camSelect.value = prev;
      }

      if (el.micSelect && mics.length) {
        const prev = el.micSelect.value;
        el.micSelect.innerHTML = "";
        mics.forEach((mic, idx) => {
          const opt = document.createElement("option");
          opt.value = mic.deviceId;
          opt.textContent = mic.label || `Microphone ${idx + 1}`;
          el.micSelect.appendChild(opt);
        });
        if (prev && mics.some((m) => m.deviceId === prev)) el.micSelect.value = prev;
      }
    } catch (_) {}
  }

  function handleMediaError(err) {
    const name = err && err.name ? err.name : "UnknownError";
    state.lastErrorCode = name;
    resetTelemetry();

    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      setStatusPill("Permission Blocked", "err");
      setDiagBanner(
        "Browser camera or mic permission is blocked (NotAllowedError). Click the lock/camera icon in your address bar, switch Camera to Allow, and retry.",
        "error"
      );
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      setStatusPill("No Camera Found", "err");
      setDiagBanner(
        "No webcam hardware detected (NotFoundError). Check USB connection, laptop camera function key (Fn+F8/F10), or privacy switch in OS settings.",
        "error"
      );
    } else if (name === "NotReadableError" || name === "TrackStartError") {
      setStatusPill("Camera In Use", "err");
      setDiagBanner(
        "Camera is locked by another app (NotReadableError). Close Zoom, Microsoft Teams, Discord, OBS Virtual Camera, or another browser tab using the webcam.",
        "error"
      );
    } else if (name === "SecurityError") {
      setStatusPill("HTTPS Required", "err");
      setDiagBanner("Camera access requires a secure HTTPS connection (or localhost). Open the page over HTTPS and try again.", "error");
    } else {
      setStatusPill("Camera Error", "err");
      setDiagBanner(`Could not start media stream (${name}): ${err && err.message ? err.message : "check device permissions."}`, "error");
    }

    emitDiagnostic({ status: "error", errorCode: name, width: 0, height: 0, fps: 0, avgLum: null });
  }

  function stopAllStreams(keepBanner) {
    if (state.recorder && state.recorder.state === "recording") {
      try {
        state.recorder.stop();
      } catch (_) {}
    }
    stopFpsAndLumLoops();
    stopMicVisualizer();

    if (state.stream) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
    }
    if (state.audioOnlyStream) {
      state.audioOnlyStream.getTracks().forEach((t) => t.stop());
      state.audioOnlyStream = null;
    }
    if (el.video) {
      el.video.srcObject = null;
    }
    resetTelemetry();
    updateControlsEnabled();
    if (!keepBanner) {
      setStatusPill("Ready (Privacy Locked)", "");
      setDiagBanner("Camera stopped. Video and audio stay 100% inside your browser; click Start Camera anytime to re-check.", "");
    }
  }

  async function startCamera(options = {}) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      handleMediaError({ name: "NotSupportedError", message: "navigator.mediaDevices.getUserMedia is unavailable in this browser." });
      return false;
    }

    stopAllStreams(true);
    setStatusPill("Requesting Access...", "warn");
    setDiagBanner("Waiting for browser permission prompt. Approve Camera (and Microphone if testing audio) to begin local diagnostics.", "");

    const camId = el.camSelect && el.camSelect.value && el.camSelect.value !== "default" ? el.camSelect.value : "";
    const micId = el.micSelect && el.micSelect.value && el.micSelect.value !== "default" ? el.micSelect.value : "";
    const wantAudio = options.withAudio !== undefined
      ? options.withAudio
      : Boolean(el.micCanvas || state.activeMode === "cammic" || state.activeMode === "zoomprep");

    const videoConstraints = camId
      ? { deviceId: { exact: camId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { width: { ideal: 1280 }, height: { ideal: 720 } };

    const audioConstraints = wantAudio
      ? (micId ? { deviceId: { exact: micId } } : true)
      : false;

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: audioConstraints });
      } catch (firstErr) {
        // Fallback to video-only if mic fails/missing when user primarily wants camera test
        if (audioConstraints && (firstErr.name === "NotFoundError" || firstErr.name === "OverconstrainedError")) {
          stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
        } else {
          throw firstErr;
        }
      }

      state.stream = stream;
      if (el.video) {
        el.video.srcObject = stream;
        await el.video.play().catch(() => {});
      }

      updateControlsEnabled();
      applyVideoTransforms();
      await refreshDevices();
      startFpsLoop();
      if (stream.getAudioTracks().length) {
        startMicVisualizer(stream);
      } else if (el.micDbBadge) {
        el.micDbBadge.textContent = "No Mic Track";
      }
      setTimeout(sampleFrameTelemetry, 220);
      return true;
    } catch (err) {
      handleMediaError(err);
      updateControlsEnabled();
      return false;
    }
  }

  function takeSnapshot() {
    if (!el.video || !state.stream || !el.video.videoWidth) return;
    const w = el.video.videoWidth;
    const h = el.video.videoHeight;
    const snapCanvas = document.createElement("canvas");
    snapCanvas.width = w;
    snapCanvas.height = h;
    const ctx = snapCanvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.filter = `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturation}%)`;
    ctx.translate(state.mirrored ? w : 0, state.flippedV ? h : 0);
    ctx.scale(state.mirrored ? -1 : 1, state.flippedV ? -1 : 1);
    ctx.drawImage(el.video, 0, 0, w, h);
    ctx.restore();

    snapCanvas.toBlob((blob) => {
      if (!blob) return;
      if (state.snapUrl) URL.revokeObjectURL(state.snapUrl);
      state.snapUrl = URL.createObjectURL(blob);
      setDownloadButtonState(el.dlSnapBtn, state.snapUrl, `webcam-snapshot-${w}x${h}.png`);
      if (el.snapImg) el.snapImg.src = state.snapUrl;
      if (el.snapWrap) el.snapWrap.hidden = false;
      setDiagBanner(`Snapshot captured at ${w} x ${h} PNG. Click Download Snapshot to save locally.`, "ok");
    }, "image/png");
  }

  function toggleRecordClip() {
    if (!state.stream || typeof MediaRecorder === "undefined") return;
    if (state.recorder && state.recorder.state === "recording") {
      state.recorder.stop();
      return;
    }

    const mimeCandidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
    state.recordedChunks = [];

    try {
      state.recorder = mimeType ? new MediaRecorder(state.stream, { mimeType }) : new MediaRecorder(state.stream);
    } catch (err) {
      setDiagBanner(`WebM recording is not supported on this browser (${err.message || "MediaRecorder error"}).`, "warn");
      return;
    }

    state.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) state.recordedChunks.push(ev.data);
    };

    state.recorder.onstop = () => {
      if (el.recBtn) el.recBtn.textContent = "Record WebM Clip";
      if (!state.recordedChunks.length) return;
      const blob = new Blob(state.recordedChunks, { type: mimeType || "video/webm" });
      if (state.clipUrl) URL.revokeObjectURL(state.clipUrl);
      state.clipUrl = URL.createObjectURL(blob);
      setDownloadButtonState(el.dlClipBtn, state.clipUrl, "webcam-clip.webm");
      setDiagBanner("WebM test clip recorded locally. Click Download Clip to save it to your device.", "ok");
    };

    state.recorder.start(250);
    if (el.recBtn) el.recBtn.textContent = "Stop Recording";
    setDiagBanner("Recording local WebM clip (nothing is uploaded). Click Stop Recording when finished.", "ok");
  }

  async function runMicPlaybackLoop() {
    if (state.micLoopRecording) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      handleMediaError({ name: "NotSupportedError", message: "Microphone API unavailable." });
      return;
    }

    let micStream = null;
    let ownedTemp = false;
    if (state.stream && state.stream.getAudioTracks().some((t) => t.readyState === "live")) {
      micStream = new MediaStream(state.stream.getAudioTracks());
    } else {
      try {
        const micId = el.micSelect && el.micSelect.value && el.micSelect.value !== "default" ? el.micSelect.value : "";
        const raw = await navigator.mediaDevices.getUserMedia({
          audio: micId ? { deviceId: { exact: micId } } : true,
          video: false
        });
        state.audioOnlyStream = raw;
        micStream = raw;
        ownedTemp = true;
        startMicVisualizer(raw);
        await refreshDevices();
        updateControlsEnabled();
      } catch (err) {
        handleMediaError(err);
        return;
      }
    }

    if (typeof MediaRecorder === "undefined") {
      setDiagBanner("Audio playback loop requires MediaRecorder; your live mic waveform is still active above.", "warn");
      return;
    }

    state.micLoopRecording = true;
    const chunks = [];
    const rec = new MediaRecorder(micStream);
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    rec.onstop = () => {
      state.micLoopRecording = false;
      if (el.micPlayBtn) el.micPlayBtn.textContent = "Record & Play 5s Mic";
      if (!chunks.length) return;
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      const url = URL.createObjectURL(blob);
      if (state.micPlaybackAudio) {
        state.micPlaybackAudio.pause();
      }
      const audio = new Audio(url);
      state.micPlaybackAudio = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      audio.play().catch(() => {});
      setDiagBanner("Playing back your 5-second microphone recording through speakers or headphones.", "ok");
      if (ownedTemp && !state.stream) {
        // Keep visualizer running until user clicks Stop
      }
    };

    rec.start();
    let secs = 5;
    if (el.micPlayBtn) el.micPlayBtn.textContent = `Recording Mic (${secs}s)...`;
    const timer = setInterval(() => {
      secs -= 1;
      if (secs > 0 && el.micPlayBtn && state.micLoopRecording) {
        el.micPlayBtn.textContent = `Recording Mic (${secs}s)...`;
      } else {
        clearInterval(timer);
        if (rec.state === "recording") rec.stop();
      }
    }, 1000);
  }

  function playSpeakerChime() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!state.audioCtx || state.audioCtx.state === "closed") {
      state.audioCtx = new AudioCtx();
    }
    if (state.audioCtx.state === "suspended") {
      state.audioCtx.resume().catch(() => {});
    }
    const ctx = state.audioCtx;
    const notes = [523.25, 659.25, 783.99];
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.16, now + i * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.3);
    });
    setDiagBanner("Played 3-tone speaker test chime (C5-E5-G5). If silent, check OS output device and volume.", "ok");
  }

  async function probeResolutions() {
    if (state.probing) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      handleMediaError({ name: "NotSupportedError", message: "MediaDevices API unavailable." });
      return;
    }

    state.probing = true;
    if (el.probeResBtn) el.probeResBtn.disabled = true;
    setStatusPill("Probing Resolutions...", "warn");

    const wasLive = Boolean(state.stream);
    const camId = el.camSelect && el.camSelect.value && el.camSelect.value !== "default" ? el.camSelect.value : "";

    // Release active camera first so single-consumer hardware drivers allow exact constraint switching
    stopAllStreams(true);

    const tiers = [
      { label: "SD 480p", w: 640, h: 480, bitrate: "~1.2 Mbps" },
      { label: "HD 720p", w: 1280, h: 720, bitrate: "~2.5 Mbps" },
      { label: "Full HD 1080p", w: 1920, h: 1080, bitrate: "~4.5 Mbps" },
      { label: "4K UHD", w: 3840, h: 2160, bitrate: "~15.0 Mbps" }
    ];

    if (el.resMatrixBody) {
      el.resMatrixBody.innerHTML = "";
    }

    let maxSupported = "None";

    for (const tier of tiers) {
      const row = document.createElement("tr");
      const vConstraint = {
        width: { exact: tier.w },
        height: { exact: tier.h }
      };
      if (camId) vConstraint.deviceId = { exact: camId };

      let statusText = "Unsupported";
      let statusCls = "is-no";
      let actualText = "N/A";
      let fpsText = "--";

      try {
        const probeStream = await navigator.mediaDevices.getUserMedia({ video: vConstraint, audio: false });
        const track = probeStream.getVideoTracks()[0];
        const settings = track && track.getSettings ? track.getSettings() : {};
        const aw = settings.width || tier.w;
        const ah = settings.height || tier.h;
        const afps = settings.frameRate ? `${Math.round(settings.frameRate)} fps` : "30 fps";
        actualText = `${aw} x ${ah}`;
        fpsText = afps;
        statusText = aw === tier.w && ah === tier.h ? "Native Supported" : "Scaled";
        statusCls = aw === tier.w && ah === tier.h ? "is-ok" : "is-scaled";
        maxSupported = `${tier.label} (${actualText})`;
        probeStream.getTracks().forEach((t) => t.stop());
      } catch (err) {
        if (err && (err.name === "NotAllowedError" || err.name === "NotFoundError" || err.name === "NotReadableError")) {
          handleMediaError(err);
          state.probing = false;
          if (el.probeResBtn) el.probeResBtn.disabled = false;
          return;
        }
      }

      if (el.resMatrixBody) {
        row.innerHTML = `
          <td><strong>${tier.label}</strong></td>
          <td>${tier.w} x ${tier.h}</td>
          <td>${actualText}</td>
          <td>${fpsText}</td>
          <td>${tier.bitrate}</td>
          <td><span class="status-badge ${statusCls}">${statusText}</span></td>
        `;
        el.resMatrixBody.appendChild(row);
      }
    }

    await startCamera({ withAudio: wasLive });
    setDiagBanner(`Resolution sweep finished. Highest verified mode on this camera: ${maxSupported}.`, maxSupported === "None" ? "warn" : "ok");
    state.probing = false;
    if (el.probeResBtn) el.probeResBtn.disabled = false;
  }

  // Event listeners (all strictly on user interaction)
  if (el.startBtn) {
    el.startBtn.addEventListener("click", () => startCamera());
  }
  if (el.stopBtn) {
    el.stopBtn.addEventListener("click", () => stopAllStreams(false));
  }
  if (el.camSelect) {
    el.camSelect.addEventListener("change", () => {
      if (state.stream) startCamera();
    });
  }
  if (el.micSelect) {
    el.micSelect.addEventListener("change", () => {
      if (state.stream) startCamera();
    });
  }
  if (el.mirrorBtn) {
    el.mirrorBtn.addEventListener("click", () => {
      state.mirrored = !state.mirrored;
      applyVideoTransforms();
    });
  }
  if (el.flipVBtn) {
    el.flipVBtn.addEventListener("click", () => {
      state.flippedV = !state.flippedV;
      applyVideoTransforms();
    });
  }
  if (el.zoomCallViewBtn) {
    el.zoomCallViewBtn.addEventListener("click", () => {
      state.mirrored = !state.mirrored;
      applyVideoTransforms();
    });
  }
  if (el.gridBtn) {
    el.gridBtn.addEventListener("click", () => {
      state.gridVisible = !state.gridVisible;
      applyGridVisibility();
    });
  }
  if (el.brightRange) {
    el.brightRange.addEventListener("input", () => {
      state.brightness = Number(el.brightRange.value) || 100;
      applyVideoTransforms();
    });
  }
  if (el.contrastRange) {
    el.contrastRange.addEventListener("input", () => {
      state.contrast = Number(el.contrastRange.value) || 100;
      applyVideoTransforms();
    });
  }
  if (el.satRange) {
    el.satRange.addEventListener("input", () => {
      state.saturation = Number(el.satRange.value) || 100;
      applyVideoTransforms();
    });
  }
  if (el.resetFiltersBtn) {
    el.resetFiltersBtn.addEventListener("click", () => {
      state.brightness = 100;
      state.contrast = 100;
      state.saturation = 100;
      if (el.brightRange) el.brightRange.value = "100";
      if (el.contrastRange) el.contrastRange.value = "100";
      if (el.satRange) el.satRange.value = "100";
      applyVideoTransforms();
    });
  }
  if (el.snapBtn) {
    el.snapBtn.addEventListener("click", takeSnapshot);
  }
  if (el.dlSnapBtn) {
    el.dlSnapBtn.addEventListener("click", () => triggerBtnDownload(el.dlSnapBtn));
  }
  if (el.recBtn) {
    el.recBtn.addEventListener("click", toggleRecordClip);
  }
  if (el.dlClipBtn) {
    el.dlClipBtn.addEventListener("click", () => triggerBtnDownload(el.dlClipBtn));
  }
  if (el.micPlayBtn) {
    el.micPlayBtn.addEventListener("click", runMicPlaybackLoop);
  }
  if (el.speakerBtn) {
    el.speakerBtn.addEventListener("click", playSpeakerChime);
  }
  if (el.probeResBtn) {
    el.probeResBtn.addEventListener("click", probeResolutions);
  }
  if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === "function") {
    navigator.mediaDevices.addEventListener("devicechange", () => {
      if (state.stream || state.audioOnlyStream) refreshDevices();
    });
  }

  window.addEventListener("beforeunload", () => {
    stopAllStreams(true);
    if (state.snapUrl) URL.revokeObjectURL(state.snapUrl);
    if (state.clipUrl) URL.revokeObjectURL(state.clipUrl);
  });

  // Expose clean engine API for camera-modes.js
  window.CameraEngine = {
    startCamera,
    stopAllStreams,
    probeResolutions,
    playSpeakerChime,
    setActiveMode(mode) {
      state.activeMode = mode;
      if (mode === "zoomprep") {
        state.gridVisible = true;
        applyGridVisibility();
      }
    },
    setMirrored(flag) {
      state.mirrored = Boolean(flag);
      applyVideoTransforms();
    },
    getState() {
      return { ...state };
    }
  };

  // Initial safe state (Pre-permission gate active, zero auto getUserMedia)
  applyVideoTransforms();
  applyGridVisibility();
  setDownloadButtonState(el.dlSnapBtn, "", "");
  setDownloadButtonState(el.dlClipBtn, "", "");
  updateControlsEnabled();
})();
