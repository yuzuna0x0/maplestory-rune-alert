"use strict";
const byId = (id) => document.getElementById(id);

let messageTimer;
function notifyUser(text) {
  clearTimeout(messageTimer);
  byId("notice").textContent = text;
  byId("notice").hidden = false;
  messageTimer = setTimeout(() => {
    byId("notice").hidden = true;
  }, 2600);
}

(() => {
  const mainTitle = document.title;
  const tabs = [...document.querySelectorAll(".tool-tabs [role=tab]")];
  const icon = document.querySelector('link[rel="icon"]');
  const guide = document.querySelector(".bar [data-open]");

  function selectTool(next, focus = false) {
    for (const tab of tabs) {
      const active = tab === next;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      byId(tab.getAttribute("aria-controls")).hidden = !active;
    }
    guide.dataset.open = next.dataset.help;
    document.title = next.dataset.tool === "rune" ? mainTitle : next.querySelector(".long-name").textContent;
    icon.href = next.querySelector("img").src;
    if (focus) next.focus();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTool(tab));
    tab.addEventListener("keydown", (event) => {
      let next;
      switch (event.key) {
        case "ArrowRight": next = (index + 1) % tabs.length; break;
        case "ArrowLeft": next = (index - 1 + tabs.length) % tabs.length; break;
        case "Home": next = 0; break;
        case "End": next = tabs.length - 1; break;
        default: return;
      }
      event.preventDefault();
      selectTool(tabs[next], true);
    });
  });
  const requested = tabs.find((tab) => tab.dataset.tool === location.hash.slice(1));
  if (requested) selectTool(requested);

  document.querySelectorAll("[data-open]").forEach((button) =>
    button.addEventListener("click", () => {
      const dialog = byId(button.dataset.open);
      dialog.showModal();
    }),
  );
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        const box = dialog.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        )
          dialog.close();
      }
    });
    dialog.querySelector(".close")?.addEventListener("click", () => dialog.close());
  });
})();
