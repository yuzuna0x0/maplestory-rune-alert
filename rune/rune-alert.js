// 직접 선택한 알림음을 초기화할 때 사용할 기본 파일
const DEFAULT_AUDIO_SRC = document.getElementById("alertAudio").src;

const video = document.getElementById("video");
const stageWrap = document.getElementById("stageWrap");
const videoScroll = stageWrap.parentElement;
const selBox = document.getElementById("selBox");
const statusBox = document.getElementById("statusBox");
const statusText = document.getElementById("statusText");
const regionInfo = document.getElementById("regionInfo");
const REGION_INFO_DEFAULT_TEXT = regionInfo.textContent;
const liveCountInfo = document.getElementById("liveCountInfo");
const colorPicker = document.getElementById("colorPicker");
const eyedropBtn = document.getElementById("eyedropBtn");
const popupBtn = document.getElementById("popupBtn");
const rgbSwatch = document.getElementById("rgbSwatch");
const rgbText = document.getElementById("rgbText");
const intervalInput = document.getElementById("intervalInput");
const fontRange = document.getElementById("fontRange");
const fontSizeText = document.getElementById("fontSizeText");
const sizeControl = fontRange.closest(".status-size");
const sizeHome = sizeControl.parentElement;
const captureBar = document.querySelector(".stage .panel-head");
const audioFileInput = document.getElementById("audioFile");
const audioSourceInfo = document.getElementById("audioSourceInfo");
const audioStatus = document.getElementById("audioStatus");
const resetAudioBtn = document.getElementById("resetAudioBtn");
const testSoundBtn = document.getElementById("testSoundBtn");
const repeatInput = document.getElementById("repeatInput");
const volumeRange = document.getElementById("volumeRange");
const volumeText = document.getElementById("volumeText");
const alertAudio = document.getElementById("alertAudio");
const scanCanvas = document.getElementById("scanCanvas");
const scanCtx = scanCanvas.getContext("2d", { willReadFrequently: true });
const previewCanvas = document.getElementById("previewCanvas");
const previewCtx = previewCanvas.getContext("2d");
const highlightPixels = document.getElementById("highlightPixels");
const tutorialBtn = document.getElementById("tutorialBtn");
let previewFrame = null;

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
let stream = null;
let pendingShare = null;
let checkCaptureSize = null;
let timerId = null;
let blinkTimerId = null;
let blinkWhite = false;
let eyedropMode = false;
let dragging = false;
let dragStart = { x: 0, y: 0 };
let normRegion = null;
let useDefaultRegion = true;
let targetRgb = [212, 109, 240];
let prevFound = false;
let playbackSource = null; // "rune" 또는 "preview"
let remainingRepeats = 0;
let audioObjectUrl = null;
let audioRevision = 0;
let popupWin = null;
let popupLabel = null;
let currentFound = false;

// 감지가 이 횟수만큼 연속으로 끊겨야 "룬 없음"으로 바꿈 (1이면 즉시 반영)
const MISS_TOLERANCE = 2;
let missCount = 0;
let foundSinceTs = null; // 현재 룬이 처음 감지된 시각(ms)
let nextRuneAt = null; // 다음 룬 예정 시각(ms)
let popupSub = null;
const subText = document.getElementById("subText");
let lastAlertAt = null;

const remindSecInput = document.getElementById("remindSecInput");

// 백그라운드 탭에서도 타이머가 늦어지지 않도록 Web Worker로 틱을 발생시킴
let tickWorker = null;
let workerFailed = false;
const mapCanvas = document.createElement("canvas");
const mapCtx = mapCanvas.getContext("2d", { willReadFrequently: true });
let mapBox = null;
let mapWidth = 0, mapHeight = 0, mapCheckAt = 0, mapTimer = null;
let mapLostAt = null;
const mapWatch = MapFinder.createTitleWatch();

// AI and pixel detection share the original preview, timer and alert lifecycle.
let aiMode = true;
let aiReady = false;
let aiResult = null;
let aiHits = 0;
let aiAnchor = null;
let lastFrameTime = null;
const modeIntervals = { ai: 250, color: 1000 };
const aiHint = document.getElementById("aiHint");
const aiHitsInput = byId("aiHitsInput");
const aiScoreInput = byId("aiScoreInput");
let aiMinScore = Number(aiScoreInput.defaultValue);

function resetAiHits() {
  aiAnchor = null;
  aiHits = 0;
  lastFrameTime = null;
}

function displayMode() {
  const mode = aiMode ? "ai" : "color";
  byId("panel0").dataset.mode = mode;
  byId("aiMode").setAttribute("aria-pressed", String(aiMode));
  byId("colorMode").setAttribute("aria-pressed", String(!aiMode));
  for (const el of document.querySelectorAll("#panel0 [data-ai]")) el.hidden = !aiMode;
  for (const el of document.querySelectorAll("#panel0 [data-pixel]")) el.hidden = aiMode;
  eyedropBtn.hidden = aiMode;
  byId("colorHint").hidden = aiMode;
  aiHint.hidden = !aiMode;
  byId("highlightLabel").textContent = aiMode ? "룬 위치 표시" : "감지 픽셀 표시";
  byId("metricLabel").textContent = aiMode ? "룬 일치도" : "일치";
  previewCanvas.classList.toggle("ai", aiMode);
  previewCanvas.setAttribute("aria-label", aiMode ? "룬 감지 영역 미리보기" : "선택한 영역에서 감지할 색상 선택");
  intervalInput.value = modeIntervals[mode];
  for (const button of document.querySelectorAll('[data-input="intervalInput"]')) {
    button.dataset.step = Math.sign(Number(button.dataset.step)) * (aiMode ? 50 : 100);
  }
}

function selectDetector(useAi) {
  if (aiMode === useAi || (useAi && !aiReady)) return;
  setEyedropper(false);
  aiMode = useAi;
  displayMode();
  clearRegionResult();
  restartTimer();
  if (!byId("aiMode").disabled) saveSettings();
  scanFrame();
}

function formatModelVersion(version) {
  const digits = String(version).padStart(3, "0");
  return "v" + digits.slice(0, -2) + "." + digits.slice(-2);
}

async function prepareDetector() {
  try {
    await RuneNet.prepare();
    byId("modelVersion").textContent = formatModelVersion(RuneModel.version);
    aiReady = true;
  } catch (err) {
    console.warn("AI 모델 로드 실패", err);
    byId("modelError").hidden = false;
    byId("aiMode").disabled = true;
    selectDetector(false);
    return;
  }
  if (aiMode && stream) scanFrame();
}

