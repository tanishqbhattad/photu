import { readMediaMetadata } from "./lib/media-metadata.js";

(() => {
  "use strict";

  const IMAGE_EXTENSIONS = new Set([
    "jpg",
    "jpeg",
    "png",
    "webp",
    "gif",
    "bmp",
    "tif",
    "tiff",
    "heic",
    "heif",
    "avif"
  ]);
  const RAW_EXTENSIONS = new Set(["dng", "cr2", "cr3", "nef", "arw", "raf", "orf", "rw2", "raw"]);
  const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "m4v", "webm", "avi", "mkv"]);
  const SKIP_DIRECTORIES = new Set([
    "$RECYCLE.BIN",
    "System Volume Information",
    "node_modules",
    ".git",
    ".Spotlight-V100",
    ".Trashes"
  ]);
  const THUMB_SIZE = 320;
  const RENDER_OVERSCAN = 650;
  const THUMB_MEMORY_LIMIT = 240;
  const THUMB_DB_RECORD_LIMIT = 2500;
  const THUMB_DB_PRUNE_EVERY = 80;
  const THUMB_WARM_LIMIT = 160;
  const THUMB_MAX_ACTIVE = 2;
  const LIBRARY_DB_NAME = "photu-library";
  const LIBRARY_DB_VERSION = 1;

  const els = {
    selectButton: document.getElementById("selectButton"),
    addSourceButton: document.getElementById("addSourceButton"),
    rescanButton: document.getElementById("rescanButton"),
    shareButton: document.getElementById("shareButton"),
    emptySelectButton: document.getElementById("emptySelectButton"),
    fallbackButton: document.getElementById("fallbackButton"),
    stopButton: document.getElementById("stopButton"),
    fileInput: document.getElementById("fileInput"),
    searchInput: document.getElementById("searchInput"),
    typeFilter: document.getElementById("typeFilter"),
    dateFrom: document.getElementById("dateFrom"),
    dateTo: document.getElementById("dateTo"),
    jumpSelect: document.getElementById("jumpSelect"),
    selectModeButton: document.getElementById("selectModeButton"),
    selectionBar: document.getElementById("selectionBar"),
    selectionCount: document.getElementById("selectionCount"),
    favoriteSelectedButton: document.getElementById("favoriteSelectedButton"),
    albumSelectedButton: document.getElementById("albumSelectedButton"),
    shareSelectedButton: document.getElementById("shareSelectedButton"),
    clearSelectionButton: document.getElementById("clearSelectionButton"),
    sourcePanel: document.getElementById("sourcePanel"),
    libraryName: document.getElementById("libraryName"),
    mobileLibraryName: document.getElementById("mobileLibraryName"),
    topbarSubtitle: document.getElementById("topbarSubtitle"),
    totalCount: document.getElementById("totalCount"),
    photoCount: document.getElementById("photoCount"),
    videoCount: document.getElementById("videoCount"),
    dateRange: document.getElementById("dateRange"),
    scanStatus: document.getElementById("scanStatus"),
    folderCount: document.getElementById("folderCount"),
    skippedCount: document.getElementById("skippedCount"),
    thumbStatus: document.getElementById("thumbStatus"),
    performanceMode: document.getElementById("performanceMode"),
    progressBar: document.getElementById("progressBar"),
    emptyState: document.getElementById("emptyState"),
    emptyTitle: document.getElementById("emptyTitle"),
    emptyCopy: document.getElementById("emptyCopy"),
    galleryStage: document.getElementById("galleryStage"),
    showcaseStage: document.getElementById("showcaseStage"),
    showcaseRail: document.getElementById("showcaseRail"),
    showcaseTitle: document.getElementById("showcaseTitle"),
    showcaseMeta: document.getElementById("showcaseMeta"),
    showcasePrev: document.getElementById("showcasePrev"),
    showcaseNext: document.getElementById("showcaseNext"),
    mapStage: document.getElementById("mapStage"),
    mapCanvas: document.getElementById("mapCanvas"),
    mapList: document.getElementById("mapList"),
    galleryScroll: document.getElementById("galleryScroll"),
    timeline: document.getElementById("timeline"),
    timelineRail: document.getElementById("timelineRail"),
    tabs: Array.from(document.querySelectorAll(".tab")),
    lightbox: document.getElementById("lightbox"),
    closeLightbox: document.getElementById("closeLightbox"),
    prevItem: document.getElementById("prevItem"),
    nextItem: document.getElementById("nextItem"),
    lightboxMedia: document.getElementById("lightboxMedia"),
    previewName: document.getElementById("previewName"),
    previewDate: document.getElementById("previewDate"),
    previewSource: document.getElementById("previewSource"),
    previewPath: document.getElementById("previewPath"),
    favoriteButton: document.getElementById("favoriteButton"),
    openOriginalButton: document.getElementById("openOriginalButton"),
    revealButton: document.getElementById("revealButton"),
    desktopPicker: document.getElementById("desktopPicker"),
    desktopPickerTitle: document.getElementById("desktopPickerTitle"),
    desktopPickerSubtitle: document.getElementById("desktopPickerSubtitle"),
    closeDesktopPicker: document.getElementById("closeDesktopPicker"),
    pickerUpButton: document.getElementById("pickerUpButton"),
    pickerPathInput: document.getElementById("pickerPathInput"),
    pickerGoButton: document.getElementById("pickerGoButton"),
    pickerSelectCurrentButton: document.getElementById("pickerSelectCurrentButton"),
    pickerList: document.getElementById("pickerList"),
    pickerSelection: document.getElementById("pickerSelection"),
    pickerCancelButton: document.getElementById("pickerCancelButton"),
    pickerUseButton: document.getElementById("pickerUseButton"),
    shareDialog: document.getElementById("shareDialog"),
    closeShareDialog: document.getElementById("closeShareDialog"),
    shareScopeSelect: document.getElementById("shareScopeSelect"),
    shareMediaSelect: document.getElementById("shareMediaSelect"),
    shareExpirySelect: document.getElementById("shareExpirySelect"),
    sharePinInput: document.getElementById("sharePinInput"),
    shareDateFrom: document.getElementById("shareDateFrom"),
    shareDateTo: document.getElementById("shareDateTo"),
    shareDownloadToggle: document.getElementById("shareDownloadToggle"),
    shareHideFileNamesToggle: document.getElementById("shareHideFileNamesToggle"),
    shareHideSourceToggle: document.getElementById("shareHideSourceToggle"),
    shareHideMetadataToggle: document.getElementById("shareHideMetadataToggle"),
    startShareButton: document.getElementById("startShareButton"),
    activeSharePanel: document.getElementById("activeSharePanel"),
    internetSharePanel: document.getElementById("internetSharePanel"),
    internetShareDetail: document.getElementById("internetShareDetail"),
    startInternetShareButton: document.getElementById("startInternetShareButton"),
    stopInternetShareButton: document.getElementById("stopInternetShareButton"),
    shareLinkInput: document.getElementById("shareLinkInput"),
    copyShareLinkButton: document.getElementById("copyShareLinkButton"),
    shareQrImage: document.getElementById("shareQrImage"),
    shareSummary: document.getElementById("shareSummary"),
    shareDetail: document.getElementById("shareDetail"),
    shareUrlList: document.getElementById("shareUrlList"),
    stopShareButton: document.getElementById("stopShareButton")
  };

  const dayFormatter = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: "numeric"
  });
  const monthFormatter = new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric"
  });
  const showcaseTitleFormatter = new Intl.DateTimeFormat(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric"
  });
  const previewDateFormatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: "full",
    timeStyle: "short"
  });

  const state = {
    items: [],
    itemById: new Map(),
    sources: [],
    sourceById: new Map(),
    albums: [],
    sortedItems: [],
    groups: [],
    sections: [],
    mode: "showcase",
    showcaseIndex: 0,
    scanning: false,
    cancelScan: null,
    selectMode: false,
    selectedIds: new Set(),
    shareSelectedNext: false,
    renderQueued: false,
    layoutQueued: false,
    scrollSnapTimer: null,
    isSnapping: false,
    renderSignature: "",
    lastLayoutWidth: 0,
    rootName: "",
    desktop: {
      enabled: false,
      capabilities: null,
      pickerReplace: false,
      pickerPath: "",
      pickerParent: "",
      pickerEntries: [],
      selectedPaths: new Set(),
      refreshTimer: null,
      activeShare: null,
      internetShare: null,
      shareTimer: null,
      scanTimer: null,
      scan: null,
      librarySignature: ""
    },
    pendingFileMode: "append",
    scanPreviousByPath: new Map(),
    filters: {
      search: "",
      type: "all",
      dateFrom: "",
      dateTo: ""
    },
    scanStats: createEmptyStats(),
    activeItemId: null,
    previewPointerX: 0,
    originalUrls: new Map(),
    warmToken: 0
  };

  class ThumbnailCache {
    constructor(limit) {
      this.limit = limit;
      this.memory = new Map();
      this.pending = new Map();
      this.queue = [];
      this.active = 0;
      this.maxActive = THUMB_MAX_ACTIVE;
      this.dbPromise = openThumbDatabase();
      this.generated = 0;
      this.totalHint = 0;
    }

    async request(item, priority = "normal") {
      const cached = this.memory.get(item.id);
      if (cached) {
        cached.usedAt = performance.now();
        return cached.url;
      }

      const pending = this.pending.get(item.id);
      if (pending) {
        return pending.promise;
      }

      let taskResolve;
      let taskReject;
      const promise = new Promise((resolve, reject) => {
        taskResolve = resolve;
        taskReject = reject;
      });
      const task = {
        promise,
        item,
        priority,
        resolve: taskResolve,
        reject: taskReject
      };

      this.pending.set(item.id, task);
      if (priority === "high") {
        this.queue.unshift(task);
      } else {
        this.queue.push(task);
      }
      this.pump();
      return promise;
    }

    hasMemory(id) {
      return this.memory.has(id);
    }

    clearMemory() {
      for (const entry of this.memory.values()) {
        URL.revokeObjectURL(entry.url);
      }
      this.memory.clear();
      for (const task of this.queue) task.reject(new Error("Scan changed"));
      this.pending.clear();
      this.queue.length = 0;
      this.generated = 0;
      updateThumbStatus();
    }

    pump() {
      while (this.active < this.maxActive && this.queue.length) {
        const task = this.queue.shift();
        this.active += 1;
        this.runTask(task).finally(() => {
          this.active -= 1;
          this.pump();
        });
      }
      updateThumbStatus();
    }

    async runTask(task) {
      const { item } = task;
      try {
        let blob = await getStoredThumbnail(this.dbPromise, item);
        if (!blob) {
          blob = await createThumbnailBlob(item);
          await storeThumbnail(this.dbPromise, item, blob);
        }
        if (this.pending.get(item.id) !== task) return task.reject(new Error("Scan changed"));
        const url = URL.createObjectURL(blob);
        this.remember(item.id, url);
        this.generated += 1;
        task.resolve(url);
      } catch (error) {
        try {
          if (item.desktop && item.kind === "photo" && !item.isRaw) {
            const fallbackUrl = item.thumbUrl || item.mediaUrl;
            this.remember(item.id, fallbackUrl);
            task.resolve(fallbackUrl);
            return;
          }
          if (!item.file) {
            throw error;
          }
          if (item.kind === "video" || item.isRaw) {
            throw error;
          }
          const fallbackUrl = URL.createObjectURL(item.file);
          this.remember(item.id, fallbackUrl);
          task.resolve(fallbackUrl);
        } catch (fallbackError) {
          task.reject(fallbackError);
        }
      } finally {
        if (this.pending.get(item.id) === task) this.pending.delete(item.id);
        if (this.generated > 0 && this.generated % THUMB_DB_PRUNE_EVERY === 0) {
          pruneThumbnailDatabase(this.dbPromise).catch(() => {});
        }
        updateThumbStatus();
      }
    }

    remember(id, url) {
      this.memory.set(id, {
        url,
        usedAt: performance.now()
      });

      if (this.memory.size <= this.limit) {
        return;
      }

      const entries = Array.from(this.memory.entries()).sort((a, b) => a[1].usedAt - b[1].usedAt);
      const overage = Math.max(0, this.memory.size - this.limit);
      for (let index = 0; index < overage; index += 1) {
        const [oldId, entry] = entries[index];
        URL.revokeObjectURL(entry.url);
        this.memory.delete(oldId);
      }
    }
  }

  const thumbCache = new ThumbnailCache(THUMB_MEMORY_LIMIT);
  const libraryDbPromise = openLibraryDatabase();

  function openLibraryDatabase() {
    return new Promise(resolve => {
      if (!("indexedDB" in window)) {
        resolve(null);
        return;
      }
      const request = indexedDB.open(LIBRARY_DB_NAME, LIBRARY_DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("sources")) {
          database.createObjectStore("sources", { keyPath: "id" });
        }
        if (!database.objectStoreNames.contains("items")) {
          database.createObjectStore("items", { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
  }

  async function loadSavedLibrary() {
    const sources = await getAllRecords("sources");
    const items = await getAllRecords("items");
    state.sources = sources.map(source => ({
      ...source,
      status: source.kind === "handle" ? "Checking" : "Session only"
    }));
    state.sourceById = new Map(state.sources.map(source => [source.id, source]));
    state.items = items.map(recordToItem);
    rebuildItemIndex();
    state.rootName = formatLibraryName();
    renderSourcePanel();
  }

  function recordToItem(record) {
    const source = state.sourceById.get(record.sourceId);
    const item = {
      ...record,
      sourceName: record.sourceName || (source && source.name) || "Source",
      date: new Date(record.takenAt),
      file: null,
      live: false,
      favorite: Boolean(record.favorite),
      isRaw: Boolean(record.isRaw),
      isScreenshot: Boolean(record.isScreenshot)
    };
    item.path = `${item.sourceName}/${item.relativePath || item.name}`;
    item.color = item.color || colorFromString(item.id);
    return item;
  }

  function itemToRecord(item) {
    const {
      file,
      date,
      live,
      ...record
    } = item;
    return {
      ...record,
      takenAt: item.takenAt || (date ? date.getTime() : Date.now()),
      sourceName: item.sourceName || "Source"
    };
  }

  function sourceToRecord(source) {
    const { scanItemIds, ...record } = source;
    return record;
  }

  async function getAllRecords(storeName) {
    const db = await libraryDbPromise;
    if (!db) {
      return [];
    }
    return new Promise(resolve => {
      const transaction = db.transaction(storeName, "readonly");
      const request = transaction.objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
    });
  }

  async function putRecord(storeName, record) {
    const db = await libraryDbPromise;
    if (!db) {
      return;
    }
    return new Promise(resolve => {
      const transaction = db.transaction(storeName, "readwrite");
      const request = transaction.objectStore(storeName).put(record);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    });
  }

  async function saveItem(item) {
    await putRecord("items", itemToRecord(item));
  }

  async function persistBrowserScan(source, token) {
    const db = await libraryDbPromise;
    if (!db) return;
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(["sources", "items"], "readwrite");
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error || new Error("Library save interrupted"));
      try {
        const sources = transaction.objectStore("sources");
        const items = transaction.objectStore("items");
        if (token.replace) {
          sources.clear();
          items.clear();
        } else {
          for (const previous of state.scanPreviousByPath.values()) {
            if (!state.itemById.has(previous.id)) items.delete(previous.id);
          }
        }
        sources.put(sourceToRecord(source));
        for (const item of state.items) {
          if (item.sourceId === source.id) items.put(itemToRecord(item));
        }
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  }

  function rebuildItemIndex() {
    state.itemById = new Map(state.items.map(item => [item.id, item]));
  }

  async function init() {
    els.selectButton.addEventListener("click", () => chooseDirectory({ replace: true }));
    els.emptySelectButton.addEventListener("click", () => chooseDirectory({ replace: true }));
    els.addSourceButton.addEventListener("click", () => chooseDirectory({ replace: false }));
    els.rescanButton.addEventListener("click", rescanRememberedSources);
    els.shareButton.addEventListener("click", openShareDialog);
    els.fallbackButton.addEventListener("click", () => {
      state.pendingFileMode = "append";
      els.fileInput.click();
    });
    els.stopButton.addEventListener("click", stopScan);
    els.fileInput.addEventListener("change", handleFileInput);
    let searchTimer;
    els.searchInput.addEventListener("input", () => {
      state.filters.search = els.searchInput.value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(rebuildAndRender, 120);
    });
    els.typeFilter.addEventListener("change", () => {
      state.filters.type = els.typeFilter.value;
      rebuildAndRender();
    });
    els.dateFrom.addEventListener("change", () => {
      state.filters.dateFrom = els.dateFrom.value;
      rebuildAndRender();
    });
    els.dateTo.addEventListener("change", () => {
      state.filters.dateTo = els.dateTo.value;
      rebuildAndRender();
    });
    els.jumpSelect.addEventListener("change", jumpToSelectedGroup);
    els.selectModeButton.addEventListener("click", toggleSelectMode);
    els.favoriteSelectedButton.addEventListener("click", favoriteSelectedItems);
    els.albumSelectedButton.addEventListener("click", saveSelectedAlbum);
    document.getElementById("cancelAlbum").addEventListener("click", () => document.getElementById("albumDialog").close());
    els.shareSelectedButton.addEventListener("click", shareSelectedItems);
    els.clearSelectionButton.addEventListener("click", clearSelection);
    els.closeDesktopPicker.addEventListener("click", closeDesktopPicker);
    els.pickerCancelButton.addEventListener("click", closeDesktopPicker);
    els.pickerGoButton.addEventListener("click", () => browseDesktopPath(els.pickerPathInput.value));
    els.pickerSelectCurrentButton.addEventListener("click", selectCurrentDesktopPath);
    els.pickerUpButton.addEventListener("click", () => browseDesktopPath(state.desktop.pickerParent));
    els.pickerPathInput.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        browseDesktopPath(els.pickerPathInput.value);
      }
    });
    els.pickerUseButton.addEventListener("click", useDesktopSelection);
    els.closeShareDialog.addEventListener("click", closeShareDialog);
    els.startShareButton.addEventListener("click", startPhoneShare);
    els.startInternetShareButton.addEventListener("click", startInternetShare);
    els.stopInternetShareButton.addEventListener("click", stopInternetShare);
    els.copyShareLinkButton.addEventListener("click", copyShareLink);
    els.stopShareButton.addEventListener("click", stopPhoneShare);
    els.galleryScroll.addEventListener("scroll", handleGalleryScroll, { passive: true });
    els.galleryScroll.addEventListener("scrollend", handleGalleryScrollEnd, { passive: true });
    els.timeline.addEventListener("click", handleTimelineClick);
    els.timelineRail.addEventListener("click", handleTimelineRailClick);
    els.showcaseRail.addEventListener("click", handleShowcaseClick);
    els.showcasePrev.addEventListener("click", () => moveShowcase(-1));
    els.showcaseNext.addEventListener("click", () => moveShowcase(1));
    els.closeLightbox.addEventListener("click", closePreview);
    els.prevItem.addEventListener("click", () => movePreview(-1));
    els.nextItem.addEventListener("click", () => movePreview(1));
    els.lightbox.addEventListener("click", event => {
      if (event.target === els.lightbox) {
        closePreview();
      }
    });
    document.addEventListener("keydown", handleKeydown);

    for (const tab of els.tabs) {
      tab.addEventListener("click", () => setMode(tab.dataset.mode));
    }

    els.favoriteButton.addEventListener("click", () => toggleFavorite(state.activeItemId));
    els.openOriginalButton.addEventListener("click", () => openDesktopOriginal(state.activeItemId));
    els.revealButton.addEventListener("click", () => revealDesktopOriginal(state.activeItemId));
    els.lightboxMedia.addEventListener("pointerdown", handlePreviewPointerDown);
    els.lightboxMedia.addEventListener("pointerup", handlePreviewPointerUp);
    window.addEventListener("focus", checkSourceConnections);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        if (state.desktop.enabled) loadDesktopLibrary();
        else checkSourceConnections();
      }
    });

    if (!("showDirectoryPicker" in window)) {
      els.selectButton.textContent = "Browse Folder";
      els.emptySelectButton.textContent = "Browse Folder";
      els.addSourceButton.textContent = "Add Folder";
      els.fallbackButton.hidden = true;
    }

    const resizeObserver = new ResizeObserver(() => scheduleLayout());
    resizeObserver.observe(els.galleryScroll);

    await detectDesktopMode();
    if (state.desktop.enabled) {
      document.body.classList.add("desktop-mode");
      els.fallbackButton.hidden = true;
      els.shareButton.hidden = false;
      els.selectButton.textContent = "New Library";
      els.addSourceButton.textContent = "Add Source";
      await loadDesktopLibrary();
      await refreshPhoneShare();
      state.desktop.refreshTimer = window.setInterval(() => !document.hidden && loadDesktopLibrary(), 15000);
      state.desktop.scanTimer = window.setInterval(() => !document.hidden && refreshScanStatus(), 1500);
      state.desktop.shareTimer = window.setInterval(updateShareButtonState, 1000);
    } else {
      await loadSavedLibrary();
      await checkSourceConnections();
    }
    rebuildAndRender();
    updateScanUi();
  }

  async function detectDesktopMode() {
    try {
      const response = await fetch("/api/capabilities", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const capabilities = await response.json();
      state.desktop.enabled = Boolean(capabilities.desktop);
      state.desktop.capabilities = capabilities;
    } catch (error) {
      state.desktop.enabled = false;
    }
  }

  async function loadDesktopLibrary() {
    if (!state.desktop.enabled) {
      return;
    }
    try {
      const signature = state.desktop.librarySignature;
      const headers = signature ? { "If-None-Match": signature } : {};
      const response = await fetch("/api/library", { cache: "no-store", headers });
      if (response.status === 304) return;
      if (!response.ok) throw new Error("Library unavailable");
      const library = await response.json();
      if (signature !== state.desktop.librarySignature) return;
      applyDesktopLibrary(library);
      rebuildAndRender();
    } catch (error) {
      showScanMessage("Desktop offline");
    }
  }

  function applyDesktopLibrary(library) {
    state.desktop.librarySignature = '"' + library.updatedAt + '"';
    state.desktop.scan = library.scan || state.desktop.scan;
    state.sources = (library.sources || []).map(source => ({ ...source, kind: "desktop" }));
    state.sourceById = new Map(state.sources.map(source => [source.id, source]));
    state.albums = Array.isArray(library.albums) ? library.albums : [];
    state.items = (library.items || []).map(desktopRecordToItem);
    rebuildItemIndex();
    state.rootName = formatLibraryName();
    renderSourcePanel();
    updateStats();
  }

  async function refreshScanStatus() {
    if (!state.desktop.enabled) {
      return;
    }
    try {
      const previousActive = Boolean(state.desktop.scan && state.desktop.scan.active);
      const response = await fetch("/api/scan/status", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const payload = await response.json();
      state.desktop.scan = payload.scan || null;
      if (previousActive || state.desktop.scan?.active || state.desktop.scan?.queueDepth) updateScanUi();
      if (previousActive && state.desktop.scan && !state.desktop.scan.active) {
        await loadDesktopLibrary();
      }
    } catch (error) {
      // The full library refresh handles desktop offline state.
    }
  }

  function desktopRecordToItem(record) {
    const source = state.sourceById.get(record.sourceId);
    return {
      ...record,
      sourceName: record.sourceName || (source && source.name) || "Source",
      date: new Date(record.takenAt || record.date || Date.now()),
      file: null,
      desktop: true,
      live: record.live !== false && source?.status !== "Offline",
      favorite: Boolean(record.favorite),
      isRaw: Boolean(record.isRaw),
      isScreenshot: Boolean(record.isScreenshot),
      mediaUrl: record.mediaUrl || `/api/media?id=${encodeURIComponent(record.id)}`,
      thumbUrl: record.thumbUrl || `/api/thumb?id=${encodeURIComponent(record.id)}`,
      color: record.color || colorFromString(record.id)
    };
  }

  async function desktopPost(path, body) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || "Desktop request failed");
    }
    return response.json();
  }

  async function openDesktopPicker(options = { replace: false }) {
    state.desktop.pickerReplace = Boolean(options.replace);
    state.desktop.selectedPaths = new Set();
    els.desktopPickerTitle.textContent = options.replace ? "Start a new library" : "Add sources";
    els.desktopPickerSubtitle.textContent = "Select one or more drives or folders.";
    els.desktopPicker.hidden = false;
    await browseDesktopPath("");
    renderDesktopSelection();
  }

  function closeDesktopPicker() {
    els.desktopPicker.hidden = true;
  }

  async function browseDesktopPath(path) {
    try {
      const response = await fetch(`/api/browse?path=${encodeURIComponent(path || "")}`, { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const payload = await response.json();
      state.desktop.pickerPath = payload.path || "";
      state.desktop.pickerParent = payload.parent || "";
      state.desktop.pickerEntries = payload.entries || [];
      els.pickerPathInput.value = payload.path || "";
      els.pickerUpButton.disabled = !payload.parent;
      renderDesktopPickerList(state.desktop.pickerEntries);
    } catch (error) {
      showScanMessage("Picker failed");
    }
  }

  function renderDesktopPickerList(entries) {
    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "picker-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = state.desktop.selectedPaths.has(entry.path);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) {
          state.desktop.selectedPaths.add(entry.path);
        } else {
          state.desktop.selectedPaths.delete(entry.path);
        }
        renderDesktopSelection();
      });
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = entry.name || entry.path;
      button.dataset.path = entry.path;
      button.addEventListener("click", () => browseDesktopPath(entry.path));
      row.append(checkbox, button);
      fragment.appendChild(row);
    }
    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "picker-empty";
      empty.textContent = "No folders found.";
      fragment.appendChild(empty);
    }
    els.pickerList.replaceChildren(fragment);
  }

  function selectCurrentDesktopPath() {
    const path = els.pickerPathInput.value.trim();
    if (!path) {
      return;
    }
    if (state.desktop.selectedPaths.has(path)) {
      state.desktop.selectedPaths.delete(path);
    } else {
      state.desktop.selectedPaths.add(path);
    }
    renderDesktopSelection();
    renderDesktopPickerList(state.desktop.pickerEntries || []);
  }

  function renderDesktopSelection() {
    const fragment = document.createDocumentFragment();
    for (const sourcePath of state.desktop.selectedPaths) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "source-chip";
      chip.textContent = sourcePath;
      chip.addEventListener("click", () => {
        state.desktop.selectedPaths.delete(sourcePath);
        renderDesktopSelection();
        renderDesktopPickerList(state.desktop.pickerEntries || []);
      });
      fragment.appendChild(chip);
    }
    if (!state.desktop.selectedPaths.size) {
      const empty = document.createElement("span");
      empty.className = "source-empty";
      empty.textContent = "Nothing selected yet";
      fragment.appendChild(empty);
    }
    els.pickerSelection.replaceChildren(fragment);
    els.pickerUseButton.disabled = !state.desktop.selectedPaths.size;
  }

  async function useDesktopSelection() {
    const paths = Array.from(state.desktop.selectedPaths);
    if (!paths.length) {
      return;
    }
    closeDesktopPicker();
    showScanMessage("Scanning");
    await runDesktopScan("/api/sources", { paths, replace: state.desktop.pickerReplace });
  }

  async function rescanDesktopSource(source) {
    showScanMessage(`Rescanning ${source.name}`);
    await runDesktopScan("/api/source/rescan", { id: source.id });
  }

  async function runDesktopScan(endpoint, body) {
    try {
      const library = await desktopPost(endpoint, body);
      applyDesktopLibrary(library);
      rebuildAndRender();
      updateScanUi();
      if (library.scan?.skipped) showScanMessage(`${library.scan.skipped} files or folders could not be read`);
    } catch (error) {
      showScanMessage(error.message);
    }
  }

  async function toggleDesktopWatch(source) {
    const library = await desktopPost("/api/source/watch", {
      id: source.id,
      watching: !source.watching
    });
    applyDesktopLibrary(library);
    rebuildAndRender();
  }

  async function openDesktopSource(source) {
    await desktopPost("/api/source/open", { id: source.id }).catch(error => showScanMessage(error.message));
  }

  async function revealDesktopSource(source) {
    await desktopPost("/api/source/reveal", { id: source.id }).catch(error => showScanMessage(error.message));
  }

  async function openShareDialog() {
    if (!state.desktop.enabled) {
      showScanMessage("Phone Share needs desktop mode");
      return;
    }
    els.shareScopeSelect.value = state.shareSelectedNext || state.selectedIds.size ? "selected" : "all";
    els.shareDateFrom.value = state.filters.dateFrom;
    els.shareDateTo.value = state.filters.dateTo;
    els.startShareButton.textContent = state.desktop.activeShare ? "Regenerate Link" : "Start Share";
    els.shareDialog.hidden = false;
    await refreshPhoneShare();
  }

  function closeShareDialog() {
    els.shareDialog.hidden = true;
  }

  async function refreshPhoneShare() {
    try {
      const response = await fetch("/api/share/status", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const payload = await response.json();
      state.desktop.activeShare = (payload.shares || [])[0] || null;
      state.desktop.internetShare = payload.internetShare || null;
      renderPhoneShare();
      updateShareButtonState();
    } catch (error) {
      showScanMessage("Share status unavailable");
    }
  }

  async function startPhoneShare() {
    if (!state.items.length) {
      showScanMessage("Scan a library first");
      return;
    }
    els.startShareButton.disabled = true;
    try {
      const previousShare = state.desktop.activeShare;
      const shareOptions = buildShareOptions();
      const payload = await desktopPost("/api/share/start", {
        ...shareOptions,
        expiresInMinutes: Number(els.shareExpirySelect.value || 60),
        pin: els.sharePinInput.value.trim(),
        allowDownloads: els.shareDownloadToggle.checked,
        hideFileNames: els.shareHideFileNamesToggle.checked,
        hideSourceNames: els.shareHideSourceToggle.checked,
        hideRelativePaths: els.shareHideSourceToggle.checked,
        hideCamera: els.shareHideMetadataToggle.checked,
        hideGps: els.shareHideMetadataToggle.checked
      });
      state.desktop.activeShare = payload.share;
      if (previousShare) {
        const stopped = await desktopPost("/api/share/stop", { id: previousShare.id });
        state.desktop.internetShare = stopped.internetShare;
      }
      state.shareSelectedNext = false;
      els.sharePinInput.value = "";
      renderPhoneShare();
      updateShareButtonState();
      showScanMessage("Phone Share started");
    } catch (error) {
      showScanMessage(error.message);
    } finally {
      els.startShareButton.disabled = false;
    }
  }

  async function stopPhoneShare() {
    if (!state.desktop.activeShare) {
      return;
    }
    try {
      await desktopPost("/api/share/stop", { id: state.desktop.activeShare.id });
      state.desktop.activeShare = null;
      state.desktop.internetShare = null;
      renderPhoneShare();
      updateShareButtonState();
      showScanMessage("Phone Share stopped");
    } catch (error) {
      showScanMessage(error.message);
    }
  }

  async function startInternetShare() {
    const share = state.desktop.activeShare;
    if (!share) {
      showScanMessage("Start a Phone Share first");
      return;
    }
    if (!share.hasPin) {
      showScanMessage("Internet Share needs a PIN. Regenerate with a PIN first.");
      return;
    }
    els.startInternetShareButton.disabled = true;
    els.internetShareDetail.textContent = "Starting Cloudflare Quick Tunnel...";
    try {
      const payload = await desktopPost("/api/internet-share/start", { shareId: share.id });
      state.desktop.internetShare = payload.internetShare;
      state.desktop.activeShare = payload.share || state.desktop.activeShare;
      renderPhoneShare();
      showScanMessage("Internet link ready");
    } catch (error) {
      state.desktop.internetShare = {
        status: "error",
        lastError: error.message
      };
      renderPhoneShare();
      showScanMessage(error.message);
    } finally {
      els.startInternetShareButton.disabled = false;
    }
  }

  async function stopInternetShare() {
    els.stopInternetShareButton.disabled = true;
    try {
      const payload = await desktopPost("/api/internet-share/stop", {});
      state.desktop.internetShare = payload.internetShare;
      await refreshPhoneShare();
      showScanMessage("Internet link stopped");
    } catch (error) {
      showScanMessage(error.message);
    } finally {
      els.stopInternetShareButton.disabled = false;
    }
  }

  async function copyShareLink() {
    const link = els.shareLinkInput.value;
    if (!link) {
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      showScanMessage("Share link copied");
    } catch (error) {
      els.shareLinkInput.select();
      showScanMessage("Select the link to copy");
    }
  }

  function renderPhoneShare() {
    const share = state.desktop.activeShare;
    els.activeSharePanel.hidden = !share;
    els.startShareButton.textContent = share ? "Regenerate Link" : "Start Share";
    if (!share) {
      els.shareLinkInput.value = "";
      els.shareQrImage.removeAttribute("src");
      els.shareSummary.textContent = "No active share";
      els.shareDetail.textContent = "Start a share to create a phone link.";
      els.shareUrlList.replaceChildren();
      renderInternetShare();
      return;
    }
    els.shareLinkInput.value = share.primaryUrl || "";
    els.shareQrImage.src = `${share.qrUrl}&t=${Date.now()}`;
    const privacyCount = Object.values(share.privacy || {}).filter(Boolean).length;
    els.shareSummary.textContent = `${compactNumber(share.itemCount)} items shared${share.hasPin ? " with PIN" : ""}${privacyCount ? " / privacy on" : ""}`;
    els.shareDetail.textContent = share.internetActive
      ? `Expires ${formatRelativeExpiry(share.expiresAt)}. Downloads ${share.allowDownloads ? "enabled" : "disabled"}. Works outside Wi-Fi while Photu stays open.`
      : `Expires ${formatRelativeExpiry(share.expiresAt)}. Downloads ${share.allowDownloads ? "enabled" : "disabled"}. Same Wi-Fi unless you start Internet Link.`;
    const fragment = document.createDocumentFragment();
    for (const url of share.urls || []) {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = url;
      fragment.appendChild(link);
    }
    els.shareUrlList.replaceChildren(fragment);
    renderInternetShare();
    updateShareButtonState();
  }

  function renderInternetShare() {
    const share = state.desktop.activeShare;
    const tunnel = state.desktop.internetShare;
    const active = tunnel && tunnel.active && tunnel.url;
    els.startInternetShareButton.hidden = Boolean(active);
    els.stopInternetShareButton.hidden = !active;
    els.startInternetShareButton.disabled = !share || !share.hasPin || (tunnel && tunnel.status === "starting");
    els.stopInternetShareButton.disabled = tunnel && tunnel.status === "starting";

    if (!share) {
      els.internetShareDetail.textContent = "Start a PIN-protected share first, then publish it outside your Wi-Fi.";
      return;
    }
    if (!share.hasPin) {
      els.internetShareDetail.textContent = "Internet links require a PIN. Enter a PIN and regenerate the share.";
      return;
    }
    if (active) {
      els.internetShareDetail.textContent = `Public Cloudflare link active. Anyone with the link still needs the PIN.`;
      return;
    }
    if (tunnel && tunnel.status === "starting") {
      els.internetShareDetail.textContent = "Starting Cloudflare Quick Tunnel...";
      return;
    }
    if (tunnel && tunnel.status === "error" && tunnel.lastError) {
      els.internetShareDetail.textContent = tunnel.lastError;
      return;
    }
    els.internetShareDetail.textContent = "Create a temporary public HTTPS link through Cloudflare Quick Tunnel.";
  }

  function buildShareOptions() {
    const scope = els.shareScopeSelect.value;
    const options = {
      mediaType: els.shareMediaSelect.value,
      dateFrom: els.shareDateFrom.value,
      dateTo: els.shareDateTo.value,
      favoriteOnly: scope === "favorites"
    };
    if (scope === "selected") {
      options.itemIds = Array.from(state.selectedIds);
      if (!options.itemIds.length) {
        throw new Error("Select items first");
      }
    } else if (scope === "current") {
      options.itemIds = state.sortedItems.map(item => item.id);
    }
    return options;
  }

  function updateShareButtonState() {
    if (!els.shareButton || els.shareButton.hidden) {
      return;
    }
    const share = state.desktop.activeShare;
    if (!share) {
      els.shareButton.textContent = "Phone Share";
      els.shareButton.classList.remove("active-share");
      return;
    }
    els.shareButton.textContent = `Sharing ${formatRelativeExpiry(share.expiresAt)}`;
    els.shareButton.classList.add("active-share");
  }

  function formatRelativeExpiry(value) {
    const expiresAt = Date.parse(value);
    if (!Number.isFinite(expiresAt)) {
      return "soon";
    }
    const minutes = Math.max(0, Math.round((expiresAt - Date.now()) / 60000));
    if (minutes >= 90) {
      return `in ${Math.round(minutes / 60)} hours`;
    }
    return `in ${Math.max(1, minutes)} minutes`;
  }

  async function chooseDirectory(options = { replace: false }) {
    if (state.desktop.enabled) {
      await openDesktopPicker(options);
      return;
    }
    if (!("showDirectoryPicker" in window)) {
      state.pendingFileMode = options.replace ? "replace" : "append";
      els.fileInput.click();
      return;
    }

    try {
      const directoryHandle = await window.showDirectoryPicker({
        id: "photu-library",
        mode: "read"
      });
      await startHandleScan(directoryHandle, options);
    } catch (error) {
      if (error && error.name !== "AbortError") {
        showScanMessage("Picker closed");
      }
    }
  }

  function handleFileInput() {
    const files = Array.from(els.fileInput.files || []);
    if (!files.length) {
      return;
    }
    startFileListScan(files, { replace: state.pendingFileMode === "replace" });
    state.pendingFileMode = "append";
    els.fileInput.value = "";
  }

  async function startHandleScan(handle, options) {
    const name = handle.name || "Drive";
    await scanHandleSource({ id: createSourceId(name), name, kind: "handle", handle, addedAt: Date.now() }, options);
  }

  async function scanHandleSource(source, options = {}) {
    if (state.scanning) return;
    const permission = await ensureHandlePermission(source.handle, true);
    if (permission !== "granted") {
      source.status = "Reconnect";
      showScanMessage("Permission needed");
      renderSourcePanel();
      return;
    }
    if (state.scanning) return;
    const token = prepareSourceScan(source, options);
    try {
      await walkDirectoryHandle(source.handle, source, "", token);
    } catch {
      token.cancelled = true;
      token.error = "Scan interrupted";
    }
    await finishScan(token);
    return !token.cancelled;
  }

  async function rescanRememberedSources() {
    if (state.desktop.enabled) {
      showScanMessage("Rescanning");
      await runDesktopScan("/api/rescan", {});
      return;
    }
    const remembered = state.sources.filter(source => source.kind === "handle" && source.handle);
    if (!remembered.length) {
      showScanMessage("No remembered drives");
      return;
    }
    for (const source of remembered) {
      if (state.scanning) {
        return;
      }
      if (!await scanHandleSource(source)) break;
    }
  }

  async function startFileListScan(files, options = { replace: false }) {
    if (state.scanning || !files.length) return;
    const rootName = inferRootName(files);
    const source = { id: createSourceId(rootName), name: rootName, kind: "files", addedAt: Date.now() };
    const token = prepareSourceScan(source, options);

    for (let index = 0; index < files.length; index += 1) {
      if (token.cancelled) {
        break;
      }

      const file = files[index];
      const path = normalizeRelativePath(file.webkitRelativePath || file.name, rootName);
      if (isSupportedFile(file.name)) {
        await addMediaFile(file, path, source, token);
      } else {
        state.scanStats.skipped += 1;
      }

      if (index % 24 === 0) {
        updateScanUi();
        await yieldToBrowser();
      }
    }

    await finishScan(token);
  }

  function prepareSourceScan(source, { replace = false }) {
    const token = {
      cancelled: false,
      sourceId: source.id,
      replace,
      previousSources: state.sources,
      previousItems: state.items
    };
    state.cancelScan = token;
    state.scanning = true;
    state.sources = replace ? [] : state.sources.filter(entry => entry.id !== source.id);
    state.sources.push({ ...source, status: "Scanning" });
    state.sourceById = new Map(state.sources.map(entry => [entry.id, entry]));
    if (replace) state.items = [];
    thumbCache.clearMemory();
    state.rootName = formatLibraryName();
    state.scanPreviousByPath = new Map(
      state.items
        .filter(item => item.sourceId === source.id)
        .map(item => [item.relativePath, item])
    );
    state.items = state.items.filter(item => item.sourceId !== source.id);
    rebuildItemIndex();
    state.sortedItems = [];
    state.groups = [];
    state.sections = [];
    state.showcaseIndex = 0;
    state.scanStats = createEmptyStats();
    state.activeItemId = null;
    state.sourceById.get(source.id).itemCount = 0;
    state.warmToken += 1;
    for (const url of state.originalUrls.values()) {
      URL.revokeObjectURL(url);
    }
    state.originalUrls.clear();
    els.galleryScroll.scrollTop = 0;
    showGallery();
    renderSourcePanel();
    updateStats();
    updateScanUi();
    return token;
  }

  function stopScan() {
    if (state.desktop.enabled && state.desktop.scan?.active) {
      desktopPost("/api/scan/cancel", {}).catch(error => showScanMessage(error.message));
      return;
    }
    if (state.cancelScan) {
      state.cancelScan.cancelled = true;
    }
  }

  async function finishScan(token) {
    if (state.cancelScan !== token) {
      return;
    }
    const source = state.sourceById.get(token.sourceId);
    els.stopButton.hidden = true;
    if (!token.cancelled && source) {
      source.status = source.kind === "files" ? "Session only" : "Ready";
      source.lastScanned = Date.now();
      source.itemCount = state.items.filter(item => item.sourceId === source.id).length;
      try {
        await persistBrowserScan(source, token);
      } catch {
        token.error = "Could not save the scan. Previous library restored.";
        token.cancelled = true;
      }
    }
    if (token.cancelled) {
      state.items = token.previousItems;
      state.sources = token.previousSources;
      state.sourceById = new Map(state.sources.map(entry => [entry.id, entry]));
      rebuildItemIndex();
    }
    state.scanning = false;
    state.cancelScan = null;
    state.scanStats.finishedAt = Date.now();
    state.scanPreviousByPath = new Map();
    state.rootName = formatLibraryName();
    rebuildAndRender();
    renderSourcePanel();
    updateScanUi();
    if (token.cancelled) showScanMessage(token.error || "Scan stopped");
    startThumbnailWarmer();
  }

  async function walkDirectoryHandle(directoryHandle, source, path, token) {
    if (token.cancelled) {
      return;
    }

    state.scanStats.folders += 1;
    const entries = directoryHandle.entries();
    for await (const [name, handle] of entries) {
      if (token.cancelled) {
        return;
      }

      const childPath = path ? `${path}/${name}` : name;
      if (handle.kind === "directory") {
        if (!SKIP_DIRECTORIES.has(name)) {
          await walkDirectoryHandle(handle, source, childPath, token);
        }
      } else if (handle.kind === "file") {
        if (isSupportedFile(name)) {
          try {
            const file = await handle.getFile();
            await addMediaFile(file, childPath, source, token);
          } catch (error) {
            const previous = state.scanPreviousByPath.get(childPath);
            if (previous) {
              state.items.push(previous);
              state.itemById.set(previous.id, previous);
            }
            state.scanStats.skipped += 1;
          }
        } else {
          state.scanStats.skipped += 1;
        }
      }

      state.scanStats.visited += 1;
      if (state.scanStats.visited % 28 === 0) {
        updateScanUi();
        await yieldToBrowser();
      }
    }
  }

  async function addMediaFile(file, path, source, token) {
    if (token.cancelled || !file || file.size === 0) {
      return;
    }

    const previous = state.scanPreviousByPath && state.scanPreviousByPath.get(path);
    const unchanged = previous && previous.size === file.size && previous.lastModified === (file.lastModified || 0);
    const item = unchanged
      ? reviveScannedItem(previous, file, source)
      : await createMediaItem(file, path, source);
    if (token.cancelled) {
      return;
    }

    if (previous) item.favorite = previous.favorite;
    state.items.push(item);
    state.itemById.set(item.id, item);
    state.scanStats.media += 1;
    if (item.kind === "video") {
      state.scanStats.videos += 1;
    } else {
      state.scanStats.photos += 1;
    }

    scheduleLayout();
  }

  async function createMediaItem(file, path, source) {
    const extension = getExtension(file.name);
    const kind = VIDEO_EXTENSIONS.has(extension) ? "video" : "photo";
    const metadata = await extractMediaMetadata(file);
    const fallbackDate = file.lastModified ? new Date(file.lastModified) : new Date();
    const date = metadata.date || fallbackDate;
    const id = stableId(source.id, path);

    return {
      id,
      sourceId: source.id,
      sourceName: source.name,
      file,
      name: file.name,
      path: `${source.name}/${path}`,
      relativePath: path,
      kind,
      size: file.size,
      lastModified: file.lastModified || 0,
      type: file.type,
      extension,
      isRaw: RAW_EXTENSIONS.has(extension),
      isScreenshot: isScreenshotName(file.name, path),
      favorite: false,
      date,
      takenAt: date.getTime(),
      dateSource: metadata.source || "Modified",
      camera: metadata.camera || "",
      gps: metadata.gps || null,
      color: colorFromString(id)
    };
  }

  function reviveScannedItem(previous, file, source) {
    return {
      ...previous,
      sourceName: source.name,
      file,
      live: true,
      date: new Date(previous.takenAt),
      path: `${source.name}/${previous.relativePath}`
    };
  }

  function extractMediaMetadata(file) {
    return readMediaMetadata(file.name, file.size, file.lastModified, async (offset, length) =>
      new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()));
  }

  function rebuildAndRender() {
    state.renderQueued = false;
    state.layoutQueued = false;
    state.renderSignature = "";
    rebuildGroups();
    pruneSelection();
    renderJumpOptions();
    updateStageVisibility();
    if (state.mode === "showcase") {
      renderShowcase();
    } else if (state.mode === "map") {
      renderMapView();
    } else {
      computeLayout();
      renderVirtualTimeline();
    }
    updateStageVisibility();
    updateStats();
    updateSelectionUi();
    renderTimelineRail();
  }

  function scheduleLayout() {
    if (state.layoutQueued) {
      return;
    }
    state.layoutQueued = true;
    requestAnimationFrame(rebuildAndRender);
  }

  function scheduleRender() {
    if (state.renderQueued) {
      return;
    }
    state.renderQueued = true;
    requestAnimationFrame(() => {
      state.renderQueued = false;
      if (state.mode === "showcase") {
        renderShowcase();
      } else if (state.mode === "map") {
        renderMapView();
      } else {
        renderVirtualTimeline();
      }
    });
  }

  function handleGalleryScroll() {
    scheduleRender();
    scheduleGridSnap();
  }

  function handleGalleryScrollEnd() {
    window.clearTimeout(state.scrollSnapTimer);
    if (!window.matchMedia("(max-width: 900px)").matches) snapGridScroll();
  }

  function rebuildGroups() {
    const sorted = getFilteredItems().sort((a, b) => {
      if (b.takenAt !== a.takenAt) {
        return b.takenAt - a.takenAt;
      }
      return a.name.localeCompare(b.name);
    });
    state.sortedItems = sorted;

    if (!sorted.length) {
      state.groups = [];
      return;
    }

    if (state.filters.type === "duplicates" || state.filters.type === "similar") {
      const field = state.filters.type === "duplicates" ? "duplicateGroup" : "similarGroup";
      const label = state.filters.type === "duplicates" ? "Duplicate set" : "Similar set";
      const grouped = new Map();
      for (const item of sorted) {
        if (!grouped.has(item[field])) {
          grouped.set(item[field], []);
        }
        grouped.get(item[field]).push(item);
      }
      let index = 1;
      state.groups = Array.from(grouped.entries()).map(([key, items]) => ({
        key,
        label: `${label} ${index++}`,
        sublabel: `${items.length} items / ${formatRange(items)}`,
        items
      }));
      return;
    }

    if (state.mode === "all") {
      state.groups = [
        {
          key: "all",
          label: "All Photos",
          sublabel: formatRange(sorted),
          items: sorted
        }
      ];
      return;
    }

    if (state.mode === "albums") {
      const byId = new Map(sorted.map(item => [item.id, item]));
      const savedGroups = state.albums
        .map(album => ({
          key: album.id,
          label: album.name,
          sublabel: `${compactNumber(album.itemCount || (album.itemIds || []).length)} saved`,
          items: (album.itemIds || []).map(id => byId.get(id)).filter(Boolean)
        }))
        .filter(group => group.items.length);
      state.groups = buildSmartAlbumGroups(sorted).concat(savedGroups);
      return;
    }

    const groups = [];
    const byKey = new Map();
    for (const item of sorted) {
      const key = groupKey(item.date, state.mode);
      let group = byKey.get(key);
      if (!group) {
        group = {
          key,
          label: groupLabel(item.date, state.mode),
          sublabel: groupSublabel(item.date, state.mode),
          items: []
        };
        byKey.set(key, group);
        groups.push(group);
      }
      group.items.push(item);
    }
    state.groups = groups;
  }

  function getFilteredItems() {
    const searchQuery = parseSearchQuery(state.filters.search);
    const type = state.filters.type;
    const fromTime = state.filters.dateFrom ? new Date(`${state.filters.dateFrom}T00:00:00`).getTime() : null;
    const toTime = state.filters.dateTo ? new Date(`${state.filters.dateTo}T23:59:59.999`).getTime() : null;

    return state.items.filter(item => {
      if (fromTime && item.takenAt < fromTime) {
        return false;
      }
      if (toTime && item.takenAt > toTime) {
        return false;
      }
      if (type === "photos" && item.kind !== "photo") {
        return false;
      }
      if (type === "videos" && item.kind !== "video") {
        return false;
      }
      if (type === "screenshots" && !item.isScreenshot) {
        return false;
      }
      if (type === "raw" && !item.isRaw) {
        return false;
      }
      if (type === "favorites" && !item.favorite) {
        return false;
      }
      if (type === "gps" && !item.gps) {
        return false;
      }
      if (type === "duplicates" && !item.duplicateGroup) {
        return false;
      }
      if (type === "similar" && !item.similarGroup) {
        return false;
      }
      if (!matchesSearchQuery(item, searchQuery)) {
        return false;
      }
      return true;
    });
  }

  function parseSearchQuery(value) {
    const tokens = String(value || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const query = {
      raw: tokens.join(" "),
      text: "",
      kind: "",
      year: null,
      month: null,
      rawOnly: false,
      screenshotOnly: false,
      favoriteOnly: false,
      gpsOnly: false,
      duplicateOnly: false,
      similarOnly: false
    };
    if (!tokens.length) {
      return query;
    }
    const text = [];
    for (const token of tokens) {
      const clean = token.replace(/^[#:,]+|[#:,]+$/g, "");
      if (/^(19|20)\d{2}$/.test(clean)) {
        query.year = Number(clean);
        continue;
      }
      const month = monthIndex(clean);
      if (month !== null) {
        query.month = month;
        continue;
      }
      if (["photo", "photos", "image", "images", "pic", "pics"].includes(clean)) {
        query.kind = "photo";
        continue;
      }
      if (["video", "videos", "movie", "movies", "clip", "clips"].includes(clean)) {
        query.kind = "video";
        continue;
      }
      if (["raw", "raws"].includes(clean)) {
        query.rawOnly = true;
        continue;
      }
      if (["screenshot", "screenshots", "screen"].includes(clean)) {
        query.screenshotOnly = true;
        continue;
      }
      if (["favorite", "favorites", "favourite", "favourites", "starred"].includes(clean)) {
        query.favoriteOnly = true;
        continue;
      }
      if (["gps", "geo", "map", "maps", "location", "locations"].includes(clean)) {
        query.gpsOnly = true;
        continue;
      }
      if (["duplicate", "duplicates", "dupe", "dupes"].includes(clean)) {
        query.duplicateOnly = true;
        continue;
      }
      if (["similar", "match", "matches"].includes(clean)) {
        query.similarOnly = true;
        continue;
      }
      text.push(clean);
    }
    query.text = text.join(" ");
    return query;
  }

  function monthIndex(token) {
    const months = [
      ["jan", "january"],
      ["feb", "february"],
      ["mar", "march"],
      ["apr", "april"],
      ["may"],
      ["jun", "june"],
      ["jul", "july"],
      ["aug", "august"],
      ["sep", "sept", "september"],
      ["oct", "october"],
      ["nov", "november"],
      ["dec", "december"]
    ];
    const index = months.findIndex(names => names.includes(token));
    return index >= 0 ? index : null;
  }

  function matchesSearchQuery(item, query) {
    if (!query || !query.raw) {
      return true;
    }
    if (query.kind && item.kind !== query.kind) {
      return false;
    }
    if (query.year && item.date.getFullYear() !== query.year) {
      return false;
    }
    if (query.month !== null && item.date.getMonth() !== query.month) {
      return false;
    }
    if (query.rawOnly && !item.isRaw) {
      return false;
    }
    if (query.screenshotOnly && !item.isScreenshot) {
      return false;
    }
    if (query.favoriteOnly && !item.favorite) {
      return false;
    }
    if (query.gpsOnly && !item.gps) {
      return false;
    }
    if (query.duplicateOnly && !item.duplicateGroup) {
      return false;
    }
    if (query.similarOnly && !item.similarGroup) {
      return false;
    }
    if (!query.text) {
      return true;
    }
    const haystack = [
      item.name,
      item.path,
      item.relativePath,
      item.extension,
      item.kind,
      item.camera,
      item.sourceName,
      item.dateSource,
      item.date.getFullYear(),
      monthFormatter.format(item.date),
      dayFormatter.format(item.date)
    ].join(" ").toLowerCase();
    return haystack.includes(query.text);
  }

  function renderJumpOptions() {
    const currentValue = els.jumpSelect.value;
    const fragment = document.createDocumentFragment();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Jump to date";
    fragment.appendChild(placeholder);
    for (const section of state.groups) {
      const option = document.createElement("option");
      option.value = section.key;
      option.textContent = `${section.label} (${section.items.length})`;
      fragment.appendChild(option);
    }
    els.jumpSelect.replaceChildren(fragment);
    els.jumpSelect.value = state.groups.some(group => group.key === currentValue) ? currentValue : "";
    els.jumpSelect.disabled = !state.groups.length || state.mode === "map";
  }

  function jumpToSelectedGroup() {
    const key = els.jumpSelect.value;
    if (!key) {
      return;
    }
    if (state.mode === "showcase") {
      const group = state.groups.find(item => item.key === key);
      const target = group && group.items[0];
      const index = target ? state.sortedItems.findIndex(item => item.id === target.id) : -1;
      if (index >= 0) {
        state.showcaseIndex = index;
        renderShowcase();
      }
      return;
    }
    const section = state.sections.find(item => item.group.key === key);
    if (section) {
      scrollGalleryTo(section.top);
    }
  }

  function buildSmartAlbumGroups(items) {
    const now = new Date();
    const thisMonth = now.getMonth();
    const thisYear = now.getFullYear();
    const definitions = [
      {
        key: "smart-this-month",
        label: "This Month",
        test: item => item.date.getMonth() === thisMonth && item.date.getFullYear() === thisYear
      },
      {
        key: "smart-favorites",
        label: "Favorites",
        test: item => item.favorite
      },
      {
        key: "smart-videos",
        label: "Videos",
        test: item => item.kind === "video"
      },
      {
        key: "smart-screenshots",
        label: "Screenshots",
        test: item => item.isScreenshot
      },
      {
        key: "smart-raw",
        label: "RAW Files",
        test: item => item.isRaw
      },
      {
        key: "smart-location",
        label: "With Location",
        test: item => item.gps
      },
      {
        key: "smart-whatsapp",
        label: "WhatsApp",
        test: item => [item.name, item.relativePath, item.path, item.sourceName].join(" ").toLowerCase().includes("whatsapp")
      },
      {
        key: "smart-large",
        label: "Large Files",
        test: item => item.size >= 50 * 1024 * 1024
      },
      {
        key: "smart-duplicates",
        label: "Duplicate Review",
        test: item => item.duplicateGroup
      },
      {
        key: "smart-similar",
        label: "Similar Review",
        test: item => item.similarGroup
      }
    ];
    return definitions
      .map(definition => {
        const groupItems = items.filter(definition.test);
        return {
          key: definition.key,
          label: definition.label,
          sublabel: `${compactNumber(groupItems.length)} smart / ${formatRange(groupItems)}`,
          smart: true,
          items: groupItems
        };
      })
      .filter(group => group.items.length);
  }

  function handleTimelineRailClick(event) {
    const button = event.target.closest("button[data-key]");
    if (!button) {
      return;
    }
    els.jumpSelect.value = button.dataset.key;
    jumpToSelectedGroup();
  }

  function renderTimelineRail() {
    if (!els.timelineRail) {
      return;
    }
    const showRail = !els.galleryStage.hidden && state.mode !== "showcase" && state.mode !== "map" && state.groups.length > 1;
    els.timelineRail.hidden = !showRail;
    if (!showRail) {
      els.timelineRail.replaceChildren();
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const group of state.groups) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.key = group.key;
      button.textContent = railLabel(group.label);
      button.title = `${group.label} / ${group.items.length} items`;
      fragment.appendChild(button);
    }
    els.timelineRail.replaceChildren(fragment);
  }

  function railLabel(label) {
    if (state.mode === "years") {
      return label;
    }
    if (state.mode === "albums") {
      return String(label || "Album").slice(0, 2).toUpperCase();
    }
    const parts = String(label || "").split(" ");
    return parts[0] ? parts[0].slice(0, 3) : label;
  }

  function toggleSelectMode(force) {
    state.selectMode = typeof force === "boolean" ? force : !state.selectMode;
    if (!state.selectMode) {
      state.selectedIds.clear();
    }
    document.body.classList.toggle("select-mode", state.selectMode);
    updateSelectionUi();
    state.renderSignature = "";
    scheduleRender();
  }

  function toggleItemSelection(id) {
    if (!id) {
      return;
    }
    if (state.selectedIds.has(id)) {
      state.selectedIds.delete(id);
    } else {
      state.selectedIds.add(id);
    }
    updateSelectionUi();
    state.renderSignature = "";
    scheduleRender();
  }

  function clearSelection() {
    state.selectedIds.clear();
    updateSelectionUi();
    state.renderSignature = "";
    scheduleRender();
  }

  function pruneSelection() {
    for (const id of Array.from(state.selectedIds)) {
      if (!state.itemById.has(id)) {
        state.selectedIds.delete(id);
      }
    }
  }

  function updateSelectionUi() {
    const count = state.selectedIds.size;
    els.selectionBar.hidden = !state.selectMode && !count;
    els.selectionCount.textContent = `${compactNumber(count)} selected`;
    els.selectModeButton.textContent = state.selectMode ? "Done" : "Select";
    els.favoriteSelectedButton.disabled = !count;
    els.albumSelectedButton.disabled = !count || !state.desktop.enabled;
    els.shareSelectedButton.disabled = !count || !state.desktop.enabled;
    els.clearSelectionButton.disabled = !count;
  }

  async function favoriteSelectedItems() {
    const ids = Array.from(state.selectedIds);
    if (!ids.length) {
      return;
    }
    showScanMessage("Favoriting selected");
    try {
      if (state.desktop.enabled) await desktopPost("/api/favorites", { ids, favorite: true });
      for (const id of ids) {
        const item = state.itemById.get(id);
        if (!item || item.favorite) continue;
        item.favorite = true;
        if (!state.desktop.enabled) await saveItem(item);
      }
      clearSelection();
      rebuildAndRender();
      showScanMessage("Ready");
    } catch (error) {
      showScanMessage(error.message);
    }
  }

  async function shareSelectedItems() {
    if (!state.selectedIds.size) {
      return;
    }
    state.shareSelectedNext = true;
    await openShareDialog();
    els.shareScopeSelect.value = "selected";
  }

  function askAlbumName(value) {
    const dialog = document.getElementById("albumDialog");
    const input = dialog.querySelector("input");
    input.value = value;
    dialog.returnValue = "";
    return new Promise(resolve => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "save" ? input.value.trim() : ""), { once: true });
      dialog.showModal();
      input.select();
    });
  }

  async function saveSelectedAlbum() {
    if (!state.desktop.enabled || !state.selectedIds.size) {
      return;
    }
    const name = await askAlbumName(`Album ${new Date().toLocaleDateString()}`);
    if (!name) {
      return;
    }
    try {
      const payload = await desktopPost("/api/albums", {
        name,
        itemIds: Array.from(state.selectedIds)
      });
      state.albums = payload.albums || state.albums;
      clearSelection();
      setMode("albums");
      rebuildAndRender();
      showScanMessage("Album saved");
    } catch (error) {
      showScanMessage(error.message);
    }
  }

  async function deleteAlbum(id) {
    if (!state.desktop.enabled || !id) {
      return;
    }
    const album = state.albums.find(entry => entry.id === id);
    const albumName = album ? album.name : "this album";
    if (!window.confirm(`Delete "${albumName}"? The original files will stay untouched.`)) {
      return;
    }
    try {
      const payload = await desktopPost("/api/album/delete", { id });
      state.albums = payload.albums || state.albums.filter(entry => entry.id !== id);
      rebuildAndRender();
      showScanMessage("Album deleted");
    } catch (error) {
      showScanMessage(error.message);
    }
  }

  async function renameAlbum(id) {
    const album = state.albums.find(entry => entry.id === id);
    if (!album) {
      return;
    }
    const name = await askAlbumName(album.name);
    if (!name || name.trim() === album.name) {
      return;
    }
    await saveAlbumRecord({
      ...album,
      name: name.trim(),
      itemIds: album.itemIds || []
    }, "Album renamed");
  }

  async function addSelectedToAlbum(id) {
    const album = state.albums.find(entry => entry.id === id);
    if (!album || !state.selectedIds.size) {
      return;
    }
    const itemIds = Array.from(new Set([...(album.itemIds || []), ...Array.from(state.selectedIds)]));
    await saveAlbumRecord({ ...album, itemIds }, "Selected items added");
    clearSelection();
  }

  async function removeSelectedFromAlbum(id) {
    const album = state.albums.find(entry => entry.id === id);
    if (!album || !state.selectedIds.size) {
      return;
    }
    const selected = state.selectedIds;
    const itemIds = (album.itemIds || []).filter(itemId => !selected.has(itemId));
    await saveAlbumRecord({ ...album, itemIds }, "Selected items removed");
    clearSelection();
  }

  async function saveGroupAsAlbum(group) {
    if (!group || !group.items.length) {
      return;
    }
    const name = await askAlbumName(group.label);
    if (!name) {
      return;
    }
    await saveAlbumRecord({
      name: name.trim(),
      itemIds: group.items.map(item => item.id)
    }, "Review album saved");
    state.filters.type = els.typeFilter.value = "all";
    setMode("albums");
  }

  async function saveAlbumRecord(album, message) {
    try {
      const payload = await desktopPost("/api/albums", album);
      state.albums = payload.albums || state.albums;
      rebuildAndRender();
      showScanMessage(message);
    } catch (error) {
      showScanMessage(error.message);
    }
  }

  function selectGroupExtras(group) {
    if (!group || group.items.length < 2) {
      return;
    }
    state.selectMode = true;
    document.body.classList.add("select-mode");
    const [keeper, ...extras] = group.items;
    for (const item of extras) {
      if (item.id !== keeper.id) {
        state.selectedIds.add(item.id);
      }
    }
    updateSelectionUi();
    state.renderSignature = "";
    scheduleRender();
    showScanMessage(`${compactNumber(extras.length)} review candidates selected`);
  }

  function computeLayout() {
    const scrollWidth = els.galleryScroll.clientWidth || window.innerWidth;
    const pad = scrollWidth < 680 ? 14 : 28;
    const gap = state.mode === "years" ? 8 : 6;
    const available = Math.max(260, scrollWidth - pad * 2 - 2);
    const minTile = state.mode === "years" ? 150 : state.mode === "months" ? 118 : 96;
    const maxColumns = state.mode === "years" ? 5 : state.mode === "months" ? 8 : 12;
    const columns = clamp(Math.floor((available + gap) / (minTile + gap)), 3, maxColumns);
    const widthTile = Math.floor((available - gap * (columns - 1)) / columns);
    const tile = fitTileToWholeRows(widthTile, minTile, gap);
    const gridWidth = columns * tile + Math.max(0, columns - 1) * gap;
    const xOffset = Math.max(0, Math.floor((available - gridWidth) / 2));
    const actionHeavyHeader = state.mode === "albums" || state.filters.type === "duplicates" || state.filters.type === "similar";
    const headerHeight = state.mode === "all" ? 54 : actionHeavyHeader ? 86 : 68;
    const bottomSpace = 32;
    let cursor = 26;

    state.sections = state.groups.map(group => {
      const rows = Math.ceil(group.items.length / columns);
      const gridHeight = rows ? rows * tile + Math.max(0, rows - 1) * gap : 0;
      const height = headerHeight + gridHeight + bottomSpace;
      const section = {
        group,
        top: cursor,
        height,
        headerHeight,
        gridHeight,
        rows,
        columns,
        tile,
        gap,
        pad,
        available,
        xOffset
      };
      cursor += height;
      return section;
    });

    els.timeline.style.height = `${Math.max(cursor + 80, els.galleryScroll.clientHeight || 0)}px`;
    state.lastLayoutWidth = scrollWidth;
  }

  function fitTileToWholeRows(widthTile, minTile, gap) {
    if (!shouldSnapGrid() || window.matchMedia("(max-width: 900px)").matches) {
      return widthTile;
    }
    const viewportHeight = els.galleryScroll.clientHeight || 0;
    if (!viewportHeight) {
      return widthTile;
    }
    const rowCount = clamp(Math.ceil((viewportHeight + gap) / (widthTile + gap)), 1, 8);
    const candidate = Math.floor((viewportHeight - gap * Math.max(0, rowCount - 1)) / rowCount);
    if (candidate >= Math.floor(minTile * 0.92) && candidate < widthTile) {
      return candidate;
    }
    return widthTile;
  }

  function shouldSnapGrid() {
    return state.mode === "years" || state.mode === "months" || state.mode === "days" || state.mode === "all";
  }

  function scheduleGridSnap() {
    if (!shouldSnapGrid() || state.isSnapping || window.matchMedia("(max-width: 900px)").matches) {
      return;
    }
    window.clearTimeout(state.scrollSnapTimer);
    state.scrollSnapTimer = window.setTimeout(snapGridScroll, 280);
  }

  function snapGridScroll() {
    if (!shouldSnapGrid() || !state.sections.length || state.isSnapping) {
      return;
    }
    const target = nearestGridSnapTop();
    if (!Number.isFinite(target)) {
      return;
    }
    const current = els.galleryScroll.scrollTop;
    if (Math.abs(target - current) <= 4) {
      return;
    }
    scrollGalleryTo(target);
  }

  function nearestGridSnapTop() {
    const current = els.galleryScroll.scrollTop;
    const viewportHeight = els.galleryScroll.clientHeight;
    const maxTop = Math.max(0, els.galleryScroll.scrollHeight - els.galleryScroll.clientHeight);
    let best = clamp(current, 0, maxTop);
    let bestDistance = Infinity;

    for (const section of visibleSections(current - viewportHeight, current + 2 * viewportHeight)) {
      considerSnapCandidate(section.top);
      const rowStride = section.tile + section.gap;
      const gridTop = section.top + section.headerHeight;
      if (section.rows > 0) {
        const row = clamp(Math.round((current - gridTop) / rowStride), 0, section.rows - 1);
        const bottomRow = clamp(Math.round((current + viewportHeight - gridTop - section.tile) / rowStride), 0, section.rows - 1);
        considerSnapCandidate(gridTop + row * rowStride);
        considerSnapCandidate(gridTop + bottomRow * rowStride + section.tile - viewportHeight);
      }
      considerSnapCandidate(section.top + section.height);
    }

    return best;

    function considerSnapCandidate(value) {
      const candidate = clamp(value, 0, maxTop);
      const distance = Math.abs(candidate - current);
      if (distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }

  function scrollGalleryTo(top) {
    state.isSnapping = true;
    window.clearTimeout(state.scrollSnapTimer);
    els.galleryScroll.scrollTo({
      top: Math.max(0, top),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
    window.setTimeout(() => {
      state.isSnapping = false;
    }, 520);
  }

  function renderVirtualTimeline() {
    if (!state.sections.length) {
      els.timeline.replaceChildren();
      state.renderSignature = "";
      return;
    }

    const scrollTop = els.galleryScroll.scrollTop;
    const viewportBottom = scrollTop + els.galleryScroll.clientHeight;
    const visibleTop = Math.max(0, scrollTop - RENDER_OVERSCAN);
    const visibleBottom = viewportBottom + RENDER_OVERSCAN;
    const sections = visibleSections(visibleTop, visibleBottom);
    const signature = visibleRenderSignature(sections, visibleTop, visibleBottom);
    if (signature === state.renderSignature) {
      return;
    }
    const reusable = new Map();
    if (state.renderSignature) {
      for (const tile of els.timeline.querySelectorAll(".media-tile")) {
        reusable.set(tile.dataset.id, tile);
      }
    }
    state.renderSignature = signature;
    const fragment = document.createDocumentFragment();
    for (const section of sections) {
      fragment.appendChild(renderSection(section, visibleTop, visibleBottom, reusable));
    }
    els.timeline.replaceChildren(fragment);
    hydrateThumbnails(els.timeline);
  }

  function visibleSections(top, bottom) {
    let low = 0;
    let high = state.sections.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const section = state.sections[mid];
      if (section.top + section.height < top) low = mid + 1;
      else high = mid;
    }
    let end = low;
    while (end < state.sections.length && state.sections[end].top <= bottom) end++;
    return state.sections.slice(low, end);
  }

  function visibleRenderSignature(sections, visibleTop, visibleBottom) {
    const parts = [state.mode, String(state.sections.length)];
    for (const section of sections) {
      const rowStride = section.tile + section.gap;
      const sectionGridTop = section.top + section.headerHeight;
      const firstRow = clamp(Math.floor((visibleTop - sectionGridTop) / rowStride), 0, Math.max(0, section.rows - 1));
      const lastRow = clamp(Math.ceil((visibleBottom - sectionGridTop) / rowStride), 0, Math.max(0, section.rows - 1));
      parts.push(`${section.top}:${section.group.key}:${firstRow}-${lastRow}:${section.tile}:${section.columns}`);
    }
    return parts.join("|");
  }

  function renderShowcase() {
    const items = state.sortedItems;
    if (!items.length) {
      els.showcaseRail.replaceChildren();
      els.showcaseTitle.textContent = state.scanning ? "Scanning" : state.items.length ? "No results" : "Open a library";
      els.showcaseMeta.textContent = state.scanning ? "Finding photos and videos" : state.items.length ? "Adjust search or filters" : "Photography";
      return;
    }

    state.showcaseIndex = clamp(state.showcaseIndex, 0, items.length - 1);
    const fragment = document.createDocumentFragment();
    const seen = new Set();
    for (const offset of showcaseOffsets(items.length)) {
      const itemIndex = wrapIndex(state.showcaseIndex + offset, items.length);
      if (seen.has(itemIndex)) {
        continue;
      }
      seen.add(itemIndex);
      fragment.appendChild(renderShowcaseCard(items[itemIndex], offset, itemIndex));
    }

    els.showcaseRail.replaceChildren(fragment);
    hydrateThumbnails(els.showcaseRail);

    const active = items[state.showcaseIndex];
    els.showcaseTitle.textContent = showcaseTitleFormatter.format(active.date);
    els.showcaseMeta.textContent = `${active.kind === "video" ? "Video" : "Photography"} / ${active.dateSource} / ${state.showcaseIndex + 1} of ${items.length}`;
  }

  function renderShowcaseCard(item, offset, itemIndex) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "showcase-card";
    button.dataset.id = item.id;
    button.dataset.index = String(itemIndex);
    button.dataset.offset = String(offset);
    button.style.background = item.color;
    button.classList.toggle("selected", state.selectedIds.has(item.id));
    button.setAttribute("aria-label", `${item.name}, ${dayFormatter.format(item.date)}`);

    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.dataset.thumbId = item.id;
    button.appendChild(image);

    appendBadge(button, item);
    return button;
  }

  function renderMapView() {
    const items = state.sortedItems.filter(item => item.gps);
    els.mapCanvas.replaceChildren();
    els.mapList.replaceChildren();

    const backdrop = document.createElement("div");
    backdrop.className = "map-backdrop";
    backdrop.textContent = "GPS";
    els.mapCanvas.appendChild(backdrop);

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "map-empty";
      empty.textContent = "No GPS metadata found in the current results.";
      els.mapCanvas.appendChild(empty);
      return;
    }

    for (const item of items) {
      const point = document.createElement("button");
      point.type = "button";
      point.className = "map-point";
      point.dataset.id = item.id;
      point.style.left = `${clamp(((item.gps.lon + 180) / 360) * 100, 1, 99)}%`;
      point.style.top = `${clamp(((90 - item.gps.lat) / 180) * 100, 1, 99)}%`;
      point.title = `${item.name} / ${item.gps.lat.toFixed(4)}, ${item.gps.lon.toFixed(4)}`;
      point.addEventListener("click", () => openPreview(item.id));
      els.mapCanvas.appendChild(point);

      const row = document.createElement("button");
      row.type = "button";
      row.className = "map-row";
      row.dataset.id = item.id;
      row.innerHTML = `<strong></strong><span></span>`;
      row.querySelector("strong").textContent = item.name;
      row.querySelector("span").textContent = `${showcaseTitleFormatter.format(item.date)} / ${item.gps.lat.toFixed(4)}, ${item.gps.lon.toFixed(4)}`;
      row.addEventListener("click", () => openPreview(item.id));
      els.mapList.appendChild(row);
    }
  }

  function renderSection(section, visibleTop, visibleBottom, reusable) {
    const element = document.createElement("section");
    element.className = "timeline-section";
    element.style.transform = `translateY(${section.top}px)`;
    element.style.height = `${section.height}px`;
    element.style.paddingInline = `${section.pad}px`;

    const header = document.createElement("header");
    header.className = "section-header";
    header.style.height = `${section.headerHeight}px`;

    const title = document.createElement("div");
    title.className = "section-title";
    const heading = document.createElement("h2");
    heading.textContent = section.group.label;
    const sub = document.createElement("span");
    sub.textContent = section.group.sublabel;
    title.append(heading, sub);

    const actions = document.createElement("div");
    actions.className = "section-actions";

    const count = document.createElement("div");
    count.className = "section-count";
    count.textContent = formatCount(section.group.items.length);
    actions.appendChild(count);

    if (state.mode === "albums" && state.desktop.enabled) {
      if (section.group.smart) {
        const saveSmartButton = createSectionAction(`Save ${section.group.label} as album`, "Save", event => {
          event.stopPropagation();
          saveGroupAsAlbum(section.group);
        });
        actions.appendChild(saveSmartButton);
      } else {
        const renameButton = createSectionAction(`Rename ${section.group.label}`, "Rename", event => {
          event.stopPropagation();
          renameAlbum(section.group.key);
        });
        actions.appendChild(renameButton);

        if (state.selectedIds.size) {
          const addButton = createSectionAction(`Add selected to ${section.group.label}`, "Add", event => {
            event.stopPropagation();
            addSelectedToAlbum(section.group.key);
          });
          const removeButton = createSectionAction(`Remove selected from ${section.group.label}`, "Remove", event => {
            event.stopPropagation();
            removeSelectedFromAlbum(section.group.key);
          });
          actions.append(addButton, removeButton);
        }

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "section-action";
        deleteButton.textContent = "Delete";
        deleteButton.title = `Delete ${section.group.label}`;
        deleteButton.setAttribute("aria-label", `Delete ${section.group.label}`);
        deleteButton.addEventListener("click", event => {
          event.stopPropagation();
          deleteAlbum(section.group.key);
        });
        actions.appendChild(deleteButton);
      }
    }

    if ((state.filters.type === "duplicates" || state.filters.type === "similar") && state.desktop.enabled) {
      const selectExtrasButton = createSectionAction(`Select review candidates in ${section.group.label}`, "Select Extras", event => {
        event.stopPropagation();
        selectGroupExtras(section.group);
      });
      const saveGroupButton = createSectionAction(`Save ${section.group.label} as album`, "Save Set", event => {
        event.stopPropagation();
        saveGroupAsAlbum(section.group);
      });
      actions.append(selectExtrasButton, saveGroupButton);
    }

    header.append(title, actions);

    const grid = document.createElement("div");
    grid.className = "media-grid";
    grid.style.height = `${section.gridHeight}px`;

    const rowStride = section.tile + section.gap;
    const sectionGridTop = section.top + section.headerHeight;
    const firstRow = clamp(Math.floor((visibleTop - sectionGridTop) / rowStride), 0, Math.max(0, section.rows - 1));
    const lastRow = clamp(Math.ceil((visibleBottom - sectionGridTop) / rowStride), 0, Math.max(0, section.rows - 1));
    const startIndex = firstRow * section.columns;
    const endIndex = Math.min(section.group.items.length, (lastRow + 1) * section.columns);

    for (let index = startIndex; index < endIndex; index += 1) {
      const item = section.group.items[index];
      const row = Math.floor(index / section.columns);
      const column = index % section.columns;
      const left = section.xOffset + column * rowStride;
      const top = row * rowStride;
      const tile = reusable.get(item.id);
      if (tile && tile.style.width === section.tile + "px") {
        reusable.delete(item.id);
        tile.style.left = left + "px";
        tile.style.top = top + "px";
        tile.classList.toggle("selected", state.selectedIds.has(item.id));
        grid.appendChild(tile);
      } else {
        grid.appendChild(renderTile(item, left, top, section.tile));
      }
    }

    element.append(header, grid);
    return element;
  }

  function createSectionAction(title, text, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "section-action";
    button.textContent = text;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.addEventListener("click", handler);
    return button;
  }

  function renderTile(item, left, top, size) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "media-tile";
    button.dataset.id = item.id;
    button.style.left = `${left}px`;
    button.style.top = `${top}px`;
    button.style.width = `${size}px`;
    button.style.height = `${size}px`;
    button.style.background = item.color;
    button.classList.toggle("selected", state.selectedIds.has(item.id));
    button.setAttribute("aria-label", `${item.name}, ${dayFormatter.format(item.date)}`);

    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.dataset.thumbId = item.id;
    button.appendChild(image);

    appendBadge(button, item);
    return button;
  }

  function appendBadge(button, item) {
    const offline = item.desktop ? !item.live : !item.file;
    const label = offline ? "OFFLINE" : item.favorite ? "STAR" : item.isRaw ? "RAW" : item.kind === "video" ? "VIDEO" : "";
    if (!label) return;
    const badge = document.createElement("span");
    badge.className = "tile-badge";
    badge.textContent = label;
    button.appendChild(badge);
  }

  function hydrateThumbnails(root) {
    const images = Array.from(root.querySelectorAll("img[data-thumb-id]:not([data-requested])"));
    for (const image of images) {
      image.dataset.requested = "true";
      const id = image.dataset.thumbId;
      const item = state.itemById.get(id);
      if (!item) {
        continue;
      }
      if (item.desktop) {
        if (item.live && item.kind === "photo" && !item.isRaw) {
          image.loading = "lazy";
          image.src = item.thumbUrl || item.mediaUrl;
          image.addEventListener("load", () => image.classList.add("loaded"), { once: true });
          image.addEventListener("error", () => image.classList.add("loaded"), { once: true });
          continue;
        }
        image.classList.add("loaded");
        continue;
      }
      if (item.kind === "video" || item.isRaw) {
        image.classList.add("loaded");
        continue;
      }
      thumbCache.request(item, "high").then(url => {
        if (image.isConnected && image.dataset.thumbId === id) {
          image.src = url;
          image.classList.add("loaded");
        }
      }).catch(() => {
        if (image.isConnected) {
          image.classList.add("loaded");
        }
      });
    }
  }

  function startThumbnailWarmer() {
    state.warmToken += 1;
    if (state.desktop.enabled) {
      updateThumbStatus();
      return;
    }
    const token = state.warmToken;
    const items = state.sortedItems
      .filter(item => item.live !== false && item.kind === "photo" && !item.isRaw)
      .slice(0, THUMB_WARM_LIMIT);
    thumbCache.totalHint = items.length;

    const warmNext = async index => {
      if (token !== state.warmToken || index >= items.length) {
        updateThumbStatus();
        return;
      }
      if (!thumbCache.hasMemory(items[index].id)) {
        await waitForIdle();
        thumbCache.request(items[index], "low").catch(() => {});
      }
      window.setTimeout(() => warmNext(index + 1), 18);
    };

    warmNext(0);
  }

  function handleTimelineClick(event) {
    const tile = event.target.closest(".media-tile");
    if (!tile) {
      return;
    }
    if (state.selectMode) {
      toggleItemSelection(tile.dataset.id);
      return;
    }
    openPreview(tile.dataset.id);
  }

  function handleShowcaseClick(event) {
    const card = event.target.closest(".showcase-card");
    if (!card) {
      return;
    }

    const nextIndex = Number(card.dataset.index);
    if (!Number.isFinite(nextIndex)) {
      return;
    }

    if (state.selectMode) {
      toggleItemSelection(card.dataset.id);
      return;
    }

    if (nextIndex === state.showcaseIndex) {
      openPreview(card.dataset.id);
      return;
    }

    state.showcaseIndex = nextIndex;
    renderShowcase();
  }

  function moveShowcase(delta) {
    if (!state.sortedItems.length) {
      return;
    }
    state.showcaseIndex = wrapIndex(state.showcaseIndex + delta, state.sortedItems.length);
    renderShowcase();
  }

  function openPreview(id) {
    const item = state.itemById.get(id);
    if (!item) {
      return;
    }
    state.activeItemId = id;
    renderPreview(item);
    els.lightbox.hidden = false;
  }

  async function renderPreview(item) {
    els.lightboxMedia.replaceChildren();
    const url = await getOriginalUrl(item);
    if (state.activeItemId !== item.id) return;
    if (!url) {
      const note = document.createElement("p");
      note.className = "lightbox-note";
      note.textContent = "Original file is offline. Reconnect the source and run Rescan to preview it.";
      els.lightboxMedia.appendChild(note);
      updatePreviewMeta(item);
      return;
    }
    if (item.kind === "video") {
      const video = document.createElement("video");
      video.src = url;
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      els.lightboxMedia.appendChild(video);
    } else {
      const image = document.createElement("img");
      image.src = url;
      image.alt = item.name;
      image.addEventListener("error", () => {
        if (!image.isConnected) return;
        const note = document.createElement("p");
        note.className = "lightbox-note";
        note.textContent = "Preview is not available for this format on this browser.";
        els.lightboxMedia.replaceChildren(note);
      }, { once: true });
      els.lightboxMedia.appendChild(image);
    }
    updatePreviewMeta(item);
  }

  function updatePreviewMeta(item) {
    els.previewName.textContent = item.name;
    els.previewDate.textContent = previewDateFormatter.format(item.date);
    const camera = item.camera ? ` / ${item.camera}` : "";
    const gps = item.gps ? ` / GPS ${item.gps.lat.toFixed(4)}, ${item.gps.lon.toFixed(4)}` : "";
    els.previewSource.textContent = `${item.sourceName || "Source"} / ${item.dateSource}${camera}${gps}`;
    els.previewPath.textContent = item.path;
    els.favoriteButton.textContent = item.favorite ? "Remove Favorite" : "Favorite";
    els.favoriteButton.classList.toggle("active", Boolean(item.favorite));
    els.openOriginalButton.hidden = !(state.desktop.enabled && item.desktop && item.live);
    els.revealButton.hidden = !(state.desktop.enabled && item.desktop && item.live);
  }

  async function getOriginalUrl(item) {
    if (item.desktop) {
      return item.live ? item.mediaUrl : "";
    }
    let url = state.originalUrls.get(item.id);
    if (!url) {
      const file = await resolveOriginalFile(item);
      if (!file) {
        return "";
      }
      url = URL.createObjectURL(item.file);
      state.originalUrls.set(item.id, url);
      if (state.originalUrls.size > 12) {
        const firstKey = state.originalUrls.keys().next().value;
        if (firstKey && firstKey !== item.id) {
          URL.revokeObjectURL(state.originalUrls.get(firstKey));
          state.originalUrls.delete(firstKey);
        }
      }
    }
    return url;
  }

  async function resolveOriginalFile(item) {
    if (item.file) {
      return item.file;
    }
    const source = state.sourceById.get(item.sourceId);
    if (!source || !source.handle) {
      return null;
    }
    const permission = await ensureHandlePermission(source.handle, false);
    if (permission !== "granted") {
      source.status = "Reconnect";
      renderSourcePanel();
      return null;
    }
    try {
      const handle = await getFileHandleByPath(source.handle, item.relativePath);
      const file = await handle.getFile();
      item.file = file;
      item.size = file.size;
      item.lastModified = file.lastModified || 0;
      source.status = "Ready";
      return file;
    } catch (error) {
      source.status = "Missing";
      renderSourcePanel();
      return null;
    }
  }

  async function toggleFavorite(id) {
    if (!id) {
      return;
    }
    const item = state.itemById.get(id);
    if (!item) {
      return;
    }
    try {
      if (state.desktop.enabled && item.desktop) {
        const payload = await desktopPost("/api/favorite", { id: item.id, favorite: !item.favorite });
        Object.assign(item, desktopRecordToItem(payload.item));
      } else {
        item.favorite = !item.favorite;
        await saveItem(item);
      }
    } catch (error) {
      showScanMessage(error.message);
      return;
    }
    if (state.activeItemId === item.id) updatePreviewMeta(item);
    rebuildAndRender();
  }

  async function openDesktopOriginal(id) {
    if (!state.desktop.enabled || !id) {
      return;
    }
    await desktopPost("/api/open", { id }).catch(error => showScanMessage(error.message));
  }

  async function revealDesktopOriginal(id) {
    if (!state.desktop.enabled || !id) {
      return;
    }
    await desktopPost("/api/reveal", { id }).catch(error => showScanMessage(error.message));
  }

  function closePreview() {
    els.lightbox.hidden = true;
    els.lightboxMedia.replaceChildren();
    state.activeItemId = null;
  }

  function movePreview(direction) {
    if (!state.activeItemId || !state.sortedItems.length) {
      return;
    }
    const currentIndex = state.sortedItems.findIndex(item => item.id === state.activeItemId);
    if (currentIndex < 0) {
      return;
    }
    const nextIndex = clamp(currentIndex + direction, 0, state.sortedItems.length - 1);
    const next = state.sortedItems[nextIndex];
    if (next) {
      state.activeItemId = next.id;
      renderPreview(next);
    }
  }

  function handlePreviewPointerDown(event) {
    state.previewPointerX = event.clientX;
  }

  function handlePreviewPointerUp(event) {
    const delta = event.clientX - state.previewPointerX;
    if (Math.abs(delta) > 54) {
      movePreview(delta < 0 ? 1 : -1);
    }
  }

  function handleKeydown(event) {
    if (event.target.closest("input, select, textarea, dialog") || !els.shareDialog.hidden || !els.desktopPicker.hidden) return;
    if (event.key === "Enter" && event.target.closest("button, a")) return;
    if (!els.lightbox.hidden) {
      if (event.key === "Escape") {
        closePreview();
      } else if (event.key === "ArrowLeft") {
        movePreview(-1);
      } else if (event.key === "ArrowRight") {
        movePreview(1);
      }
      return;
    }

    if (state.mode === "showcase" && event.key === "ArrowLeft") {
      moveShowcase(-1);
    } else if (state.mode === "showcase" && event.key === "ArrowRight") {
      moveShowcase(1);
    } else if (state.mode === "showcase" && event.key === "Enter") {
      const active = state.sortedItems[state.showcaseIndex];
      if (active) {
        openPreview(active.id);
      }
    }
  }

  function setMode(mode) {
    if (state.mode === mode) {
      return;
    }
    state.mode = mode;
    for (const tab of els.tabs) {
      tab.classList.toggle("active", tab.dataset.mode === mode);
    }
    if (mode !== "showcase") {
      els.galleryScroll.scrollTop = 0;
    }
    rebuildAndRender();
  }

  function showGallery() {
    els.emptyState.hidden = true;
    els.galleryStage.hidden = false;
    updateStageVisibility();
  }

  function showEmpty() {
    els.emptyState.hidden = false;
    els.galleryStage.hidden = true;
    els.showcaseStage.hidden = true;
    els.mapStage.hidden = true;
    els.galleryScroll.hidden = true;
  }

  function updateStageVisibility() {
    if (els.galleryStage.hidden) {
      return;
    }
    const showcase = state.mode === "showcase";
    const map = state.mode === "map";
    els.showcaseStage.hidden = !showcase;
    els.mapStage.hidden = !map;
    els.galleryScroll.hidden = showcase || map;
  }

  function updateStats() {
    const total = state.items.length;
    const photos = state.items.filter(item => item.kind === "photo").length;
    const videos = state.items.filter(item => item.kind === "video").length;
    const filtered = state.sortedItems.length;
    els.totalCount.textContent = compactNumber(total);
    els.photoCount.textContent = compactNumber(photos);
    els.videoCount.textContent = compactNumber(videos);
    els.dateRange.textContent = total ? compactRange(state.sortedItems.length ? state.sortedItems : state.items) : "-";
    els.libraryName.textContent = state.rootName || "No library selected";
    els.mobileLibraryName.textContent = state.rootName || "No library selected";
    els.topbarSubtitle.textContent = state.rootName
      ? `${state.rootName} / ${compactNumber(filtered)} shown`
      : "No library selected";

    if (!total && !state.scanning) {
      if (state.rootName) {
        els.emptyTitle.textContent = "No media found";
        els.emptyCopy.textContent = "Photu did not find supported photos or videos in this selection.";
      } else {
        els.emptyTitle.textContent = "Open a library";
        els.emptyCopy.textContent = "Choose a drive or folder. Your original files stay untouched.";
      }
      showEmpty();
    } else {
      showGallery();
    }
  }

  function updateScanUi() {
    const desktopScan = state.desktop.enabled ? state.desktop.scan : null;
    const desktopBusy = Boolean(desktopScan && (desktopScan.active || desktopScan.queueDepth));
    clearTimeout(statusTimer);
    els.scanStatus.hidden = !state.scanning && !desktopBusy;
    els.stopButton.hidden = !state.scanning && !desktopScan?.active;
    els.progressBar.classList.toggle("running", state.scanning || desktopBusy);
    if (desktopBusy) {
      const sourceName = desktopScan.currentSourceName || "library";
      els.scanStatus.textContent = desktopScan.active
        ? `Indexing ${sourceName} / ${compactNumber(desktopScan.media)} found`
        : `${compactNumber(desktopScan.queueDepth)} scan${desktopScan.queueDepth === 1 ? "" : "s"} queued`;
      els.folderCount.textContent = compactNumber(state.sources.length);
      els.skippedCount.textContent = compactNumber(desktopScan.skipped || 0);
      return;
    }
    els.scanStatus.textContent = state.scanning
      ? `Scanning ${compactNumber(state.scanStats.media)}`
      : state.rootName
        ? "Ready"
        : "Idle";
    els.folderCount.textContent = compactNumber(state.desktop.enabled ? state.sources.length : state.scanStats.folders);
    els.skippedCount.textContent = compactNumber(state.desktop.enabled ? 0 : state.scanStats.skipped);
  }

  function updateThumbStatus() {
    if (!els.thumbStatus) {
      return;
    }
    if (thumbCache.active || thumbCache.queue.length) {
      els.thumbStatus.textContent = `${compactNumber(thumbCache.generated)} cached`;
    } else {
      els.thumbStatus.textContent = state.items.length ? "On demand" : "Lean";
    }
    if (els.performanceMode) {
      els.performanceMode.textContent = "Lean";
    }
  }

  let statusTimer;
  function showScanMessage(message) {
    clearTimeout(statusTimer);
    els.scanStatus.hidden = message === "Ready";
    els.scanStatus.textContent = message;
    statusTimer = setTimeout(updateScanUi, 4500);
  }

  function isSupportedFile(name) {
    const extension = getExtension(name);
    return IMAGE_EXTENSIONS.has(extension) || VIDEO_EXTENSIONS.has(extension) || RAW_EXTENSIONS.has(extension);
  }

  function getExtension(name) {
    const dot = name.lastIndexOf(".");
    return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  }

  function stableId(sourceId, path) {
    return `${sourceId}:${path}`;
  }

  function createSourceId(name) {
    const random = crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return `${slugify(name || "source")}-${random}`;
  }

  function slugify(value) {
    return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "source";
  }

  function normalizeRelativePath(path, rootName) {
    const cleaned = String(path || "").replace(/\\/g, "/");
    if (rootName && cleaned.startsWith(`${rootName}/`)) {
      return cleaned.slice(rootName.length + 1);
    }
    return cleaned;
  }

  function isScreenshotName(name, path) {
    const value = `${name} ${path}`.toLowerCase();
    return value.includes("screenshot") || value.includes("screen shot") || value.includes("snip") || value.includes("screen_record");
  }

  function formatLibraryName() {
    if (!state.sources.length) {
      return "";
    }
    if (state.sources.length === 1) {
      return state.sources[0].name;
    }
    return `${state.sources.length} sources`;
  }

  async function ensureHandlePermission(handle, request) {
    if (!handle || !handle.queryPermission) {
      return "prompt";
    }
    let permission = await handle.queryPermission({ mode: "read" });
    if (permission !== "granted" && request && handle.requestPermission) {
      permission = await handle.requestPermission({ mode: "read" });
    }
    return permission;
  }

  async function getFileHandleByPath(rootHandle, relativePath) {
    const parts = String(relativePath || "").split("/").filter(Boolean);
    let current = rootHandle;
    for (let index = 0; index < parts.length; index += 1) {
      const name = parts[index];
      if (index === parts.length - 1) {
        return current.getFileHandle(name);
      }
      current = await current.getDirectoryHandle(name);
    }
    throw new Error("Missing relative path");
  }

  async function checkSourceConnections() {
    let changed = false;
    for (const source of state.sources) {
      if (source.kind !== "handle" || !source.handle) {
        continue;
      }
      const permission = await ensureHandlePermission(source.handle, false);
      const next = permission === "granted" ? "Ready" : "Reconnect";
      if (source.status !== next && source.status !== "Scanning") {
        source.status = next;
        changed = true;
      }
    }
    if (changed) {
      renderSourcePanel();
      updateStats();
    }
  }

  function renderSourcePanel() {
    if (!els.sourcePanel) {
      return;
    }
    const fragment = document.createDocumentFragment();
    if (!state.sources.length) {
      const empty = document.createElement("span");
      empty.className = "source-empty";
      empty.textContent = "No remembered sources";
      fragment.appendChild(empty);
    } else {
      for (const source of state.sources) {
        const chip = document.createElement("div");
        chip.className = "source-chip";
        chip.dataset.status = source.status || "Ready";
        chip.innerHTML = `
          <div class="source-chip-main">
            <strong></strong>
            <span></span>
          </div>
          <div class="source-chip-actions"></div>
        `;
        chip.querySelector("strong").textContent = source.name;
        chip.querySelector("span").textContent = formatSourceProfile(source);
        const actions = chip.querySelector(".source-chip-actions");
        if (state.desktop.enabled && source.path) {
          actions.append(
            createSourceAction("Rescan", () => rescanDesktopSource(source)),
            createSourceAction(source.watching ? "Watching" : "Watch Off", () => toggleDesktopWatch(source)),
            createSourceAction("Open", () => openDesktopSource(source)),
            createSourceAction("Show", () => revealDesktopSource(source))
          );
        } else if (source.kind === "handle") {
          actions.append(createSourceAction("Rescan", () => scanHandleSource(source)));
        }
        fragment.appendChild(chip);
      }
    }
    els.sourcePanel.replaceChildren(fragment);
  }

  function createSourceAction(label, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", event => {
      event.stopPropagation();
      handler();
    });
    return button;
  }

  function formatSourceProfile(source) {
    const status = source.status || "Ready";
    const count = `${compactNumber(source.itemCount || 0)} items`;
    if (source.profile) {
      const watch = source.watching ? "watching" : "not watching";
      const root = source.profile.root || source.path || "source";
      return `${status} / ${count} / ${root} / ${watch}`;
    }
    return `${status} / ${count}`;
  }

  function createEmptyStats() {
    return {
      visited: 0,
      folders: 0,
      media: 0,
      photos: 0,
      videos: 0,
      skipped: 0,
      finishedAt: null
    };
  }

  function inferRootName(files) {
    const firstPath = files[0] && files[0].webkitRelativePath;
    if (!firstPath) {
      return "Selected files";
    }
    return firstPath.split("/")[0] || "Selected folder";
  }

  function groupKey(date, mode) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    if (mode === "years") {
      return `${year}`;
    }
    if (mode === "months") {
      return `${year}-${month}`;
    }
    return `${year}-${month}-${day}`;
  }

  function groupLabel(date, mode) {
    if (mode === "years") {
      return String(date.getFullYear());
    }
    if (mode === "months") {
      return monthFormatter.format(date);
    }
    return dayFormatter.format(date);
  }

  function groupSublabel(date, mode) {
    if (mode === "years") {
      return "Year";
    }
    if (mode === "months") {
      return String(date.getFullYear());
    }
    return monthFormatter.format(date);
  }

  function formatCount(count) {
    return count === 1 ? "1 item" : `${compactNumber(count)} items`;
  }

  function formatRange(items) {
    if (!items.length) {
      return "";
    }
    const newest = items[0].date;
    const oldest = items[items.length - 1].date;
    const oldLabel = monthFormatter.format(oldest);
    const newLabel = monthFormatter.format(newest);
    return oldLabel === newLabel ? oldLabel : `${oldLabel} to ${newLabel}`;
  }

  function compactRange(items) {
    if (!items.length) {
      return "-";
    }
    let first = Infinity;
    let last = -Infinity;
    for (const item of items) {
      const year = item.date.getFullYear();
      first = Math.min(first, year);
      last = Math.max(last, year);
    }
    return first === last ? String(first) : `${first}-${last}`;
  }

  function compactNumber(value) {
    return new Intl.NumberFormat(undefined, { notation: value >= 10000 ? "compact" : "standard" }).format(value);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function wrapIndex(value, count) {
    if (!count) {
      return 0;
    }
    return ((value % count) + count) % count;
  }

  function showcaseOffsets(count) {
    if (count <= 1) {
      return [0];
    }
    if (count === 2) {
      return [0, 1];
    }
    if (count === 3) {
      return [-1, 0, 1];
    }
    if (count === 4) {
      return [-1, 0, 1, 2];
    }
    return [-3, -2, -1, 0, 1, 2, 3];
  }

  function colorFromString(input) {
    let hash = 0;
    for (let index = 0; index < input.length; index += 1) {
      hash = (hash * 31 + input.charCodeAt(index)) >>> 0;
    }
    const palettes = [
      ["#dbe7e1", "#8fb8a0"],
      ["#f2d7cf", "#d98572"],
      ["#dce1ef", "#8d9ec7"],
      ["#f7edbe", "#d0b956"],
      ["#d8ecee", "#77b9c0"],
      ["#e5ddee", "#ab93c2"]
    ];
    const pair = palettes[hash % palettes.length];
    return `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`;
  }

  function yieldToBrowser() {
    return new Promise(resolve => window.setTimeout(resolve, 0));
  }

  function waitForIdle() {
    if ("requestIdleCallback" in window) {
      return new Promise(resolve => window.requestIdleCallback(resolve, { timeout: 800 }));
    }
    return new Promise(resolve => window.setTimeout(resolve, 30));
  }

  async function createThumbnailBlob(item) {
    if (item.desktop) {
      if (item.kind === "photo" && !item.isRaw) {
        return createImageThumbnailFromUrl(item.thumbUrl || item.mediaUrl);
      }
      throw new Error("Desktop thumbnail unavailable");
    }
    if (item.kind === "video") {
      throw new Error("Video thumbnails are disabled in lean mode");
    }
    return createImageThumbnail(item.file);
  }

  async function createImageThumbnailFromUrl(url) {
    const response = await fetch(url, { cache: "force-cache" });
    if (!response.ok) {
      throw new Error("Image fetch failed");
    }
    return createImageThumbnail(await response.blob());
  }

  async function createImageThumbnail(file) {
    if ("createImageBitmap" in window) {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image"
      });
      const blob = await drawBitmapToSquareBlob(bitmap);
      bitmap.close();
      return blob;
    }

    const url = URL.createObjectURL(file);
    try {
      const image = await loadImage(url);
      return drawMediaToSquareBlob(image, image.naturalWidth, image.naturalHeight);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function drawBitmapToSquareBlob(bitmap) {
    return drawMediaToSquareBlob(bitmap, bitmap.width, bitmap.height);
  }

  function drawMediaToSquareBlob(source, width, height) {
    return new Promise((resolve, reject) => {
      const canvas = document.createElement("canvas");
      canvas.width = THUMB_SIZE;
      canvas.height = THUMB_SIZE;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        reject(new Error("Canvas unavailable"));
        return;
      }
      context.fillStyle = "#d8d9d1";
      context.fillRect(0, 0, THUMB_SIZE, THUMB_SIZE);
      const scale = Math.max(THUMB_SIZE / width, THUMB_SIZE / height);
      const drawWidth = width * scale;
      const drawHeight = height * scale;
      const left = (THUMB_SIZE - drawWidth) / 2;
      const top = (THUMB_SIZE - drawHeight) / 2;
      context.drawImage(source, left, top, drawWidth, drawHeight);
      canvas.toBlob(blob => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Thumbnail export failed"));
        }
      }, "image/jpeg", 0.82);
    });
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
  }

  function openThumbDatabase() {
    return new Promise(resolve => {
      if (!("indexedDB" in window)) {
        resolve(null);
        return;
      }
      const request = indexedDB.open("photu-thumbnails", 2);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("thumbs")) {
          database.createObjectStore("thumbs", { keyPath: "id" });
        }
        request.transaction.objectStore("thumbs").createIndex("cachedAt", "cachedAt");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
  }

  async function getStoredThumbnail(dbPromise, item) {
    const db = await dbPromise;
    if (!db) {
      return null;
    }
    return new Promise(resolve => {
      const transaction = db.transaction("thumbs", "readonly");
      const store = transaction.objectStore("thumbs");
      const request = store.get(item.id);
      request.onsuccess = () => {
        const record = request.result;
        if (record && record.size === item.size && record.modified === (item.lastModified || (item.file && item.file.lastModified) || 0)) {
          resolve(record.blob);
        } else {
          resolve(null);
        }
      };
      request.onerror = () => resolve(null);
    });
  }

  async function storeThumbnail(dbPromise, item, blob) {
    const db = await dbPromise;
    if (!db || !blob) {
      return;
    }
    return new Promise(resolve => {
      const transaction = db.transaction("thumbs", "readwrite");
      const store = transaction.objectStore("thumbs");
      const request = store.put({
        id: item.id,
        blob,
        size: item.size,
        modified: item.lastModified || (item.file && item.file.lastModified) || 0,
        cachedAt: Date.now()
      });
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    });
  }

  async function pruneThumbnailDatabase(dbPromise) {
    const db = await dbPromise;
    if (!db) return;
    return new Promise(resolve => {
      const transaction = db.transaction("thumbs", "readwrite");
      const store = transaction.objectStore("thumbs");
      const request = store.count();
      request.onsuccess = () => {
        let remaining = request.result - THUMB_DB_RECORD_LIMIT;
        if (remaining <= 0) return;
        const oldest = store.index("cachedAt").openKeyCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor) return;
          store.delete(cursor.primaryKey);
          if (--remaining > 0) cursor.continue();
        };
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      request.onerror = () => resolve();
    });
  }

  init();
})();
