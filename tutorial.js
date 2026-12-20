// 연습에는 익명화한 배경과 별도의 미니맵만 사용한다. 실제 화면 공유나 설정 저장은 하지 않는다.
(() => {
  const dialog = byId("tutorialDialog");
  const map = byId("tutorialMap");
  const region = byId("tutorialRegion");
  const selection = byId("tutorialSelection");
  const canvas = byId("tutorialCanvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const runeMap = byId("tutorialRuneMap");
  const clearMap = byId("tutorialClearMap");
  const runeButton = byId("tutorialRune");
  const highlight = byId("tutorialHighlight");
  const hint = byId("tutorialHint");
  const action = byId("tutorialAction");
  const back = byId("tutorialBack");
  const again = byId("tutorialAgain");
  const sound = byId("tutorialSound");
  const audio = byId("tutorialAudio");
  const status = byId("tutorialStatusText");
  const clock = byId("tutorialClock");

  // 밤의 길 1 미니맵 PNG의 실제 픽셀 좌표. 화면에 보이는 크기와 관계없이 이 좌표로 검사한다.
  const bounds = { x: 13, y: 99, w: 262, h: 103 };
  const rune = { x: 53, y: 180 };
  const otherPlayers = [[60.5, 169.5], [87.5, 169.5], [110, 166.5], [132.5, 166.5], [236.5, 168]];
  const tolerance = 5;
  const minimum = 5;
  const cycle = 15 * 60 * 1000;
  byId("tutorialThreshold").querySelector("b").textContent = minimum + " px";
  const steps = [
    { title: "감지 영역 지정", hint: "민트색 점선을 따라 미니맵 안쪽을 드래그해 주세요.", action: "영역 자동 선택" },
    { title: "룬 색상 선택", hint: "미니맵 왼쪽 아래에서 보라색 마름모의 가운데를 눌러 주세요." },
    { title: "감지 픽셀 확인", hint: "‘감지 픽셀 표시’를 켜 보세요. 룬 색과 일치한 부분이 청록색으로 바뀌어요." },
    { title: "알림 체험", action: "알림 확인" },
    { title: "룬 해제", hint: "룬을 해제해 보세요. 감지 알림이 멈추고 타이머가 시작돼요.", action: "룬 해제하기" },
    {
      title: "연습 완료",
      hint: "PC마다 화면 색을 처리하는 방식이 달라서 같은 룬도 조금씩 다른 색으로 감지될 수 있어요. 실제 게임에서 룬이 뜨면 ‘감지 영역’에서 보라색 마름모의 가운데를 다시 눌러 주세요.",
      action: "완료",
    },
  ];
  let step = 1;
  let crop = bounds;
  let drag = null;
  let startedAt = 0;
  let timer = null;
  let ready = false;
  let soundOn = false;

  function say(message, retry = false) {
    hint.textContent = message;
    hint.classList.toggle("retry", retry);
  }

  function setSound(enabled) {
    soundOn = enabled;
    sound.setAttribute("aria-pressed", String(enabled));
    sound.querySelector("span").textContent = enabled ? "소리 켜짐" : "소리 꺼짐";
  }

  function stopDemo() {
    clearInterval(timer);
    timer = null;
    audio.pause();
    drag = null;
    selection.hidden = true;
  }

  function updateClock(now = Date.now()) {
    const elapsed = now - startedAt;
    const ms = step === 5 ? elapsed : cycle - elapsed;
    clock.textContent = (ms < 0 ? "+" : "") + fmtMs(Math.abs(ms));
    if (step === 6) status.textContent = ms < 0 ? "예정 시간 경과" : "다음 룬까지";
  }

  function scanMap() {
    const { x, y, w, h } = crop;
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(runeMap, x, y, w, h, 0, 0, w, h);
    // 아이콘 가장자리를 눌러도 원본 마름모의 중심색을 사용한다.
    const color = ctx.getImageData(rune.x - x, rune.y - y, 1, 1).data.slice(0, 3);
    const hex = "#" + Array.from(color, (v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
    if (step === 6) ctx.drawImage(clearMap, x, y, w, h, 0, 0, w, h);
    const frame = ctx.getImageData(0, 0, w, h);
    const count = countRunePixels(frame.data, color, tolerance, step === 4 ? frame.data : null);
    // 원본 픽셀을 센 뒤 2단계 안내 화면에만 다른 플레이어를 빨간색으로 표시한다.
    if (step === 2) {
      ctx.fillStyle = "#ff3030";
      for (const [px, py] of otherPlayers) {
        ctx.beginPath();
        ctx.arc(px - x, py - y, 3.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (step === 4) ctx.putImageData(frame, 0, 0);

    runeButton.style.left = ((rune.x + 0.5 - x) / w) * 100 + "%";
    runeButton.style.top = ((rune.y + 0.5 - y) / h) * 100 + "%";
    byId("tutorialScore").textContent = `일치 ${count} px`;
    byId("tutorialColor").textContent = hex;
    byId("tutorialColor").style.setProperty("--rune-color", hex);
    byId("tutorialResult").textContent = `일치 ${count} px`;
    return count;
  }

  function showStep(number) {
    stopDemo();
    step = number;
    if (step === 1) crop = bounds;
    const info = steps[step - 1];
    dialog.dataset.stage = String(step);
    byId("tutorialStep").textContent = step;
    byId("tutorialTitle").textContent = info.title;
    dialog.querySelectorAll(".tutorial-track i").forEach((bar, i) => bar.classList.toggle("complete", i < step));
    back.hidden = step === 1;
    runeMap.hidden = step === 6;
    clearMap.hidden = step !== 6;
    map.hidden = step > 4;
    byId("tutorialScore").hidden = step < 3;
    runeButton.hidden = step !== 2;
    dialog.querySelector(".tutorial-readings").hidden = step < 3;
    highlight.checked = step === 4;
    byId("tutorialColor").hidden = step !== 3;
    byId("tutorialThreshold").hidden = step !== 4;
    byId("tutorialStatus").hidden = step < 5;
    byId("tutorialElapsed").hidden = step !== 5;
    dialog.querySelector(".tutorial-actions").hidden = !info.action;
    sound.hidden = step !== 4;
    again.hidden = step !== 6;
    action.classList.toggle("primary", step !== 1);
    action.textContent = info.action || "";
    const count = step > 1 ? scanMap() : 0;
    say(info.hint || `${count}픽셀이 일치해서 감지 기준인 ${minimum}픽셀을 넘었어요.`);
    if (step >= 5) {
      status.textContent = "룬 감지!";
      startedAt = Date.now();
      updateClock(startedAt);
      timer = setInterval(updateClock, 500);
    }
    const target = step === 2 ? runeButton : step === 3 ? highlight : action;
    if (dialog.open) target.focus({ preventScroll: true });
  }

  tutorialBtn.addEventListener("click", async () => {
    if (tutorialBtn.disabled || dialog.open) return;
    setSound(false);
    showStep(1);
    dialog.showModal();
    if (ready) return;
    action.disabled = true;
    try {
      runeMap.src = TUTORIAL_MAPS.rune;
      clearMap.src = TUTORIAL_MAPS.clear;
      await Promise.all([runeMap.decode(), clearMap.decode()]);
      const { x, y, w, h } = bounds;
      const width = runeMap.naturalWidth;
      const height = runeMap.naturalHeight;
      region.style.setProperty(
        "--map-inset",
        `${100 * y / height}% ${100 * (width - x - w) / width}% ${100 * (height - y - h) / height}% ${100 * x / width}%`,
      );
      ready = true;
      action.disabled = false;
      if (dialog.open && step === 1 && (document.activeElement === document.body || document.activeElement === dialog)) {
        action.focus({ preventScroll: true });
      }
    } catch {
      say("연습용 미니맵을 불러오지 못했어요. 튜토리얼을 닫고 다시 열어 주세요.", true);
    }
  });
  dialog.addEventListener("close", stopDemo);
  window.addEventListener("pagehide", () => {
    if (dialog.open) dialog.close();
    stopDemo();
  });
  back.addEventListener("click", () => showStep(step - 1));
  again.addEventListener("click", () => showStep(1));
  highlight.addEventListener("change", () => showStep(highlight.checked ? 4 : 3));
  sound.addEventListener("click", () => setSound(!soundOn));
  action.addEventListener("click", () => {
    if (step === 6) {
      dialog.close();
      return;
    }
    showStep(step + 1);
    if (step === 5 && soundOn) {
      audio.volume = 0.32;
      audio.currentTime = 0;
      audio.play().catch((error) => {
        if (dialog.open && step === 5 && error.name !== "AbortError") {
          say("알림음을 재생할 수 없어요. 룬을 해제해 타이머를 확인해 주세요.", true);
        }
      });
    }
  });

  function point(event) {
    const box = region.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
  }

  function rectangle(event) {
    const p = point(event);
    return {
      x: Math.min(p.x, drag.x),
      y: Math.min(p.y, drag.y),
      w: Math.abs(p.x - drag.x),
      h: Math.abs(p.y - drag.y),
    };
  }

  function cancelSelection() {
    drag = null;
    selection.hidden = true;
  }

  map.addEventListener("pointerdown", (event) => {
    if (!ready || step !== 1 || event.button !== 0 || !event.isPrimary) return;
    const start = point(event);
    if (start.y < -0.18) {
      say("미니맵 제목은 빼고 점선 안쪽만 선택해 주세요.", true);
      return;
    }
    map.setPointerCapture(event.pointerId);
    drag = { ...start, id: event.pointerId };
    say(steps[0].hint);
  });
  map.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    const { x, y, w, h } = rectangle(event);
    selection.hidden = false;
    Object.assign(selection.style, {
      left: x * 100 + "%",
      top: y * 100 + "%",
      width: w * 100 + "%",
      height: h * 100 + "%",
    });
  });
  map.addEventListener("pointerup", (event) => {
    if (event.pointerId !== drag?.id) return;
    const { x, y, w, h } = rectangle(event);
    cancelSelection();
    if (w < 0.02 || h < 0.03) {
      say("왼쪽 위 모서리를 누른 채 오른쪽 아래까지 끌어 주세요.", true);
    } else if (x < -0.13 || y < -0.19 || x + w > 1.13 || y + h > 1.19) {
      say("점선 밖의 화면은 빼고 미니맵 안쪽만 선택해 주세요.", true);
    } else if (x > 0.12 || y > 0.16 || x + w < 0.86 || y + h < 0.87) {
      say("룬은 어디든 나타날 수 있어요. 점선 안쪽 전체를 선택해 주세요.", true);
    } else {
      const left = Math.max(0, Math.floor(x * bounds.w));
      const top = Math.max(0, Math.floor(y * bounds.h));
      const right = Math.min(bounds.w, Math.ceil((x + w) * bounds.w));
      const bottom = Math.min(bounds.h, Math.ceil((y + h) * bounds.h));
      crop = { x: bounds.x + left, y: bounds.y + top, w: right - left, h: bottom - top };
      showStep(2);
    }
  });
  map.addEventListener("pointercancel", cancelSelection);
  map.addEventListener("lostpointercapture", cancelSelection);
  region.addEventListener("click", (event) => {
    if (step !== 2) return;
    if (event.target === runeButton && event.detail === 0) {
      showStep(3);
      return;
    }
    const p = point(event);
    const x = crop.x + p.x * crop.w;
    const y = crop.y + p.y * crop.h;
    const near = (a, b, radius = 8) => Math.hypot(x - a, y - b) < radius;
    if (near(215, 167, 11)) {
      say("노란 점은 내 위치예요. 왼쪽 아래의 보라색 마름모를 찾아보세요.", true);
    } else if (otherPlayers.some(([a, b]) => near(a, b, 7))) {
      say("빨간색 원은 다른 플레이어에요. 왼쪽 아래의 보라색 마름모를 눌러 주세요.", true);
    } else if (near(20, 181) || near(261, 181)) {
      say("초록색 원은 포탈이에요. 보라색 마름모를 눌러 주세요.", true);
    } else if (event.target === runeButton || near(rune.x, rune.y)) {
      showStep(3);
    } else {
      say("왼쪽 아래, 첫 번째 빨간색 점 바로 밑에 있는 보라색 마름모를 눌러 주세요.", true);
    }
  });
})();