function evaluateRune(frame) {
  const threshold = aiMinScore / 100;
  aiResult = RuneNet.inspect(frame, threshold);
  const { box, accepted } = aiResult;
  // Show whole points without rounding a below-threshold score up to the cutoff.
  liveCountInfo.textContent = box ? Math.floor(box.score * 100) + "점" : "—";
  liveCountInfo.classList.toggle("accepted", accepted);
  if (!accepted) {
    aiHits = 0;
    aiHint.textContent = !box ? "후보 없음" : box.score < threshold ? "기준 미만" : "다른 표식";
  }
}

function inspectRune(frame) {
  evaluateRune(frame);
  const { box, accepted } = aiResult;
  if (!accepted) return false;
  if (aiAnchor && Math.hypot(box.x - aiAnchor.x, box.y - aiAnchor.y) > Math.max(6, box.size)) {
    aiHits = 0;
    if (prevFound) clearDetection();
  }
  aiAnchor = box;
  const required = readNumber(aiHitsInput);
  aiHits = Math.min(required, aiHits + 1);
  aiHint.textContent = (aiHits === required ? "룬 확인 " : "연속 감지 ") + aiHits + " / " + required + "회";
  return aiHits === required;
}


function syncRegionMode() {
  const auto = Boolean(stream && useDefaultRegion);
  const button = byId("defaultRegionBtn");
  byId("autoRegionLabel").textContent = auto ? "자동인식중" : "자동 인식";
  button.classList.toggle("active", auto);
  button.title = auto ? "미니맵 다시 찾기" : "미니맵 자동 인식 시작";
  byId("stageHint").textContent = eyedropMode ? "원하는 색을 클릭하세요." :
    useDefaultRegion ? "드래그하면 직접 지정으로 전환돼요." : "드래그하면 감지 영역을 다시 지정해요.";
}

function positionRegion() {
  if (stream && video.videoWidth && video.videoHeight && !dragging) showRegion();
}

function clearMapTracking() {
  mapWatch.reset();
  clearTimeout(mapTimer);
  mapTimer = mapLostAt = mapBox = null;
  mapWidth = mapHeight = mapCheckAt = 0;
  if (useDefaultRegion) normRegion = null;
}

function clearRegionResult() {
  clearPreview();
  clearDetection();
}

function clearDetection() {
  // Losing a map or changing regions is not evidence that a rune was used.
  if (playbackSource === "rune") stopPlayback();
  currentFound = prevFound = false;
  foundSinceTs = lastAlertAt = null;
  missCount = 0;
  stopBlinkLoop();
}

function readMapPixels(src, x, y, w, h, width = w, height = h) {
  if (mapCanvas.width !== width) mapCanvas.width = width;
  if (mapCanvas.height !== height) mapCanvas.height = height;
  mapCtx.drawImage(src, x, y, w, h, 0, 0, width, height);
  const pixels = mapCtx.getImageData(0, 0, width, height);
  mapCtx.clearRect(0, 0, width, height);
  return pixels;
}

