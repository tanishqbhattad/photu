(() => {
  "use strict";

  const shareId = decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "");
  const tokenKey = `photu-share-token-${shareId}`;
  const els = {
    subtitle: document.getElementById("shareSubtitle"),
    expiry: document.getElementById("shareExpiry"),
    lockState: document.getElementById("lockState"),
    loadingState: document.getElementById("loadingState"),
    emptyState: document.getElementById("emptyState"),
    galleryState: document.getElementById("galleryState"),
    timeline: document.getElementById("timeline"),
    pinForm: document.getElementById("pinForm"),
    pinInput: document.getElementById("pinInput"),
    pinError: document.getElementById("pinError"),
    searchInput: document.getElementById("searchInput"),
    typeFilter: document.getElementById("typeFilter"),
    viewer: document.getElementById("viewer"),
    closeViewer: document.getElementById("closeViewer"),
    viewerPrev: document.getElementById("viewerPrev"),
    viewerNext: document.getElementById("viewerNext"),
    viewerMedia: document.getElementById("viewerMedia"),
    viewerTitle: document.getElementById("viewerTitle"),
    viewerDetails: document.getElementById("viewerDetails"),
    viewerNativeShare: document.getElementById("viewerNativeShare"),
    viewerDownload: document.getElementById("viewerDownload")
  };

  const dayFormatter = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: "numeric"
  });
  const detailFormatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });

  const state = {
    accessToken: sessionStorage.getItem(tokenKey) || "",
    items: [],
    visibleItems: [],
    share: null,
    activeIndex: -1,
    touchX: 0,
    filters: {
      search: "",
      type: "all"
    },
    expiresAt: 0
  };

  els.pinForm.addEventListener("submit", unlockShare);
  els.searchInput.addEventListener("input", () => {
    state.filters.search = els.searchInput.value.trim().toLowerCase();
    renderGallery();
  });
  els.typeFilter.addEventListener("change", () => {
    state.filters.type = els.typeFilter.value;
    renderGallery();
  });
  els.closeViewer.addEventListener("click", closeViewer);
  els.viewerPrev.addEventListener("click", () => moveViewer(-1));
  els.viewerNext.addEventListener("click", () => moveViewer(1));
  els.viewerMedia.addEventListener("pointerdown", event => {
    state.touchX = event.clientX;
  });
  els.viewerMedia.addEventListener("pointerup", event => {
    const delta = event.clientX - state.touchX;
    if (Math.abs(delta) > 48) {
      moveViewer(delta < 0 ? 1 : -1);
    }
  });
  els.viewerMedia.addEventListener("dblclick", () => {
    els.viewerMedia.classList.toggle("zoomed");
  });
  els.viewerNativeShare.addEventListener("click", shareCurrentItem);
  els.viewer.addEventListener("click", event => {
    if (event.target === els.viewer) {
      closeViewer();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeViewer();
    } else if (!els.viewer.hidden && event.key === "ArrowLeft") {
      moveViewer(-1);
    } else if (!els.viewer.hidden && event.key === "ArrowRight") {
      moveViewer(1);
    }
  });

  loadShare();
  window.setInterval(updateExpiry, 1000);

  async function loadShare() {
    showState("loading");
    try {
      const payload = await getJson(`/share/api/${encodeURIComponent(shareId)}/library`);
      state.share = payload.share;
      state.items = (payload.library.items || []).sort((a, b) => b.takenAt - a.takenAt);
      state.expiresAt = Date.parse(payload.share.expiresAt) || 0;
      els.subtitle.textContent = `${payload.library.itemCount} items from ${payload.library.name}`;
      updateExpiry();
      if (!state.share) return;
      renderGallery();
      showState(state.items.length ? "gallery" : "empty");
    } catch (error) {
      if (error.status === 401) {
        showState("lock");
        els.pinInput.focus();
        return;
      }
      showState("empty");
      els.subtitle.textContent = error.message || "Share unavailable";
    }
  }

  async function unlockShare(event) {
    event.preventDefault();
    els.pinError.textContent = "";
    try {
      const payload = await postJson(`/share/api/${encodeURIComponent(shareId)}/auth`, {
        pin: els.pinInput.value
      });
      state.accessToken = payload.accessToken || "";
      sessionStorage.setItem(tokenKey, state.accessToken);
      await loadShare();
    } catch (error) {
      els.pinError.textContent = error.message || "Could not unlock";
    }
  }

  async function getJson(path) {
    const response = await fetch(path, {
      cache: "no-store",
      headers: state.accessToken ? { "x-photu-access": state.accessToken } : {}
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      const error = new Error(payload.error || "Share request failed");
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function postJson(path, body) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      const error = new Error(payload.error || "Share request failed");
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function renderGallery() {
    const visibleItems = state.items.filter(item => {
      if (state.filters.type === "photos" && item.kind !== "photo") return false;
      if (state.filters.type === "videos" && item.kind !== "video") return false;
      if (state.filters.search) {
        const haystack = [
          item.name,
          item.sourceName || "",
          item.camera || "",
          item.kind,
          dayFormatter.format(new Date(item.takenAt))
        ].join(" ").toLowerCase();
        if (!haystack.includes(state.filters.search)) return false;
      }
      return true;
    });
    state.visibleItems = visibleItems;
    const groups = groupByDay(visibleItems);
    const fragment = document.createDocumentFragment();
    for (const group of groups) {
      const section = document.createElement("section");
      section.className = "share-day";
      const heading = document.createElement("h2");
      heading.textContent = group.label;
      const grid = document.createElement("div");
      grid.className = "media-grid";
      for (const item of group.items) {
        grid.appendChild(createMediaCard(item));
      }
      section.append(heading, grid);
      fragment.appendChild(section);
    }
    els.timeline.replaceChildren(fragment);
    if (!visibleItems.length) {
      const empty = document.createElement("section");
      empty.className = "empty-state";
      empty.innerHTML = "<strong>No matches</strong><p>Try clearing search or changing the filter.</p>";
      els.timeline.appendChild(empty);
    }
  }

  function createMediaCard(item) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "media-card";
    button.style.background = item.color || "";
    button.addEventListener("click", () => openViewer(item));
    if (item.kind === "photo" && !item.isRaw) {
      const image = document.createElement("img");
      image.loading = "lazy";
      image.decoding = "async";
      image.alt = item.name;
      image.src = withAccess(item.thumbUrl);
      button.appendChild(image);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = item.kind === "video" ? "video-placeholder" : "raw-placeholder";
      placeholder.textContent = item.kind === "video" ? "VIDEO" : "RAW";
      button.appendChild(placeholder);
    }
    if (item.kind === "video") {
      const badge = document.createElement("span");
      badge.textContent = "PLAY";
      button.appendChild(badge);
    }
    return button;
  }

  function openViewer(item) {
    const index = state.visibleItems.findIndex(entry => entry.id === item.id);
    state.activeIndex = index >= 0 ? index : 0;
    renderViewerItem(state.visibleItems[state.activeIndex] || item);
    els.viewer.hidden = false;
  }

  function renderViewerItem(item) {
    els.viewerMedia.replaceChildren();
    els.viewerMedia.classList.remove("zoomed");
    if (item.kind === "video") {
      const video = document.createElement("video");
      video.controls = true;
      video.preload = "metadata";
      video.playsInline = true;
      video.src = withAccess(item.mediaUrl);
      els.viewerMedia.appendChild(video);
    } else if (item.isRaw) {
      const note = document.createElement("div");
      note.className = "raw-placeholder";
      note.textContent = "RAW preview is not available yet";
      els.viewerMedia.appendChild(note);
    } else {
      const image = document.createElement("img");
      image.alt = item.name;
      image.src = withAccess(item.mediaUrl);
      els.viewerMedia.appendChild(image);
    }
    els.viewerTitle.textContent = item.name;
    els.viewerDetails.textContent = buildViewerDetails(item);
    els.viewerNativeShare.hidden = !navigator.share;
    if (item.downloadUrl) {
      els.viewerDownload.href = withAccess(item.downloadUrl);
      els.viewerDownload.hidden = false;
    } else {
      els.viewerDownload.hidden = true;
      els.viewerDownload.removeAttribute("href");
    }
    els.viewerPrev.disabled = state.activeIndex <= 0;
    els.viewerNext.disabled = state.activeIndex >= state.visibleItems.length - 1;
  }

  function buildViewerDetails(item) {
    const parts = [
      `${state.activeIndex + 1} of ${state.visibleItems.length}`,
      detailFormatter.format(new Date(item.takenAt))
    ];
    if (item.sourceName) {
      parts.push(item.sourceName);
    }
    if (item.camera) {
      parts.push(item.camera);
    }
    if (item.gps) {
      parts.push(`GPS ${item.gps.lat.toFixed(4)}, ${item.gps.lon.toFixed(4)}`);
    }
    return parts.join(" / ");
  }

  async function shareCurrentItem() {
    const item = state.visibleItems[state.activeIndex];
    if (!item || !navigator.share) {
      return;
    }
    try {
      await navigator.share({
        title: item.name,
        text: "Shared from Photu",
        url: location.href
      });
    } catch (error) {
      // User cancelled the native share sheet.
    }
  }

  function closeViewer() {
    els.viewer.hidden = true;
    els.viewerMedia.replaceChildren();
    els.viewerMedia.classList.remove("zoomed");
    state.activeIndex = -1;
  }

  function moveViewer(delta) {
    if (els.viewer.hidden || !state.visibleItems.length) {
      return;
    }
    const nextIndex = Math.max(0, Math.min(state.visibleItems.length - 1, state.activeIndex + delta));
    if (nextIndex === state.activeIndex) {
      return;
    }
    state.activeIndex = nextIndex;
    renderViewerItem(state.visibleItems[state.activeIndex]);
  }

  function groupByDay(items) {
    const groups = [];
    let currentKey = "";
    let current = null;
    for (const item of items) {
      const date = new Date(item.takenAt);
      const key = date.toDateString();
      if (key !== currentKey) {
        currentKey = key;
        current = { label: dayFormatter.format(date), items: [] };
        groups.push(current);
      }
      current.items.push(item);
    }
    return groups;
  }

  function withAccess(url) {
    if (!state.accessToken) {
      return url;
    }
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}access=${encodeURIComponent(state.accessToken)}`;
  }

  function updateExpiry() {
    if (!state.expiresAt) {
      els.expiry.textContent = "--";
      return;
    }
    const seconds = Math.max(0, Math.ceil((state.expiresAt - Date.now()) / 1000));
    if (!seconds) {
      if (!state.share) return;
      closeViewer();
      els.timeline.replaceChildren();
      els.viewerDownload.removeAttribute("href");
      els.viewerDetails.textContent = els.viewerTitle.textContent = els.pinInput.value = "";
      state.items = [];
      state.visibleItems = [];
      state.accessToken = "";
      state.share = null;
      sessionStorage.removeItem(tokenKey);
      els.expiry.textContent = "Expired";
      els.subtitle.textContent = "This share has expired";
      showState("empty");
      return;
    }
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    els.expiry.textContent = hours ? `${hours}h ${minutes}m left` : `${Math.max(1, minutes)}m left`;
  }

  function showState(name) {
    els.loadingState.hidden = name !== "loading";
    els.lockState.hidden = name !== "lock";
    els.emptyState.hidden = name !== "empty";
    els.galleryState.hidden = name !== "gallery";
  }
})();
