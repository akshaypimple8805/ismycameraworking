(() => {
  "use strict";

  const studio = document.getElementById("cameraStudio");
  if (!studio) return;

  const cfg = window.CAMERA_CONFIG || {};
  const tabs = Array.from(studio.querySelectorAll("button.mode-tab[data-mode]"));
  const modePanels = Array.from(studio.querySelectorAll("[data-panel], [data-modes]"));
  const osSelect = document.getElementById("osSelect");
  const appSelect = document.getElementById("appSelect");
  const osFixOutput = document.getElementById("osFixOutput");

  let activeMode = cfg.defaultMode || studio.dataset.defaultMode || "diagnostics";
  let lastErrorCode = "";

  const OS_STEPS = {
    windows11: {
      label: "Windows 11 / 10",
      steps: [
        "Open Settings > Privacy & security > Camera and turn ON both Camera access and Let desktop apps access your camera.",
        "Check your keyboard function lock or physical camera shutter slider above the laptop screen (common on Lenovo, HP, and Dell).",
        "If another app holds the sensor, open Task Manager and close background Zoom, Microsoft Teams, Discord, or OBS processes.",
        "In Device Manager > Cameras, right-click your webcam and choose Update driver or Disable then Enable device."
      ]
    },
    macos: {
      label: "macOS (MacBook / iMac)",
      steps: [
        "Open System Settings > Privacy & Security > Camera and verify your browser (Chrome, Safari, Firefox, Edge) is toggled ON.",
        "Quit FaceTime, Photo Booth, Zoom, or Continuity Camera sessions so macOS releases the FaceTime HD Camera stream.",
        "In Safari, open Settings > Websites > Camera and change this site or Ask to Allow.",
        "If the green camera LED stays off, test a cold restart or check Screen Time > Content & Privacy Restrictions."
      ]
    },
    chromebook: {
      label: "Chromebook (ChromeOS)",
      steps: [
        "Click the system clock tray > Settings > Privacy and security > Camera access and confirm camera access is enabled.",
        "Check if your school or work Chromebook administrator restricts external sites or specific camera permissions.",
        "Click the padlock or site-settings icon in Chrome's address bar and set Camera and Microphone to Allow, then reload.",
        "Close Android camera apps or Linux containers that may hold exclusive access to the built-in webcam."
      ]
    },
    mobile: {
      label: "iPhone / Android Phone",
      steps: [
        "On iPhone (iOS Safari), open Settings > Safari > Camera and select Ask or Allow; ensure Screen Time does not block camera access.",
        "On Android Chrome, tap the lock/tune icon beside the URL > Permissions > Camera & Microphone > Allow.",
        "Switch out of in-app browsers (Instagram, Facebook, Gmail) and open the page directly in Safari or Chrome.",
        "Close background video apps and switch between Front and Rear lenses in the Camera selector dropdown."
      ]
    }
  };

  const APP_TIPS = {
    zoom: {
      label: "Zoom",
      tip: "In Zoom > Settings > Video, select your verified camera, turn OFF 'Mirror my video' only if text looks flipped to you (callers always see natural unmirrored video), and enable Adjust for low light."
    },
    meet: {
      label: "Google Meet",
      tip: "In Google Meet > More options (three dots) > Settings > Video, pick your confirmed HD camera and check Send resolution (720p) before joining."
    },
    teams: {
      label: "Microsoft Teams",
      tip: "In Teams > Settings > Devices, select both your tested webcam and verified microphone, then click Make a test call."
    },
    discord: {
      label: "Discord",
      tip: "In Discord > User Settings > Voice & Video, scroll to Video Settings, choose your camera, and click Test Video (turn off Hardware Acceleration if green frames appear)."
    },
    browser: {
      label: "Browser / Web App",
      tip: "Click the site-settings icon to the left of the HTTPS URL, set Camera and Microphone to Allow, and reload the tab."
    }
  };

  const ERROR_SOLUTIONS = {
    NotAllowedError: "Detected Error: Permission Blocked (NotAllowedError). Click the lock/tune icon next to the URL, change Camera and Microphone from Block to Allow, then click Start Camera again.",
    PermissionDeniedError: "Detected Error: Permission Denied. Allow browser access in the address bar popup and OS privacy settings.",
    NotFoundError: "Detected Error: No Camera Found (NotFoundError). Reconnect USB webcams, check laptop Fn camera keys, or turn on camera hardware in OS settings.",
    DevicesNotFoundError: "Detected Error: No Camera Hardware Detected. Check USB ports or OS device manager.",
    NotReadableError: "Detected Error: Camera Already In Use (NotReadableError). Close Zoom, Teams, Discord, OBS Virtual Camera, or another tab locking the lens.",
    TrackStartError: "Detected Error: Hardware Lock (TrackStartError). Quit competing video apps and retry.",
    DarkFrame: "Detected Warning: Black or Dark Frame (<18 brightness). Open your lens privacy shutter, remove tape, or switch away from a virtual camera device."
  };

  function detectDefaultOs() {
    if (cfg.defaultOs && OS_STEPS[cfg.defaultOs]) return cfg.defaultOs;
    const ua = navigator.userAgent || "";
    if (/CrOS/i.test(ua)) return "chromebook";
    if (/iPhone|iPad|iPod|Android/i.test(ua)) return "mobile";
    if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
    return "windows11";
  }

  function renderTroubleshooter() {
    if (!osFixOutput) return;
    const osKey = osSelect && OS_STEPS[osSelect.value] ? osSelect.value : detectDefaultOs();
    const appKey = appSelect && APP_TIPS[appSelect.value] ? appSelect.value : "zoom";
    const osInfo = OS_STEPS[osKey];
    const appInfo = APP_TIPS[appKey];

    osFixOutput.innerHTML = "";

    if (lastErrorCode && ERROR_SOLUTIONS[lastErrorCode]) {
      const alertP = document.createElement("p");
      alertP.className = "aeo-capsule";
      alertP.textContent = ERROR_SOLUTIONS[lastErrorCode];
      osFixOutput.appendChild(alertP);
    }

    const heading = document.createElement("h4");
    heading.textContent = `${osInfo.label} + ${appInfo.label} Checklist`;
    osFixOutput.appendChild(heading);

    const ol = document.createElement("ol");
    osInfo.steps.forEach((step) => {
      const li = document.createElement("li");
      li.textContent = step;
      ol.appendChild(li);
    });
    const appLi = document.createElement("li");
    appLi.textContent = `${appInfo.label} setting: ${appInfo.tip}`;
    ol.appendChild(appLi);
    osFixOutput.appendChild(ol);
  }

  function activateMode(mode) {
    activeMode = mode || "diagnostics";

    tabs.forEach((btn) => {
      const isMatch = btn.dataset.mode === activeMode;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });

    modePanels.forEach((panel) => {
      const single = panel.dataset.panel;
      const multi = panel.dataset.modes ? panel.dataset.modes.split(/\s+/).filter(Boolean) : [];
      const visible = single ? single === activeMode : multi.includes(activeMode);
      panel.toggleAttribute("hidden", !visible);
    });

    if (window.CameraEngine && typeof window.CameraEngine.setActiveMode === "function") {
      window.CameraEngine.setActiveMode(activeMode);
    }
  }

  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      activateMode(btn.dataset.mode || "diagnostics");
    });
  });

  if (osSelect) {
    if (!osSelect.value || !OS_STEPS[osSelect.value]) {
      osSelect.value = detectDefaultOs();
    }
    osSelect.addEventListener("change", renderTroubleshooter);
  }
  if (appSelect) {
    if (cfg.defaultApp && APP_TIPS[cfg.defaultApp]) {
      appSelect.value = cfg.defaultApp;
    }
    appSelect.addEventListener("change", renderTroubleshooter);
  }

  window.addEventListener("camera:diagnostic", (ev) => {
    const detail = ev && ev.detail ? ev.detail : {};
    lastErrorCode = detail.errorCode || "";
    renderTroubleshooter();
  });

  activateMode(activeMode);
  renderTroubleshooter();
})();