function findMap(src, width, height) {
  const scale = Math.min(1, 2200 / width, 1500 / height);
  if (mapBox) {
    const { x, y, w, h } = mapBox;
    const pad = Math.ceil(6 / scale);
    // Include the header only in the periodic position check.
    const left = Math.max(0, x - pad - 3), top = Math.max(0, y - MapFinder.headerMargin(w));
    const right = Math.min(width, x + w + pad + 3), bottom = Math.min(height, y + h + pad + 3);
    const nearby = readMapPixels(src, left, top, right - left, bottom - top);
    if (MapFinder.matches(nearby, { x: x - left, y: y - top, w, h }, pad)) return mapWatch.confirm(mapBox);
  }
  const reduced = readMapPixels(src, 0, 0, width, height,
    Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const b = mapWatch.confirm(MapFinder.find(reduced), src.timestamp ?? src.currentTime);
  if (!b) return null;
  const x = Math.round(b.x / scale), y = Math.round(b.y / scale);
  return { x, y, scale: b.scale / scale, w: Math.min(width - x, Math.round(b.w / scale)),
    h: Math.min(height - y, Math.round(b.h / scale)) };
}

// Keep map searches independent of the user's pixel scan interval. The scan
// worker also checks the deadline when background timers are throttled.
function refreshMap(src, width, height) {
  const ready = updateMap(src, width, height);
  if (mapTimer === null) {
    const deadline = mapBox ? Math.min(mapCheckAt, mapWatch.nextAt) : mapCheckAt;
    mapTimer = setTimeout(checkMapPosition, Math.max(1, Math.ceil(deadline - performance.now())));
  }
  return ready;
}

function updateMap(src, width, height) {
  const now = performance.now();
  if (width !== mapWidth || height !== mapHeight) {
    if (mapBox) clearRegionResult();
    clearMapTracking();
    mapWidth = width;
    mapHeight = height;
  }
  if (mapWatch.changed(src, mapBox, now)) {
    // Bypass the old rectangle even when its rails still fit the new map.
    mapBox = normRegion = null;
    mapLostAt = null;
    mapCheckAt = 0;
    selBox.style.display = "none";
    clearRegionResult();
  }
  if (now < mapCheckAt) return mapLostAt === null && !!mapBox;
  const box = findMap(src, width, height);
  mapCheckAt = now + (box ? 5000 : mapWatch.confirming ? 250 : 750);
  if (!box) {
    mapLostAt ??= now;
    if (mapBox && now - mapLostAt < 1750) {
      resetAiHits();
      if (aiMode) {
        aiHint.textContent = "감지 일시 정지";
        liveCountInfo.textContent = "—";
        liveCountInfo.classList.remove("accepted");
      }
      regionInfo.textContent = "미니맵 재확인 중 · 감지 일시 정지";
      return false;
    }
    mapBox = normRegion = null;
    selBox.style.display = "none";
    regionInfo.textContent = mapWatch.confirming ? "미니맵 위치를 확인하고 있어요." :
      "미니맵을 찾고 있어요. 미니맵 안쪽을 직접 드래그해도 돼요.";
    clearRegionResult();
    return false;
  }
  mapLostAt = null;
  if (box !== mapBox) {
    if (mapBox && ["x", "y", "w", "h"].some(k => Math.abs(box[k] - mapBox[k]) > 8)) clearRegionResult();
    mapWatch.bind(src, box, now);
  }
  mapBox = box;
  normRegion = { x: box.x / width, y: box.y / height, w: box.w / width, h: box.h / height };
  regionInfo.textContent = box.w + " × " + box.h + " px";
  showRegion();
  return true;
}

function checkMapPosition() {
  mapTimer = null;
  if (!stream || !useDefaultRegion) return;
  const w = latestFrame ? latestFrame.displayWidth : video.videoWidth;
  const h = latestFrame ? latestFrame.displayHeight : video.videoHeight;
  if (dragging || !w || !h || (!latestFrame && video.readyState < 2)) {
    mapTimer = setTimeout(checkMapPosition, 250);
    return;
  }
  const old = mapBox;
  if (refreshMap(latestFrame || video, w, h) && old !== mapBox) scanFrame();
}

function resetRegion() {
  useDefaultRegion = true;
  clearMapTracking();
  dragging = false;
  videoScroll.scrollLeft = 0;
  selBox.style.display = "none";
  regionInfo.textContent = REGION_INFO_DEFAULT_TEXT;
  syncRegionMode();
  clearRegionResult();
}

document.getElementById("defaultRegionBtn").addEventListener("click", () => {
  resetRegion();
  setEyedropper(false);
  saveSettings();
  scanFrame();
});

// normRegion(비율)을 현재 비디오 표시 크기에 맞춰 선택 박스로 표시
function showRegion() {
  if (!normRegion) {
    selBox.style.display = "none";
    return;
  }
  const rect = video.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const x = normRegion.x * rect.width;
  const y = normRegion.y * rect.height;
  const w = normRegion.w * rect.width;
  const h = normRegion.h * rect.height;
  selBox.style.left = `${x}px`;
  selBox.style.top = `${y}px`;
  selBox.style.width = `${w}px`;
  selBox.style.height = `${h}px`;
  selBox.style.display = "block";
  if (!useDefaultRegion) {
    regionInfo.textContent = "직접 지정 · " + Math.max(1, Math.floor(normRegion.w * video.videoWidth)) +
      " × " + Math.max(1, Math.floor(normRegion.h * video.videoHeight)) + " px";
  }
}

function startBlinkLoop() {
  if (blinkTimerId) return;
  blinkWhite = true;
  syncStatusDisplay();
  blinkTimerId = setInterval(() => {
    if (!currentFound) {
      stopBlinkLoop();
      return;
    }
    blinkWhite = !blinkWhite;
    syncStatusDisplay();
  }, 1000);
}

function stopBlinkLoop() {
  if (blinkTimerId) {
    clearInterval(blinkTimerId);
    blinkTimerId = null;
  }
  blinkWhite = false;
  syncStatusDisplay();
}

function syncStatusDisplay() {
  const text = currentFound
    ? "룬 감지!"
    : stream
      ? (useDefaultRegion && !mapBox ? "미니맵 찾는 중" : "룬 없음")
      : pendingShare
        ? "창 선택 중"
        : "감지 대기 중";
  const fontSize = fontRange.value + "px";
  fontSizeText.textContent = fontSize;
  statusText.style.setProperty("--status-size", fontSize);
  if (stream && sizeControl.parentElement !== captureBar) {
    captureBar.insertBefore(sizeControl, eyedropBtn);
  } else if (!stream && sizeControl.parentElement !== sizeHome) {
    sizeHome.append(sizeControl);
  }
  if (statusText.textContent !== text) statusText.textContent = text;
  statusBox.classList.toggle("found", currentFound);
  document.body.classList.toggle("found", currentFound);
  document.body.classList.toggle("pulse", currentFound && blinkWhite);
  document.body.classList.toggle("sharing", Boolean(stream));
  document.body.classList.toggle("pending", Boolean(pendingShare));
  const detail = document.getElementById("statusHint");
  detail.textContent = currentFound
    ? "선택한 영역에서 룬을 찾았어요."
    : stream
      ? "미니맵 위치를 직접 지정하려면 공유 화면을 드래그하세요."
      : pendingShare
        ? "브라우저에서 메이플스토리 창을 선택해 주세요."
        : "메이플스토리 창을 공유하면 룬이 나타날 때 알려드려요.";
  updateSubText();
  if (popupWin && !popupWin.closed && popupLabel) {
    popupLabel.textContent = text;
    popupLabel.style.color = currentFound ? "#ff897e" : "#fafafa";
    const fitWidth = stream ? "26vw" : "15vw";
    popupLabel.style.fontSize = "min(" + fontSize + ", " + fitWidth + ", 50vh)";
    popupWin.document.body.style.backgroundColor =
      currentFound && blinkWhite && !matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "#511f32"
        : "#14151d";
  }
}

function openOrFocusPopup() {
  if (popupWin && !popupWin.closed) {
    popupWin.focus();
    return;
  }

  popupWin = window.open(
    "",
    "RuneStatusPopup",
    "width=420,height=220,left=100,top=100,resizable=yes,scrollbars=no,toolbar=no,menubar=no,location=no,status=no",
  );

  if (!popupWin) {
    alert("브라우저 팝업 차단이 걸려 있어요. 팝업을 허용한 뒤 다시 눌러 주세요.");
    return;
  }

  popupWin.document.open();
  popupWin.document.write(`
        <!DOCTYPE html>
        <html lang="ko">
        <head>
          <meta charset="UTF-8" />
          <title>룬 상태</title>
          <style>
            html, body {
              margin: 0;
              padding: 0;
              width: 100%;
              height: 100%;
              background: #141414;
              display: flex;
              align-items: center;
              justify-content: center;
              flex-direction: column;
              font-family: "Malgun Gothic", sans-serif;
              overflow: hidden;
              transition: background-color 0.08s linear;
            }
            #popSub {
              margin-top: min(8px, 5vh);
              font-size: min(20px, 8vw, 18vh);
              line-height: 1.25;
              font-weight: 600;
              color: #8f8ba6;
              user-select: none;
              white-space: nowrap;
            }
            #popStatus {
              font-weight: bold;
              user-select: none;
              line-height: 1.15;
              white-space: nowrap;
            }
          </style>
        </head>
        <body>
          <div id="popStatus">룬 없음</div>
          <div id="popSub"></div>
        </body>
        </html>
      `);
  popupWin.document.close();
  popupLabel = popupWin.document.getElementById("popStatus");
  popupSub = popupWin.document.getElementById("popSub");
  syncStatusDisplay();
}

popupBtn.addEventListener("click", openOrFocusPopup);
statusBox.addEventListener("click", openOrFocusPopup);

function applyVolume() {
  const vol = readNumber(volumeRange) / 100;
  alertAudio.volume = vol;
  volumeText.textContent = `${Math.round(vol * 100)}%`;
}
applyVolume();

volumeRange.addEventListener("input", applyVolume);

// 알림음은 설정값과 별도로 한 개만 보관한다. 쓰기는 트랜잭션이 끝나야 성공이다.
function withAudioStore(mode, operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("maplestory-rune-alert", 1);
    let blocked = false;
    open.onupgradeneeded = () => open.result.createObjectStore("sounds");
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      blocked = true;
      reject(new Error("알림음 저장소를 열 수 없습니다."));
    };
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (blocked) return;
        const tx = db.transaction("sounds", mode);
        const request = operation(tx.objectStore("sounds"));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

function showAudioStatus(text, warning = false) {
  audioStatus.textContent = text;
  audioStatus.classList.toggle("warn", warning);
}

function useAudio(url = null, name = "기본 알림음") {
  stopPlayback();
  if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
  audioObjectUrl = url;
  alertAudio.src = url || DEFAULT_AUDIO_SRC;
  alertAudio.load();
  audioSourceInfo.textContent = name;
  audioSourceInfo.title = name;
  resetAudioBtn.hidden = !url;
}

// 재생 가능한지 확인하는 동안 기존 알림음은 계속 사용할 수 있다.
function checkSound(url) {
  return new Promise((resolve, reject) => {
    const probe = new Audio();
    const timeout = setTimeout(() => finish(false), 10000);
    function finish(valid) {
      clearTimeout(timeout);
      probe.onloadeddata = probe.onerror = null;
      probe.removeAttribute("src");
      probe.load();
      if (valid) resolve();
      else reject(new Error("재생할 수 없는 알림음입니다."));
    }
    probe.onloadeddata = () => finish(true);
    probe.onerror = () => finish(false);
    probe.preload = "auto";
    probe.src = url;
  });
}

async function loadSound(file, revision, restoring = false) {
  let url;
  try {
    if (!restoring) {
      // 일부 브라우저는 File을 저장해도 원본을 참조하므로 먼저 독립된 사본을 만든다.
      const copy = await new Response(file.stream()).blob();
      if (revision !== audioRevision) return;
      file = new File([copy], file.name, { type: file.type, lastModified: file.lastModified });
    }
    url = URL.createObjectURL(file);
    await checkSound(url);
    // 복원이나 파일 검사가 늦게 끝나도 이후 선택이나 초기화를 덮어쓰지 않는다.
    if (revision !== audioRevision) return;
    useAudio(url, file.name);
  } catch {
    if (revision !== audioRevision) return;
    if (restoring) resetAudioBtn.hidden = false;
    showAudioStatus(
      restoring
        ? "저장한 파일을 재생할 수 없어 기본음을 사용해요."
        : "재생할 수 없는 파일이에요. 다른 파일을 선택해 주세요.",
      true,
    );
    return;
  } finally {
    if (url && url !== audioObjectUrl) URL.revokeObjectURL(url);
  }

  if (!restoring) {
    showAudioStatus("알림음 저장 중…");
    try {
      await withAudioStore("readwrite", (store) => store.put(file, "alert"));
    } catch {
      if (revision === audioRevision) showAudioStatus("저장하지 못했어요. 이번에만 이 파일을 사용해요.", true);
      return;
    }
  }
  if (revision === audioRevision) showAudioStatus("이 브라우저에 저장됨");
}

async function restoreSound() {
  const revision = audioRevision;
  try {
    const file = await withAudioStore("readonly", (store) => store.get("alert"));
    if (file && revision === audioRevision) await loadSound(file, revision, true);
  } catch {
    if (revision === audioRevision) showAudioStatus("저장소를 열 수 없어 기본음을 사용해요.", true);
  }
}

async function resetSound() {
  const revision = ++audioRevision;
  audioFileInput.value = "";
  useAudio();
  showAudioStatus("저장한 알림음 삭제 중…");
  try {
    await withAudioStore("readwrite", (store) => store.delete("alert"));
    if (revision === audioRevision) showAudioStatus("선택한 파일은 이 브라우저에만 저장돼요.");
  } catch {
    if (revision !== audioRevision) return;
    resetAudioBtn.hidden = false;
    showAudioStatus("저장한 파일을 지우지 못했어요. 다시 시도해 주세요.", true);
    notifyUser("기본음으로 전환했지만 저장한 알림음은 삭제하지 못했어요.");
  }
}

audioFileInput.addEventListener("change", () => {
  const file = audioFileInput.files[0];
  if (!file) return;
  audioFileInput.value = "";
  showAudioStatus("알림음 확인 중…");
  loadSound(file, ++audioRevision);
});
resetAudioBtn.addEventListener("click", resetSound);
alertAudio.addEventListener("error", () => {
  if (audioObjectUrl) {
    useAudio();
    resetAudioBtn.hidden = false;
    showAudioStatus("파일을 재생할 수 없어 기본음을 사용해요.", true);
  } else {
    stopPlayback();
    showAudioStatus("기본음을 불러오지 못했어요. 다른 파일을 선택해 주세요.", true);
  }
});

function stopPlayback() {
  playbackSource = null;
  remainingRepeats = 0;
  alertAudio.pause();
}

function playSequence(source, count = readNumber(repeatInput)) {
  if (!alertAudio.src) return;
  playbackSource = source;
  remainingRepeats = count;
  alertAudio.currentTime = 0;
  alertAudio.play().catch((err) => {
    if (alertAudio.paused) stopPlayback();
    if (err.name !== "AbortError") console.warn("오디오 재생 실패:", err);
  });
}

alertAudio.addEventListener("ended", () => {
  if (!playbackSource || !alertAudio.ended) return;
  if (remainingRepeats > 1) playSequence(playbackSource, remainingRepeats - 1);
  else stopPlayback();
});

testSoundBtn.addEventListener("click", () => {
  if (playbackSource) {
    stopPlayback();
    return;
  }
  if (!alertAudio.src || alertAudio.error) {
    alert("알림 소리 파일을 불러오지 못했어요. 알림 소리에서 소리 파일을 선택해 주세요.");
    return;
  }
  playSequence("preview");
});

function setTargetRgb(r, g, b) {
  targetRgb = [r, g, b];
  rgbSwatch.style.background = `rgb(${r}, ${g}, ${b})`;
  const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  colorPicker.value = hex;
  rgbText.textContent = hex.toUpperCase();
  rgbText.title = targetRgb.join(", ");
  renderPreview();
}

function getCurrentIntervalMs() {
  return readNumber(intervalInput);
}

function getTickWorker() {
  if (workerFailed) return null;
  if (tickWorker) return tickWorker;
  try {
    const src = `
          let id = null;
          onmessage = (e) => {
            if (e.data.cmd === "start") {
              clearInterval(id);
              id = setInterval(() => postMessage("tick"), e.data.ms);
            } else if (e.data.cmd === "stop") {
              clearInterval(id);
              id = null;
            }
          };
        `;
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    tickWorker = new Worker(url);
    tickWorker.onmessage = () => scanFrame();
    tickWorker.onerror = () => {
      console.warn("Worker 타이머 실패, setInterval로 대체합니다.");
      workerFailed = true;
      tickWorker = null;
      restartTimer();
    };
  } catch (err) {
    console.warn("Worker 생성 실패, setInterval로 대체합니다.", err);
    workerFailed = true;
    tickWorker = null;
  }
  return tickWorker;
}

function stopTimer() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
  if (tickWorker) {
    tickWorker.postMessage({ cmd: "stop" });
  }
}

function restartTimer() {
  stopTimer();
  const ms = getCurrentIntervalMs();
  if (!stream) return;
  const w = getTickWorker();
  if (w) {
    w.postMessage({ cmd: "start", ms });
  } else {
    timerId = setInterval(scanFrame, ms);
  }
}

// ===== 백그라운드 탭에서도 프레임을 받기 위한 트랙 프로세서 =====
// <video> 요소는 탭이 가려지면 프레임 갱신이 멈출 수 있어서, 트랙에서 직접 프레임을 읽음
let frameReader = null;
let latestFrame = null;

function stopFrameReader() {
  if (frameReader) {
    try {
      frameReader.cancel();
    } catch (e) {}
    frameReader = null;
  }
  if (latestFrame) {
    try {
      latestFrame.close();
    } catch (e) {}
    latestFrame = null;
  }
}

function startFrameReader(track) {
  stopFrameReader();
  if (typeof MediaStreamTrackProcessor === "undefined") return false;
  let reader;
  try {
    reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  } catch (e) {
    console.warn("프레임 리더 생성 실패:", e);
    return false;
  }
  frameReader = reader;
  (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (reader !== frameReader) {
          value.close();
          break;
        }
        if (latestFrame) latestFrame.close();
        latestFrame = value;
      }
    } catch (e) {
      /* 스트림 종료 */
    }
  })();
  return true;
}

function getCycleMs() {
  return readNumber(document.getElementById("cycleMinInput")) * 60000;
}

function fmtMs(ms) {
  const t = Math.floor(Math.max(0, ms) / 1000);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

// 감지 후 시간 / 다음 룬 카운트다운 표시 (메인 + 팝업)
function updateSubText() {
  const now = Date.now();
  const timeLeft = nextRuneAt ? nextRuneAt - now : getCycleMs();
  const timeText = (timeLeft < 0 ? "+" : "") + fmtMs(Math.abs(timeLeft));
  let text = "";
  if (currentFound && foundSinceTs) {
    text = `감지 후 ${fmtMs(now - foundSinceTs)}`;
  } else if (nextRuneAt) {
    text = (timeLeft < 0 ? "예정 시간 경과 " : "다음 룬까지 ") + timeText;
  }
  const clock = document.getElementById("timerDisplay");
  if (clock.textContent !== timeText) clock.textContent = timeText;
  document.getElementById("cycleClearBtn").disabled = !nextRuneAt;
  const startLabel = document.querySelector("#cycleStartBtn span");
  const timerAction = nextRuneAt ? "다시 시작" : "시작";
  if (startLabel.textContent !== timerAction) startLabel.textContent = timerAction;
  document.body.classList.toggle("counting", !!nextRuneAt);
  if (subText.textContent !== text) subText.textContent = text;

  if (popupWin && !popupWin.closed && popupSub) {
    popupSub.textContent = text;
    popupSub.style.color = "#ccd1e3";
  }
}

function setShareState(message) {
  const el = document.getElementById("shareState");
  el.classList.toggle("on", !!stream);
  el.querySelector("b").textContent = message;
  startBtn.disabled = !!stream || !!pendingShare;
  tutorialBtn.disabled = startBtn.disabled;
  stopBtn.disabled = !stream && (!pendingShare || pendingShare.cancelled);
  stopBtn.querySelector("span").textContent = stream ? "공유 중지" : "선택 취소";
  eyedropBtn.disabled = !stream;
  el.hidden = ["공유 중지됨", "화면 공유 중", "공유할 화면을 선택해 주세요"].includes(message);
  syncStatusDisplay();
}

function stopSharing() {
  if (pendingShare && !stream) {
    pendingShare.cancelled = true;
    setShareState("공유 취소 중 · 브라우저 선택창을 닫아 주세요");
    return;
  }
  stopTimer();
  checkCaptureSize = null;
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  stopFrameReader();
  video.onloadedmetadata = video.onloadeddata = null;
  video.srcObject = null;
  clearMapTracking();
  mapCanvas.width = mapCanvas.height = 1;
  regionInfo.textContent = useDefaultRegion ? REGION_INFO_DEFAULT_TEXT : "직접 지정 · 저장된 영역 (공유 시작 시 적용)";
  setEyedropper(false);
  dragging = false;
  selBox.style.display = "none";
  clearPreview();
  setShareState("공유 중지됨");
  stopPlayback();
  prevFound = false;
  currentFound = false;
  missCount = 0;
  lastAlertAt = null;
  foundSinceTs = null;
  stopBlinkLoop();
}

colorPicker.addEventListener("input", (e) => {
  const hex = e.target.value.replace("#", "");
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  setTargetRgb(r, g, b);
  saveSettings();
});

eyedropBtn.addEventListener("click", () => {
  setEyedropper(!eyedropMode);
});

intervalInput.addEventListener("input", () => {
  modeIntervals[aiMode ? "ai" : "color"] = readNumber(intervalInput);
  restartTimer();
});
fontRange.addEventListener("input", syncStatusDisplay);

// 미리보기 크기는 CSS로만 제한하고 공유 영상은 원본 해상도를 우선한다.
const CAPTURE_VIDEO = {
  resizeMode: { ideal: "none" },
  frameRate: { ideal: 30, max: 60 },
};

function createCaptureSizeCheck(track) {
  if (!track.getCapabilities || !track.applyConstraints) return null;
  let nextCheck = 0;
  let lastRequest = "";
  let tabPixelRatio = null;
  let pending = false;

  // 공유 창을 키워도 수신 영상 크기가 그대로이면 video의 resize 이벤트가 오지 않는다.
  return async (frameWidth, frameHeight) => {
    const now = performance.now();
    if (pending || now < nextCheck || track.readyState !== "live") return;
    nextCheck = now + 1000;
    try {
      // Chrome에서 탭을 다시 줄이면 이전 요청 크기에 맞춰 탭을 확대 렌더링할 수 있다.
      const settings = track.getSettings?.();
      if (tabPixelRatio && settings?.screenPixelRatio > tabPixelRatio) {
        tabPixelRatio = null;
        lastRequest = "";
        pending = true;
        await track.applyConstraints(CAPTURE_VIDEO);
        return;
      }
      const caps = track.getCapabilities();
      const width = caps.width?.max;
      const height = caps.height?.max;
      if (!width || !height || width < frameWidth || height < frameHeight) return;
      // 영상 인코딩 시 홀수 크기를 짝수로 맞춘 1px 차이는 무시한다.
      if (width - frameWidth <= 1 && height - frameHeight <= 1) {
        lastRequest = "";
        return;
      }
      const target = width + "x" + height;
      if (target === lastRequest) return;
      lastRequest = target;
      pending = true;
      await track.applyConstraints({ ...CAPTURE_VIDEO, width: { ideal: width }, height: { ideal: height } });
      if (settings?.displaySurface === "browser") tabPixelRatio = settings.screenPixelRatio;
    } catch (err) {
      if (!pending) nextCheck = Infinity;
      if (track.readyState === "live") console.warn("현재 공유 해상도를 유지합니다.", err);
    } finally {
      pending = false;
    }
  };
}

startBtn.addEventListener("click", async () => {
  if (pendingShare || stream) return;
  if (!navigator.mediaDevices?.getDisplayMedia) {
    setShareState("화면 공유를 지원하는 브라우저의 HTTPS 페이지에서 열어 주세요");
    return;
  }

  const request = { cancelled: false };
  pendingShare = request;
  setShareState("공유할 화면을 선택해 주세요");
  let message = "공유 중지됨";
  try {
    const captured = await navigator.mediaDevices.getDisplayMedia({
      video: CAPTURE_VIDEO,
      audio: false,
    });
    const track = captured.getVideoTracks()[0];
    if (request.cancelled || track?.readyState !== "live") {
      captured.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = captured;
    clearMapTracking();
    syncRegionMode();
    checkCaptureSize = createCaptureSizeCheck(track);
    clearPreview();
    track.addEventListener(
      "ended",
      () => {
        if (stream === captured) stopSharing();
      },
      { once: true },
    );
    const bgOk = startFrameReader(track);
    video.onloadedmetadata = () => {
      requestAnimationFrame(() => {
        if (stream !== captured) return;
        positionRegion();
        if (!useDefaultRegion) {
          videoScroll.scrollLeft = selBox.offsetLeft - 12;
        }
      });
    };
    video.onloadeddata = () => {
      if (stream !== captured) return;
      positionRegion();
      if (!useDefaultRegion || !mapBox) scanFrame();
    };
    video.srcObject = captured;
    restartTimer();
    message = bgOk ? "화면 공유 중" : "화면 공유 중 (백그라운드 스캔 불가)";
  } catch (err) {
    if (stream) stopSharing();
    if (!request.cancelled) {
      message =
        err.name === "NotAllowedError"
          ? "화면 공유가 취소되었거나 권한이 거부됐어요"
          : "화면 공유를 시작하지 못했어요";
      console.warn("화면 공유 시작 실패:", err);
    }
  } finally {
    pendingShare = null;
    setShareState(message);
  }
});

stopBtn.addEventListener("click", stopSharing);

video.addEventListener("click", (e) => {
  if (!eyedropMode || !video.videoWidth) return;
  const rect = video.getBoundingClientRect();
  const nx = (e.clientX - rect.left) / rect.width;
  const ny = (e.clientY - rect.top) / rect.height;
  const vx = Math.max(0, Math.min(video.videoWidth - 1, Math.floor(nx * video.videoWidth)));
  const vy = Math.max(0, Math.min(video.videoHeight - 1, Math.floor(ny * video.videoHeight)));

  scanCanvas.width = video.videoWidth;
  scanCanvas.height = video.videoHeight;
  scanCtx.drawImage(video, 0, 0);
  const px = scanCtx.getImageData(vx, vy, 1, 1).data;
  choosePixel(px[0], px[1], px[2]);

  setEyedropper(false);
});

// 미리보기를 클릭하면 그 픽셀의 색을 목표 색깔로 지정
previewCanvas.addEventListener("click", (e) => {
  if (aiMode) return;
  const cw = previewCanvas.width,
    ch = previewCanvas.height;
  const rect = previewCanvas.getBoundingClientRect();
  const scale = Math.min(rect.width / cw, rect.height / ch); // object-fit: contain 기준
  const offX = (rect.width - cw * scale) / 2;
  const offY = (rect.height - ch * scale) / 2;
  const x = Math.floor((e.clientX - rect.left - offX) / scale);
  const y = Math.floor((e.clientY - rect.top - offY) / scale);
  if (!previewFrame || x < 0 || y < 0 || x >= cw || y >= ch) return;
  const offset = (y * cw + x) * 4;
  const [r, g, b, a] = previewFrame.data.subarray(offset, offset + 4);
  if (a === 0) return;
  choosePixel(r, g, b);
});

function choosePixel(r, g, b) {
  setTargetRgb(r, g, b);
  saveSettings();
  refreshUI();
  notifyUser("감지 색상  " + colorPicker.value.toUpperCase());
}

function clearPreview() {
  resetAiHits();
  aiResult = previewFrame = null;
  aiHint.textContent = "후보 대기 중";
  liveCountInfo.textContent = aiMode ? "—" : "0 px";
  liveCountInfo.classList.remove("accepted");
  previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
}

// 색상 모드와 연습 화면의 픽셀 판정.
function countRunePixels(data, rgb, tol, highlighted) {
  let matched = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (
      Math.abs(data[i] - rgb[0]) <= tol &&
      Math.abs(data[i + 1] - rgb[1]) <= tol &&
      Math.abs(data[i + 2] - rgb[2]) <= tol
    ) {
      matched++;
      if (highlighted) {
        highlighted[i] = 0;
        highlighted[i + 1] = 255;
        highlighted[i + 2] = 224;
      }
    }
  }
  return matched;
}

function renderPreview() {
  if (!previewFrame) return 0;
  const { data, width, height } = previewFrame;
  if (previewCanvas.width !== width) previewCanvas.width = width;
  if (previewCanvas.height !== height) previewCanvas.height = height;
  if (aiMode) {
    previewCtx.putImageData(previewFrame, 0, 0);
    if (highlightPixels.checked && aiResult?.accepted) {
      const { x, y, size } = aiResult.box;
      const r = Math.max(9, Math.round(size * 1.15));
      previewCtx.strokeStyle = "#75ffda";
      previewCtx.lineWidth = Math.max(1, width / 320);
      previewCtx.strokeRect(x - r, y - r, r * 2, r * 2);
    }
    return;
  }
  const tol = readNumber(document.getElementById("tolInput"));
  const highlighted = highlightPixels.checked ? new ImageData(new Uint8ClampedArray(data), width, height) : null;
  const matched = countRunePixels(data, targetRgb, tol, highlighted?.data);
  previewCtx.putImageData(highlighted || previewFrame, 0, 0);
  return matched;
}

highlightPixels.addEventListener("change", () => {
  renderPreview();
  saveSettings();
});
document.getElementById("tolInput").addEventListener("input", renderPreview);

stageWrap.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  if (eyedropMode || !video.videoWidth) return;
  const rect = video.getBoundingClientRect();
  dragging = e.pointerId;
  stageWrap.setPointerCapture(e.pointerId);
  dragStart = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  selBox.style.left = `${dragStart.x}px`;
  selBox.style.top = `${dragStart.y}px`;
  selBox.style.width = "0px";
  selBox.style.height = "0px";
  selBox.style.display = "block";
});

stageWrap.addEventListener("pointermove", (e) => {
  if (dragging !== e.pointerId) return;
  const rect = video.getBoundingClientRect();
  const curX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
  const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

  const x = Math.min(dragStart.x, curX);
  const y = Math.min(dragStart.y, curY);
  const w = Math.abs(curX - dragStart.x);
  const h = Math.abs(curY - dragStart.y);

  selBox.style.left = `${x}px`;
  selBox.style.top = `${y}px`;
  selBox.style.width = `${w}px`;
  selBox.style.height = `${h}px`;
});

stageWrap.addEventListener("pointerup", (e) => {
  if (dragging !== e.pointerId) return;
  dragging = false;
  const rect = video.getBoundingClientRect();
  const curX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
  const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

  const x = Math.min(dragStart.x, curX);
  const y = Math.min(dragStart.y, curY);
  const w = Math.abs(curX - dragStart.x);
  const h = Math.abs(curY - dragStart.y);

  if (w > 4 && h > 4) {
    clearMapTracking();
    useDefaultRegion = false;
    syncRegionMode();
    clearRegionResult();
    normRegion = {
      x: x / rect.width,
      y: y / rect.height,
      w: w / rect.width,
      h: h / rect.height,
    };
    saveSettings();
    scanFrame();
  }
  showRegion();
});

stageWrap.addEventListener("pointercancel", () => {
  dragging = false;
  showRegion();
});
new ResizeObserver(positionRegion).observe(video);

function scanFrame() {
  if (!stream) return;
  updateSubText(); // 백그라운드에서도 감지 후 시간/카운트다운 갱신

  // 가능하면 트랙에서 직접 받은 최신 프레임을 사용, 아니면 <video> 사용
  const src = latestFrame || video;
  const srcW = latestFrame ? latestFrame.displayWidth : video.videoWidth;
  const srcH = latestFrame ? latestFrame.displayHeight : video.videoHeight;
  if (dragging || !srcW || !srcH || (!latestFrame && video.readyState < 2)) return;
  checkCaptureSize?.(srcW, srcH);
  if (useDefaultRegion && !refreshMap(src, srcW, srcH)) return;
  if (!normRegion) return;
  if (aiMode) {
    if (!aiReady) return;
    // A timer tick and a map refresh can refer to the very same frame.
    const time = latestFrame ? latestFrame.timestamp : video.currentTime * 1e6;
    if (time != null && time === lastFrameTime) return;
    lastFrameTime = time;
  }

  const sx = mapBox?.x ?? Math.max(0, Math.floor(normRegion.x * srcW));
  const sy = mapBox?.y ?? Math.max(0, Math.floor(normRegion.y * srcH));
  const sw = mapBox?.w ?? Math.max(1, Math.floor(normRegion.w * srcW));
  const sh = mapBox?.h ?? Math.max(1, Math.floor(normRegion.h * srcH));

  // 크기가 바뀔 때만 대입 (대입하면 캔버스가 초기화/재할당됨)
  if (scanCanvas.width !== sw) scanCanvas.width = sw;
  if (scanCanvas.height !== sh) scanCanvas.height = sh;
  scanCtx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);

  previewFrame = scanCtx.getImageData(0, 0, sw, sh);
  let rawFound;
  if (aiMode) {
    rawFound = inspectRune(previewFrame);
    renderPreview();
  } else {
    const matched = renderPreview();
    liveCountInfo.textContent = matched + " px";
    rawFound = matched >= readNumber(byId("minPxInput"));
  }
  const now = performance.now();

  // AI 모드는 실험실과 동일하게 9회 연속 누락까지 짧은 가림을 허용한다.
  if (aiMode ? aiResult.accepted : rawFound) {
    missCount = 0;
  } else if (prevFound) {
    missCount++;
  }
  if (aiMode && missCount >= 9) aiAnchor = null;
  const found = rawFound || (prevFound && missCount < (aiMode ? 9 : MISS_TOLERANCE));
  currentFound = found;

  if (found) {
    if (!prevFound) {
      foundSinceTs = Date.now();
      nextRuneAt = null;
      startBlinkLoop();
    } else {
      syncStatusDisplay();
    }

    // 첫 알림은 미리 듣기가 끝날 때까지 기다리고, 재생 중 겹치는 재알림은 건너뛴다.
    const remindSec = readNumber(remindSecInput);
    const firstReady = lastAlertAt === null && !playbackSource;
    const reminderDue = lastAlertAt !== null && remindSec > 0 && now - lastAlertAt >= remindSec * 1000;
    if (firstReady || reminderDue) {
      lastAlertAt = now;
      if (!playbackSource) playSequence("rune");
    }
  } else {
    if (prevFound) {
      // 룬이 사라짐 = 해제한 것으로 보고 다음 룬 카운트다운 시작
      if (playbackSource === "rune") stopPlayback();
      foundSinceTs = null;
      nextRuneAt = Date.now() + getCycleMs();
    }
    stopBlinkLoop();
    lastAlertAt = null;
  }
  prevFound = found;
}

// ===== 기본값 / 설정 저장 / 초기화 =====
const DEFAULTS = { color: [212, 109, 240] };
// v1.4와 같은 키와 필드 이름을 유지해 기존 영역과 알림 설정을 그대로 읽는다.
const SETTINGS_KEY = "runeScannerSettings.v1";
const NUMBER_FIELDS = {
  aiRequiredHits: "aiHitsInput",
  tol: "tolInput",
  minPx: "minPxInput",
  font: "fontRange",
  repeat: "repeatInput",
  volume: "volumeRange",
  remindSec: "remindSecInput",
  cycleMin: "cycleMinInput",
};

function readNumber(input, raw = input.value) {
  const hasNumber = typeof raw === "number" || (typeof raw === "string" && raw.trim() !== "");
  const parsed = hasNumber ? Number(raw) : NaN;
  const value = Number.isFinite(parsed) ? parsed : Number(input.defaultValue);
  return Math.max(Number(input.min), Math.min(Number(input.max), Math.round(value)));
}

function isValidRegion(r) {
  return (
    !!r &&
    ["x", "y", "w", "h"].every((k) => Number.isFinite(r[k])) &&
    r.w > 0 &&
    r.h > 0 &&
    r.x >= 0 &&
    r.y >= 0 &&
    r.x + r.w <= 1.0001 &&
    r.y + r.h <= 1.0001
  );
}

function saveSettings() {
  // 자동 인식은 공유할 때마다 다시 찾고, 드래그한 영역만 비율로 저장한다.
  const data = {
    color: targetRgb.slice(),
    detector: aiMode ? "ai" : "color",
    interval: modeIntervals.color,
    aiInterval: modeIntervals.ai,
    aiMinScore,
    region: useDefaultRegion ? null : normRegion,
    highlight: highlightPixels.checked,
  };
  for (const [key, id] of Object.entries(NUMBER_FIELDS)) {
    data[key] = readNumber(document.getElementById(id));
  }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn("설정 저장 실패:", err);
  }
}

function applySettings(src) {
  modeIntervals.color = readNumber(intervalInput, src.interval ?? 1000);
  modeIntervals.ai = readNumber(intervalInput, src.aiInterval ?? 250);
  aiMinScore = readNumber(aiScoreInput, src.aiMinScore ?? null);
  aiScoreInput.value = aiMinScore;
  aiMode = src.detector !== "color" && !byId("aiMode").disabled;
  displayMode();
  for (const [key, id] of Object.entries(NUMBER_FIELDS)) {
    const input = document.getElementById(id);
    input.value = readNumber(input, src[key] ?? null);
  }
  const c = src.color;
  if (Array.isArray(c) && c.length === 3 && c.every((n) => Number.isFinite(Number(n)))) {
    const [r, g, b] = c.map((n) => Math.max(0, Math.min(255, Math.round(Number(n)))));
    setTargetRgb(r, g, b);
  }
  applyVolume();
  syncStatusDisplay();
}

function loadSettings() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
  } catch (err) {
    saved = null;
  }
  applySettings({ ...DEFAULTS, ...(saved || {}) });
  highlightPixels.checked = saved?.highlight !== false;
  if (saved && isValidRegion(saved.region)) {
    useDefaultRegion = false;
    normRegion = saved.region;
    regionInfo.textContent = "직접 지정 · 저장된 영역 (공유 시작 시 적용)";
  }
}

document.getElementById("resetBtn").addEventListener("click", () => {
  if (!confirm("저장한 알림음 파일을 지우고 모든 설정을 기본값으로 되돌릴까요?")) return;
  nextRuneAt = null;
  resetSound();

  applySettings(DEFAULTS);

  // 선택 영역 → 자동 인식
  highlightPixels.checked = true;
  renderPreview();
  resetRegion();
  if (stream) scanFrame();

  // 스포이드 모드 해제 + 스캔 간격 재적용
  setEyedropper(false);
  restartTimer();

  saveSettings();
  refreshUI();
  notifyUser("설정을 초기화했어요.");
});

document.getElementById("cycleStartBtn").addEventListener("click", () => {
  nextRuneAt = Date.now() + getCycleMs();
  updateSubText();
});
document.getElementById("cycleClearBtn").addEventListener("click", () => {
  nextRuneAt = null;
  updateSubText();
});
setInterval(updateSubText, 500);

// Commit after editing so typing "90" never briefly lowers the cutoff to 9.
aiScoreInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") aiScoreInput.blur();
});
aiScoreInput.addEventListener("change", () => {
  const value = readNumber(aiScoreInput);
  aiScoreInput.value = value;
  if (value === aiMinScore) return;
  aiMinScore = value;
  saveSettings();
  if (!aiMode || !aiReady || !previewFrame || mapLostAt !== null) return;

  // Recheck the preview without counting a stale frame or starting a countdown.
  evaluateRune(previewFrame);
  if (!aiResult.accepted && prevFound) clearDetection();
  if (!prevFound) {
    aiHits = 0;
    aiAnchor = null;
    if (aiResult.accepted) aiHint.textContent = "다음 감지 대기 중";
  }
  renderPreview();
});

byId("aiMode").addEventListener("click", () => selectDetector(true));
byId("colorMode").addEventListener("click", () => selectDetector(false));
loadSettings();
clearPreview();
prepareDetector();
syncRegionMode();
restartTimer();
Object.values(NUMBER_FIELDS).forEach((id) => {
  const input = document.getElementById(id);
  input.addEventListener("input", saveSettings);
  input.addEventListener("change", () => {
    input.value = readNumber(input);
    saveSettings();
  });
});

const runePanel = byId("runePanel");
const all = (selector) => Array.from(runePanel.querySelectorAll(selector));
function setEyedropper(on) {
  eyedropMode = on && !!stream;
  eyedropBtn.classList.toggle("active", eyedropMode);
  eyedropBtn.setAttribute("aria-pressed", String(eyedropMode));
  eyedropBtn.querySelector("span").textContent = eyedropMode ? "선택 취소" : "스포이드";
  document.body.classList.toggle("picking", eyedropMode);
  syncRegionMode();
}
function refreshUI() {
  all('input[type="range"]').forEach((input) => {
    const pct = ((input.value - input.min) * 100) / (input.max - input.min);
    input.style.setProperty("--percent", pct + "%");
  });
  all("[data-value]").forEach((el) => {
    el.textContent = byId(el.dataset.value).value;
  });
  all("[data-color]").forEach((el) => {
    el.style.backgroundColor = colorPicker.value;
  });
  updateSubText();
}
runePanel.addEventListener("input", refreshUI);
runePanel.addEventListener("change", refreshUI);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && eyedropMode) setEyedropper(false);
});
all("[data-step]").forEach((button) =>
  button.addEventListener("click", () => {
    const input = byId(button.dataset.input);
    input.value = readNumber(input, readNumber(input) + Number(button.dataset.step));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }),
);
all("[data-panel]").forEach((button) =>
  button.addEventListener("click", () => {
    all("[data-panel]").forEach((other) => {
      const chosen = other === button;
      other.setAttribute("aria-pressed", String(chosen));
      byId(other.dataset.panel).hidden = !chosen;
    });
  }),
);
all(".choose-file").forEach((btn) => btn.addEventListener("click", () => audioFileInput.click()));
function reflectSound() {
  const on = !alertAudio.paused;
  testSoundBtn.querySelector("span").textContent = on ? "재생 중지" : "미리 듣기";
  testSoundBtn.classList.toggle("playing", on);
}
["play", "pause", "ended", "emptied"].forEach((event) => alertAudio.addEventListener(event, reflectSound));
window.addEventListener("pagehide", () => {
  if (stream || pendingShare) stopSharing();
  if (popupWin && !popupWin.closed) popupWin.close();
});
setShareState("공유 중지됨");
refreshUI();
restoreSound();
