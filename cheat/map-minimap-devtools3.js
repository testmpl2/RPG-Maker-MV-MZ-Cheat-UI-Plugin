// Standalone Map / Minimap window for the RPG Maker DevTools console.
// Standalone DevTools map/minimap based on the v2.3.0 MV bundle.
// Paste again or press Escape to close. Transfer events can be selected to route or walk.
(() => {
  const key = "__mapMinimapDevtoolsWindow2";
  const storageKey = "map-minimap-devtools2";
  if (window[key]) {
    window[key]();
    return;
  }

  const game = window;
  if (!game.$gameMap || !game.$gamePlayer || !game.$dataMap) {
    console.warn("Open a saved game map before starting the map preview.");
    return;
  }

  const colors = {
    actor: "#34d399",
    saved: "#fbbf24",
    npc: "#38bdf8",
    enemy: "#fb7185",
    treasure: "#fbbf24",
    event: "#c4b5fd",
    transfer: "#fb923c",
  };
  const glyphs = {
    actor: "P",
    saved: "S",
    npc: "N",
    enemy: "!",
    treasure: "+",
    event: "?",
    transfer: "↗",
  };
  const layerDefaults = {
    background: true,
    sprites: true,
    player: true,
    npcs: true,
    enemies: true,
    treasures: true,
    events: true,
    labels: false,
    grid: true,
  };
  const layerLabels = {
    background: "Map background",
    sprites: "Actual NPC / event sprites",
    player: "Player marker",
    npcs: "NPCs",
    enemies: "Enemies",
    treasures: "Items / treasure",
    events: "Other events",
    labels: "Event names / IDs",
    grid: "Grid",
  };
  function readSavedSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      return saved && typeof saved === "object" ? saved : {};
    } catch (error) {
      console.warn("Could not read standalone map preview settings.", error);
      return {};
    }
  }
  const savedSettings = readSavedSettings();
  const state = {
    zoom: Number.isFinite(savedSettings.zoom)
      ? Math.max(1, Math.min(64, savedSettings.zoom))
      : 1.06,
    follow: savedSettings.follow === true,
    fitView: savedSettings.fitView !== false,
    center: null,
    mode: savedSettings.mode === "radar" ? "radar" : "realistic",
    artworkResolution:
      savedSettings.artworkResolution === "mv-bundle" ? "mv-bundle" : "high",
    drawer: "",
    search: "",
    selection: null,
    previewMapId: null,
    previewMaps: {},
    loadingMapId: null,
    routeMode: "available",
    route: null,
    walking: null,
    showLegend: false,
    showEvents: savedSettings.showEvents === true,
    showFigures: savedSettings.showFigures !== false,
    dimBlocked:
      savedSettings.visualStyleVersion === 2
        ? savedSettings.dimBlocked !== false
        : false,
    savedTiles: Array.isArray(savedSettings.savedTiles)
      ? savedSettings.savedTiles
      : [],
    geometry: savedSettings.geometry || null,
    layers: Object.assign({}, layerDefaults),
    frame: null,
    camera: null,
    drag: null,
    suppressClickUntil: 0,
  };
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  const root = node("section", "mm-window");
  const style = node("style");
  style.textContent = `
    .mm-window,.mm-window *{box-sizing:border-box}
    .mm-window{position:fixed;z-index:2147483647;display:flex;flex-direction:column;min-width:680px;min-height:400px;max-width:98vw;max-height:98vh;overflow:hidden;resize:both;color:#e2e8f0;background:#111923;border:1px solid #334155;border-radius:4px;box-shadow:0 24px 80px #000b;font:13px/1.45 system-ui,sans-serif}
    .mm-header{display:flex;align-items:center;gap:10px;min-height:58px;padding:8px 14px;background:#202b38;border-bottom:1px solid #334155;cursor:move;touch-action:none}
    .mm-header-title{font-size:15px;font-weight:700;color:#f8fafc}.mm-live{padding:2px 7px;border:1px solid #0f766e;border-radius:999px;color:#5eead4;font-size:10px;font-weight:700;letter-spacing:.08em}
    .mm-header-actions{display:flex;gap:6px;margin-left:auto}
    .mm-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:5px 10px;color:#dbeafe;background:#202d3b;border:1px solid #405166;border-radius:6px;font:inherit;cursor:pointer}
    .mm-button:hover,.mm-button.active{background:#2b4354;border-color:#38bdf8;color:#fff}.mm-button:focus-visible,.mm-window input:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}
    .mm-main{position:relative;display:grid;grid-template-columns:minmax(180px,18%) minmax(0,1fr) 318px;flex:1;min-height:0;background:#171f29}
    .mm-left-rail{position:relative;display:flex;flex-direction:column;justify-content:space-between;min-width:0;padding:15px 16px 12px;background:#171f29;border-right:1px solid #263341}
    .mm-map-wrap{position:relative;min-width:0;min-height:0;overflow:hidden;background:#111218}
    .mm-canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}.mm-canvas:active{cursor:grabbing}
    .mm-map-name{width:max-content;max-width:100%;padding:7px 10px;background:#182330;border:1px solid #475569;border-radius:6px;font-weight:600;pointer-events:none}
    .mm-map-tools{display:flex;flex-direction:column;gap:7px;min-width:0;padding:14px;background:#171f29;border-left:1px solid #263341}
    .mm-tool-row{display:flex;gap:6px}
    .mm-tool-row>.mm-button{flex:1;min-width:0}
    .mm-map-select{width:100%;min-height:40px;padding:6px 8px;color:#e2e8f0;background:#202d3b;border:1px solid #64748b;border-radius:4px;font:inherit}
    .mm-navigation{position:static;align-self:flex-end;display:flex;flex-direction:column;gap:4px;padding:4px;background:#101923d9;border:1px solid #475569;border-radius:8px}
    .mm-navigation .mm-button{width:36px;padding:4px}
    .mm-status{position:absolute;right:10px;bottom:10px;left:10px;display:flex;justify-content:space-between;gap:12px;color:#cbd5e1;text-shadow:0 1px 2px #000;background:#101923c9;padding:5px 7px;border-radius:5px;pointer-events:none}
    .mm-rail-footer{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:5px;margin-top:auto;padding-top:12px}
    .mm-rail-routes{display:flex;gap:5px}
    .mm-rail-routes .mm-button{flex:1;padding:5px 4px;font-size:12px}
    .mm-rail-footer>span{grid-column:2;justify-self:end;color:#cbd5e1}
    .mm-left-rail .mm-status{left:14px;right:10px;bottom:10px;background:transparent;padding:0}
    .mm-map-tools>.mm-button{width:100%;min-height:40px}
    .mm-map-tools>.mm-tool-row>.mm-button{min-height:36px}
    .mm-drawer{position:absolute;top:0;right:0;bottom:0;width:min(330px,42%);overflow:auto;padding:14px;background:#17212dF5;border-left:1px solid #405166;box-shadow:-10px 0 30px #0005}
    .mm-drawer-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;font-size:14px;font-weight:700}
    .mm-input{width:100%;min-height:36px;padding:7px 9px;color:#f8fafc;background:#0f172a;border:1px solid #475569;border-radius:5px;font:inherit}
    .mm-list{display:grid;gap:5px;margin-top:10px}.mm-result{display:grid;grid-template-columns:auto 1fr;gap:1px 8px;width:100%;padding:8px;text-align:left;color:#e2e8f0;background:#202d3b;border:1px solid #334155;border-radius:6px;cursor:pointer}
    .mm-result:hover{border-color:#38bdf8}.mm-result-kind{font-size:10px;font-weight:700;text-transform:uppercase}.mm-result-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mm-result-meta{grid-column:2;color:#94a3b8;font-size:11px}
    .mm-toggle{display:flex;align-items:center;gap:8px;min-height:32px;color:#dbe4ee}.mm-toggle input{accent-color:#38bdf8}
    .mm-help{margin:12px 0 0;color:#94a3b8;font-size:11px;line-height:1.5}
    .mm-legend{position:absolute;top:60px;left:14px;display:grid;gap:5px;padding:9px 11px;background:#101923e8;border:1px solid #475569;border-radius:6px;pointer-events:none}
    .mm-legend-row{display:flex;align-items:center;gap:7px;font-size:11px}.mm-legend-dot{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;color:#111827;font-size:10px;font-weight:800}
    .mm-selection{position:absolute;left:14px;bottom:44px;max-width:min(360px,60%);padding:10px 12px;background:#17212df5;border:1px solid #64748b;border-radius:8px;box-shadow:0 8px 24px #0006}
    .mm-selection strong,.mm-selection span{display:block}.mm-selection-kind{font-size:10px;font-weight:700;text-transform:uppercase}.mm-selection small{color:#94a3b8}
    .mm-selection-actions{display:flex;gap:6px;margin-top:8px}
    .mm-empty{padding:10px;color:#94a3b8}
    @media(max-width:900px){.mm-main{grid-template-columns:minmax(130px,18%) minmax(0,1fr) 250px}.mm-map-tools{padding:10px}.mm-button{padding:4px 7px}}
    @media(max-width:700px){.mm-window{min-width:0!important;width:96vw!important;height:96vh!important;left:2vw!important;top:2vh!important}.mm-main{grid-template-columns:1fr}.mm-left-rail{display:none}.mm-map-tools{position:absolute;z-index:2;top:0;right:0;bottom:0;width:min(255px,70%);padding:8px;background:#171f29f5}.mm-header{min-height:48px}.mm-drawer{width:min(300px,75%)}}
  `;
  const header = node("header", "mm-header");
  const heading = node("strong", "mm-header-title", "Map / Minimap");
  const liveBadge = node("span", "mm-live", "LIVE");
  const headerActions = node("div", "mm-header-actions");
  const settingsButton = node("button", "mm-button", "⚙ Settings");
  const closeButton = node("button", "mm-button", "Close");
  const main = node("main", "mm-main");
  const leftRail = node("aside", "mm-left-rail");
  const mapWrap = node("div", "mm-map-wrap");
  const canvas = node("canvas", "mm-canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    "Interactive game map. Drag to pan, scroll to zoom. Click a transfer event to select it.",
  );
  const mapName = node("div", "mm-map-name", "Map");
  const mapTools = node("div", "mm-map-tools");
  const modeButton = node("button", "mm-button", "Game artwork");
  const mapSelector = node("select", "mm-map-select");
  const showMapButton = node("button", "mm-button", "SHOW MAP");
  const availableRoutesButton = node("button", "mm-button active", "Available routes");
  const allRoutesButton = node("button", "mm-button", "All routes");
  const routeButton = node("button", "mm-button", "DRAW ROUTE");
  const nextMapButton = node("button", "mm-button", "NEXT MAP");
  const walkButton = node("button", "mm-button", "WALK ROUTE");
  const eventsButton = node("button", "mm-button", "Events");
  const figuresButton = node("button", "mm-button", "Characters");
  const blockedButton = node("button", "mm-button", "Dim blocked");
  const legendButton = node("button", "mm-button", "Legend");
  const findButton = node("button", "mm-button", "Find");
  const layersButton = node("button", "mm-button", "Layers");
  const savePickedButton = node("button", "mm-button", "Save tile");
  const mapArtworkRow = node("div", "mm-tool-row");
  const quickToolsRow = node("div", "mm-tool-row");
  const routeButtonsRow = node("div", "mm-tool-row");
  const optionalButtonsRow = node("div", "mm-tool-row");
  const railFooter = node("div", "mm-rail-footer");
  const routeFilters = node("div", "mm-rail-routes");
  const navigation = node("div", "mm-navigation");
  const zoomIn = node("button", "mm-button", "+");
  const zoomOut = node("button", "mm-button", "−");
  const followButton = node("button", "mm-button", "F");
  const fitButton = node("button", "mm-button", "□");
  const status = node("footer", "mm-status");
  const statusText = node("span");
  const zoomText = node("span");
  mapArtworkRow.append(modeButton, legendButton);
  quickToolsRow.append(findButton, layersButton, savePickedButton);
  routeButtonsRow.append(routeButton, nextMapButton);
  optionalButtonsRow.append(eventsButton, figuresButton, blockedButton);
  routeFilters.append(availableRoutesButton, allRoutesButton);
  railFooter.append(routeFilters, navigation, zoomText);
  mapTools.append(mapArtworkRow, quickToolsRow, mapSelector, showMapButton, routeButtonsRow, walkButton, optionalButtonsRow, railFooter);
  navigation.append(zoomIn, zoomOut, followButton, fitButton);
  status.append(statusText);
  leftRail.append(mapName, status);
  mapWrap.append(canvas);
  headerActions.append(settingsButton, closeButton);
  header.append(heading, liveBadge, headerActions);
  main.append(leftRail, mapWrap, mapTools);
  root.append(style, header, main);
  document.body.appendChild(root);

  const context = canvas.getContext("2d");
  if (!context) {
    root.remove();
    console.warn("Canvas is unavailable; map window was not started.");
    return;
  }
  let timer = 0;
  let resizeObserver = null;
  let clickStartedAt = 0;
  let lastMapIdentity = null;
  let geometrySaveTimer = 0;
  const frozenEventFrames = new WeakMap();

  function saveSettings() {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          zoom: state.zoom,
          follow: state.follow,
          fitView: state.fitView,
          mode: state.mode,
          artworkResolution: state.artworkResolution,
          showEvents: state.showEvents,
          showFigures: state.showFigures,
          dimBlocked: state.dimBlocked,
          visualStyleVersion: 2,
          savedTiles: state.savedTiles,
          geometry: state.geometry,
        }),
      );
    } catch (error) {
      console.warn("Could not save standalone map preview settings.", error);
    }
  }

  function saveGeometry() {
    const rect = root.getBoundingClientRect();
    state.geometry = {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
    window.clearTimeout(geometrySaveTimer);
    geometrySaveTimer = window.setTimeout(saveSettings, 250);
  }

  function applyGeometry() {
    const width = Math.min(
      Math.max(520,       Number(state.geometry && state.geometry.width) || Math.round(window.innerWidth * 0.98)),
      window.innerWidth - 12,
    );
    const height = Math.min(
      Math.max(360,       Number(state.geometry && state.geometry.height) || Math.round(window.innerHeight * 0.96)),
      window.innerHeight - 12,
    );
    const x = Math.max(
      6,
      Math.min(
        Number.isFinite(state.geometry && state.geometry.x)
          ? state.geometry.x
          : Math.round((window.innerWidth - width) / 2),
        window.innerWidth - width - 6,
      ),
    );
    const y = Math.max(
      6,
      Math.min(
        Number.isFinite(state.geometry && state.geometry.y)
          ? state.geometry.y
          : Math.round((window.innerHeight - height) / 2),
        window.innerHeight - height - 6,
      ),
    );
    Object.assign(root.style, {
      left: x + "px",
      top: y + "px",
      width: width + "px",
      height: height + "px",
    });
  }

  function currentMapId() {
    return typeof game.$gameMap.mapId === "function" ? game.$gameMap.mapId() : 0;
  }

  function getMapName(id = state.previewMapId || currentMapId()) {
    return String(
      (game.$dataMapInfos &&
        game.$dataMapInfos[id] &&
        game.$dataMapInfos[id].name) ||
        (typeof game.$gameMap.displayName === "function" &&
          id === currentMapId() && game.$gameMap.displayName()) ||
        "Map " + id,
    );
  }

  function refreshMapSelector() {
    const currentId = currentMapId();
    const mapInfos = game.$dataMapInfos || [];
    while (mapSelector.firstChild) mapSelector.removeChild(mapSelector.firstChild);
    const mapIds = mapInfos
      .map((info, id) => (info ? id : 0))
      .filter((id) => id > 0);
    if (!mapIds.includes(currentId)) mapIds.push(currentId);
    mapIds.sort((a, b) => a - b);
    mapIds.forEach((id) => {
      const option = node("option", "", getMapName(id) + " (#" + id + ")");
      option.value = String(id);
      mapSelector.appendChild(option);
    });
    mapSelector.value = String(state.previewMapId || currentId);
  }

  function loadPreviewMap(mapId) {
    const id = Number(mapId);
    if (!Number.isInteger(id) || id <= 0) {
      statusText.textContent = "Select a valid map.";
      return;
    }
    if (id === currentMapId()) {
      state.loadingMapId = null;
      state.previewMapId = null;
      state.center = null;
      state.selection = null;
      state.route = null;
      state.walking = null;
      localArtworkCache = null;
      renderSelection();
      render();
      return;
    }
    if (state.previewMaps[id]) {
      state.loadingMapId = null;
      state.previewMapId = id;
      state.center = null;
      state.follow = false;
      state.selection = null;
      state.route = null;
      state.walking = null;
      renderSelection();
      render();
      return;
    }
    state.loadingMapId = id;
    statusText.textContent = "Loading " + getMapName(id) + "...";
    const filename = "Map" + String(id).padStart(3, "0") + ".json";
    const request = new XMLHttpRequest();
    request.open("GET", new URL("data/" + filename, window.location.href));
    request.onload = () => {
      if (state.loadingMapId !== id) return;
      if (
        request.status >= 400 ||
        ((request.status === 0 || request.status < 200) && !request.responseText)
      ) {
        state.loadingMapId = null;
        statusText.textContent = "Could not load " + filename + " (HTTP " + request.status + ").";
        return;
      }
      try {
        state.previewMaps[id] = JSON.parse(request.responseText);
        state.previewMapId = id;
        state.loadingMapId = null;
        state.center = null;
        state.follow = false;
        state.selection = null;
        state.route = null;
        state.walking = null;
        localArtworkCache = null;
        renderSelection();
        render();
      } catch (error) {
        state.loadingMapId = null;
        console.error("Could not parse map preview data.", error);
        statusText.textContent = "Could not parse " + filename + ".";
      }
    };
    request.onerror = () => {
      if (state.loadingMapId !== id) return;
      state.loadingMapId = null;
      statusText.textContent =
        "Could not load " + filename + ". The game may block requests to map data.";
    };
    request.send();
  }

  function eventKind(event) {
    let page = null;
    try {
      page = typeof event.page === "function" ? event.page() : null;
    } catch (_) {
      page = null;
    }
    const commands = (page && page.list) || [];
    if (
      commands.some((command) => {
        const parameters = command && command.parameters;
        return (
          command &&
          command.code === 201 &&
          Number(parameters && parameters[0]) === 0 &&
          Number(parameters && parameters[1]) > 0
        );
      })
    )
      return "transfer";
    if (commands.some((command) => command && command.code === 301))
      return "enemy";
    if (
      commands.some(
        (command) =>
          command &&
          command.code >= 125 &&
          command.code <= 128 &&
          command.parameters &&
          command.parameters[command.code === 125 ? 0 : 1] === 0,
      )
    )
      return "treasure";
    let characterName = event._characterName || "";
    try {
      if (typeof event.characterName === "function")
        characterName = event.characterName();
    } catch (_) {
      characterName = "";
    }
    return characterName ? "npc" : "event";
  }

  function getMarkers(mapData, liveMap) {
    if (!liveMap) {
      return ((mapData && mapData.events) || []).reduce((markers, data) => {
        if (!data) return markers;
        const pages = data.pages || [];
        const displayPage = pages[pages.length - 1];
        if (displayPage) {
          const pseudoEvent = {
            _eventId: data.id,
            _characterName:
              displayPage.image && displayPage.image.characterName,
            _trigger: displayPage.trigger,
            page: () => displayPage,
          };
          const kind = eventKind(pseudoEvent);
          if (kind !== "transfer") {
            const layer =
              { npc: "npcs", enemy: "enemies", treasure: "treasures", event: "events" }[
                kind
              ] || "events";
            if (state.layers[layer] !== false) {
              markers.push({
                id: Number(data.id) || 0,
                key: String(data.id),
                x: Number(data.x) || 0,
                y: Number(data.y) || 0,
                name: String(data.name || "Event " + data.id),
                kind,
                source: null,
              });
            }
          }
        }
        if (state.routeMode === "available") return markers;
        pages.forEach((page, pageIndex) => {
          ((page && page.list) || []).forEach((command, commandIndex) => {
            const parameters = command && command.parameters;
            if (
              !command ||
              command.code !== 201 ||
              Number(parameters && parameters[0]) !== 0 ||
              Number(parameters && parameters[1]) <= 0
            )
              return;
            const marker = {
              id: Number(data.id) || 0,
              page: pageIndex,
              commandIndex,
              key: [data.id, pageIndex, commandIndex, parameters[1]].join(":"),
              x: Number(data.x) || 0,
              y: Number(data.y) || 0,
              name: String(data.name || "Event " + data.id),
              kind: "transfer",
              toMapId: Number(command.parameters[1]),
              trigger: Number(page.trigger),
              active: false,
              source: null,
            };
            markers.push(marker);
          });
        });
        return markers;
      }, []);
    }
    const events =
      typeof game.$gameMap.events === "function"
        ? game.$gameMap.events()
        : game.$gameMap._events || [];
    const markers = events.reduce((markers, event) => {
      if (!event || event._erased || event._pageIndex === -1) return markers;
      const x = Number.isFinite(event._realX) ? event._realX : event.x;
      const y = Number.isFinite(event._realY) ? event._realY : event.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return markers;
      const id =
        Number(
          event._eventId ||
            (typeof event.eventId === "function" ? event.eventId() : 0),
        ) || 0;
      const data =
        game.$dataMap &&
        game.$dataMap.events &&
        game.$dataMap.events[id];
      const marker = {
        id,
        key: String(id),
        x,
        y,
        name: String((data && data.name) || "Event " + id),
        kind: eventKind(event),
        source: event,
      };
      if (marker.kind === "transfer") {
        const page = typeof event.page === "function" ? event.page() : null;
        const command = ((page && page.list) || []).find((entry) => {
          const parameters = entry && entry.parameters;
          return (
            entry &&
            entry.code === 201 &&
            Number(parameters && parameters[0]) === 0 &&
            Number(parameters && parameters[1]) > 0
          );
        });
        marker.toMapId = Number(command.parameters[1]);
        marker.trigger = Number(event._trigger);
        marker.active = true;
        marker.page = Number(event._pageIndex);
      }
      const layer =
        { npc: "npcs", enemy: "enemies", treasure: "treasures", event: "events", transfer: "events" }[
          marker.kind
        ] || "events";
      if (marker.kind === "transfer" || state.layers[layer] !== false)
        markers.push(marker);
      return markers;
    }, []);
    if (state.routeMode === "all") {
      const activeMarkers = markers.filter((marker) => marker.kind === "transfer");
      ((mapData && mapData.events) || []).forEach((data) => {
        if (!data) return;
        (data.pages || []).forEach((page, pageIndex) => {
          ((page && page.list) || []).forEach((command, commandIndex) => {
            const parameters = command && command.parameters;
            if (
              !command ||
              command.code !== 201 ||
              Number(parameters && parameters[0]) !== 0 ||
              Number(parameters && parameters[1]) <= 0
            )
              return;
            const targetMapId = Number(parameters[1]);
            if (
              activeMarkers.some(
                (marker) =>
                  marker.id === Number(data.id) &&
                  marker.toMapId === targetMapId &&
                  marker.page === pageIndex,
              )
            )
              return;
            markers.push({
              id: Number(data.id) || 0,
              key: [data.id, pageIndex, commandIndex].join(":"),
              page: pageIndex,
              commandIndex,
              x: Number(data.x) || 0,
              y: Number(data.y) || 0,
              name: String(data.name || "Event " + data.id),
              kind: "transfer",
              toMapId: targetMapId,
              trigger: Number(page.trigger),
              active: false,
              source: null,
            });
          });
        });
      });
    }
    return markers;
  }

  function resize() {
    const rect = mapWrap.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state.frame) render();
  }

  function cameraFor(width, height, map, player) {
    const mapWidth = Math.max(1, Number(map.width) || 1);
    const mapHeight = Math.max(1, Number(map.height) || 1);
    const zoom = state.fitView ? 1.06 : Math.max(1, Math.min(64, state.zoom));
    const unit = Math.min(width / mapWidth, height / mapHeight) * zoom;
    const center = state.follow
      ? { x: player.x + 0.5, y: player.y + 0.5 }
      : state.center || { x: mapWidth / 2, y: mapHeight / 2 };
    const bound = (value, total, span) =>
      span >= total ? total / 2 : Math.max(span / 2, Math.min(total - span / 2, value));
    const x = bound(center.x, mapWidth, width / unit);
    const y = bound(center.y, mapHeight, height / unit);
    return {
      width,
      height,
      mapWidth,
      mapHeight,
      zoom,
      unit,
      x,
      y,
      ox: width / 2 - x * unit - (state.fitView ? width * 0.033 : 0),
      oy: height / 2 - y * unit,
    };
  }

  function drawRadar(view) {
    const map = game.$gameMap;
    const startX = Math.max(0, Math.floor(-view.ox / view.unit));
    const endX = Math.min(
      view.mapWidth,
      Math.ceil((view.width - view.ox) / view.unit),
    );
    const startY = Math.max(0, Math.floor(-view.oy / view.unit));
    const endY = Math.min(
      view.mapHeight,
      Math.ceil((view.height - view.oy) / view.unit),
    );
    for (let y = startY; y < endY; y++) {
      for (let x = startX; x < endX; x++) {
        let walkable = true;
        if (typeof map.isPassable === "function") {
          walkable = [2, 4, 6, 8].some((direction) => {
            try {
              return map.isPassable(x, y, direction);
            } catch (_) {
              return true;
            }
          });
        }
        context.fillStyle = walkable ? "#52647a" : "#1d2838";
        context.fillRect(
          view.ox + x * view.unit,
          view.oy + y * view.unit,
          view.unit + 0.5,
          view.unit + 0.5,
        );
      }
    }
  }

  function drawBlockedCells(view) {
    const map = game.$gameMap;
    if (
      !state.dimBlocked ||
      typeof map.isPassable !== "function" ||
      view.unit < 2
    )
      return;
    const left = Math.max(0, Math.floor(-view.ox / view.unit));
    const right = Math.min(
      view.mapWidth,
      Math.ceil((view.width - view.ox) / view.unit),
    );
    const top = Math.max(0, Math.floor(-view.oy / view.unit));
    const bottom = Math.min(
      view.mapHeight,
      Math.ceil((view.height - view.oy) / view.unit),
    );
    context.fillStyle = "rgba(0,0,0,.42)";
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        let walkable = false;
        for (const direction of [2, 4, 6, 8]) {
          try {
            if (map.isPassable(x, y, direction)) {
              walkable = true;
              break;
            }
          } catch (error) {
            console.warn("Could not inspect map passability.", error);
            state.dimBlocked = false;
            saveSettings();
            return;
          }
        }
        if (!walkable)
          context.fillRect(
            view.ox + x * view.unit,
            view.oy + y * view.unit,
            view.unit + 0.5,
            view.unit + 0.5,
          );
      }
    }
  }

  function drawEventCells(view, markers) {
    context.save();
    markers.forEach((marker) => {
      if (marker.kind !== "transfer" && !state.showEvents) return;
      const x = view.ox + Math.floor(marker.x) * view.unit;
      const y = view.oy + Math.floor(marker.y) * view.unit;
      context.fillStyle = marker.kind === "transfer"
        ? marker.active === false
          ? "rgba(251,146,60,.18)"
          : "rgba(251,146,60,.32)"
        : "rgba(251,191,36,.2)";
      context.strokeStyle = marker.kind === "transfer"
        ? marker.active === false
          ? "rgba(251,146,60,.55)"
          : "rgba(251,146,60,.98)"
        : "rgba(251,191,36,.9)";
      context.lineWidth = 1.5;
      context.fillRect(x, y, view.unit, view.unit);
      context.strokeRect(x + 0.75, y + 0.75, view.unit - 1.5, view.unit - 1.5);
    });
    context.restore();
  }

  function drawBadge(marker, x, y, scale) {
    const radius = 8 * scale;
    context.save();
    context.translate(x, y);
    context.beginPath();
    context.moveTo(0, radius + 5);
    context.lineTo(-radius * 0.8, radius * 0.6);
    context.quadraticCurveTo(-radius * 1.5, -radius, 0, -radius);
    context.quadraticCurveTo(radius * 1.5, -radius, radius * 0.8, radius * 0.6);
    context.closePath();
    context.fillStyle = colors[marker.kind] || colors.event;
    context.strokeStyle = "#0f172a";
    context.lineWidth = 2;
    context.fill();
    context.stroke();
    context.fillStyle = "#0f172a";
    context.font = "bold " + Math.max(8, Math.round(10 * scale)) + "px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(glyphs[marker.kind] || "?", 0, 0);
    context.restore();
  }

  function frozenEventFrame(sprite) {
    if (!sprite || !sprite._character || sprite._character === game.$gamePlayer)
      return null;
    const character = sprite._character;
    const frame = sprite._frame;
    if (!frame || frame.width <= 0 || frame.height <= 0 || !sprite.bitmap)
      return null;
    const current = frozenEventFrames.get(character);
    if (!current || current.bitmap !== sprite.bitmap || current.page !== character._pageIndex) {
      const snapshot = {
        bitmap: sprite.bitmap,
        page: character._pageIndex,
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
      };
      frozenEventFrames.set(character, snapshot);
      return snapshot;
    }
    return current;
  }

  function drawCharacterSprite(
    sprite,
    x,
    y,
    tileSize,
    offsetY = 0,
    frameOverride = null,
  ) {
    if (!sprite || !sprite.bitmap || !sprite._frame) return false;
    const image =
      sprite.bitmap.canvas || sprite.bitmap._canvas || sprite.bitmap._image;
    const frame = frameOverride || sprite._frame;
    if (!image || frame.width <= 0 || frame.height <= 0) return false;
    const height = tileSize * 1.05;
    const width = height * (frame.width / frame.height);
    const footY = y + tileSize * 0.5;
    try {
      context.globalAlpha =
        (sprite._character && sprite._character._opacity !== undefined
          ? sprite._character._opacity
          : sprite.opacity !== undefined
            ? sprite.opacity
            : 255) / 255;
      context.drawImage(
        image,
        frame.x,
        frame.y,
        frame.width,
        frame.height,
        x - width / 2,
        footY - height + offsetY,
        width,
        height,
      );
      context.globalAlpha = 1;
      return true;
    } catch (error) {
      context.globalAlpha = 1;
      return false;
    }
  }

  function drawPlayer(view, player, sprites) {
    if (!state.layers.player) return;
    const x = view.ox + (player.x + 0.5) * view.unit;
    const y = view.oy + (player.y + 0.5) * view.unit;
    const radius = Math.max(12, Math.min(26, view.unit * 0.5));
    context.save();
    context.beginPath();
    context.arc(x, y - view.unit * 0.12, radius, 0, Math.PI * 2);
    context.fillStyle = "rgba(56,189,248,.22)";
    context.fill();
    context.strokeStyle = "rgba(15,23,42,.95)";
    context.lineWidth = 5;
    context.stroke();
    context.strokeStyle = "#38bdf8";
    context.lineWidth = 3;
    context.stroke();
    const playerSprite = sprites.find(
      (sprite) => sprite && sprite._character === game.$gamePlayer,
    );
    if (!drawCharacterSprite(playerSprite, x, y, view.unit)) {
      context.beginPath();
      context.arc(x, y - view.unit * 0.12, 5, 0, Math.PI * 2);
      context.fillStyle = "#38bdf8";
      context.fill();
    }
    context.restore();
  }

  function drawGrid(view) {
    if (!state.layers.grid || view.unit < 6) return;
    context.beginPath();
    context.strokeStyle = "rgba(255,255,255,.18)";
    context.lineWidth = 1;
    for (let x = Math.max(0, Math.ceil(-view.ox / view.unit)); x <= Math.min(view.mapWidth, (view.width - view.ox) / view.unit); x++) {
      const px = view.ox + x * view.unit;
      context.moveTo(px, Math.max(0, view.oy));
      context.lineTo(px, Math.min(view.height, view.oy + view.mapHeight * view.unit));
    }
    for (let y = Math.max(0, Math.ceil(-view.oy / view.unit)); y <= Math.min(view.mapHeight, (view.height - view.oy) / view.unit); y++) {
      const py = view.oy + y * view.unit;
      context.moveTo(Math.max(0, view.ox), py);
      context.lineTo(Math.min(view.width, view.ox + view.mapWidth * view.unit), py);
    }
    context.stroke();
  }

  function selectedTransfer() {
    if (!state.selection || !state.frame) return null;
    return state.frame.markers.find(
      (marker) =>
        marker.kind === "transfer" &&
        marker.active !== false &&
        state.selection.marker &&
        marker.key === state.selection.marker.key,
    ) || null;
  }

  function findWalkPath(startX, startY, goals) {
    const map = game.$gameMap;
    const player = game.$gamePlayer;
    const width = map.width();
    const height = map.height();
    const moves = [
      { direction: 2, dx: 0, dy: 1 },
      { direction: 4, dx: -1, dy: 0 },
      { direction: 6, dx: 1, dy: 0 },
      { direction: 8, dx: 0, dy: -1 },
    ];
    const key = (x, y) => y * width + x;
    const goalByKey = new Map(goals.map((goal) => [key(goal.x, goal.y), goal]));
    const startKey = key(startX, startY);
    const queue = [{ x: startX, y: startY }];
    const previous = new Map();
    const visited = new Set([startKey]);
    for (let index = 0; index < queue.length; index += 1) {
      const current = queue[index];
      const currentKey = key(current.x, current.y);
      if (goalByKey.has(currentKey)) {
        const directions = [];
        let cursor = currentKey;
        while (previous.has(cursor)) {
          const step = previous.get(cursor);
          directions.unshift(step.direction);
          cursor = step.from;
        }
        return { directions, goal: goalByKey.get(currentKey) };
      }
      for (const move of moves) {
        const x = current.x + move.dx;
        const y = current.y + move.dy;
        const nextKey = key(x, y);
        if (
          x < 0 ||
          y < 0 ||
          x >= width ||
          y >= height ||
          visited.has(nextKey) ||
          !player.canPass(current.x, current.y, move.direction)
        )
          continue;
        visited.add(nextKey);
        previous.set(nextKey, { from: currentKey, direction: move.direction });
        queue.push({ x, y });
      }
    }
    return null;
  }

  function routeGoals(marker) {
    const x = Math.floor(marker.x);
    const y = Math.floor(marker.y);
    if (marker.trigger === 0) {
      const actionEventsAtExit = game.$gameMap
        .eventsXy(x, y)
        .filter((event) => Number(event._trigger) === 0);
      if (
        actionEventsAtExit.length !== 1 ||
        Number(actionEventsAtExit[0]._eventId) !== marker.id
      )
        return [];
      return [
        { x, y: y - 1, activateDirection: 2 },
        { x: x - 1, y, activateDirection: 6 },
        { x: x + 1, y, activateDirection: 4 },
        { x, y: y + 1, activateDirection: 8 },
      ].filter(
        (goal) =>
          goal.x >= 0 &&
          goal.y >= 0 &&
          goal.x < game.$gameMap.width() &&
          goal.y < game.$gameMap.height() &&
          game.$gameMap.isValid(goal.x, goal.y),
      );
    }
    if (marker.trigger === 1) return [{ x, y }];
    return [];
  }

  function buildRoute(marker) {
    if (
      !marker ||
      !marker.toMapId ||
      typeof game.$gamePlayer.canPass !== "function"
    )
      return null;
    const startX = Math.floor(Number(game.$gamePlayer.x) || 0);
    const startY = Math.floor(Number(game.$gamePlayer.y) || 0);
    const path = findWalkPath(startX, startY, routeGoals(marker));
    return path
      ? { marker, mapId: game.$gameMap.mapId(), path, startX, startY }
      : null;
  }

  function drawRoute(view) {
    if (!state.route || state.route.mapId !== game.$gameMap.mapId()) return;
    const directions = state.walking
      ? state.walking.directions.slice(state.walking.index)
      : state.route.path.directions;
    const start = state.walking
      ? { x: state.frame.player.x, y: state.frame.player.y }
      : { x: state.route.startX, y: state.route.startY };
    const points = [{ x: start.x + 0.5, y: start.y + 0.5 }];
    let x = Math.floor(start.x);
    let y = Math.floor(start.y);
    const delta = {
      2: [0, 1],
      4: [-1, 0],
      6: [1, 0],
      8: [0, -1],
    };
    directions.forEach((direction) => {
      x += delta[direction][0];
      y += delta[direction][1];
      points.push({ x: x + 0.5, y: y + 0.5 });
    });
    points.push({
      x: state.route.path.goal.x + 0.5,
      y: state.route.path.goal.y + 0.5,
    });
    context.save();
    context.beginPath();
    points.forEach((point, index) => {
      const px = view.ox + point.x * view.unit;
      const py = view.oy + point.y * view.unit;
      if (index === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.strokeStyle = "rgba(56,189,248,.9)";
    context.lineWidth = Math.max(3, Math.min(7, view.unit * 0.16));
    context.setLineDash([8, 5]);
    context.stroke();
    context.restore();
  }

  function startWalking() {
    if (state.walking) {
      state.walking = null;
      statusText.textContent = "Route walking stopped.";
      return;
    }
    const marker = selectedTransfer();
    const route = buildRoute(marker);
    if (!route) {
      statusText.textContent =
        "No walkable route to this transfer event (only action/touch transfers are supported).";
      return;
    }
    state.route = route;
    state.walking = {
      mapId: route.mapId,
      toMapId: marker.toMapId,
      eventId: marker.id,
      directions: route.path.directions.slice(),
      goal: route.path.goal,
      trigger: marker.trigger,
      index: 0,
      waiting: false,
      startedAt: Date.now(),
    };
    state.follow = true;
    state.fitView = false;
    statusText.textContent = "Walking to transfer event " + marker.id + "...";
    saveSettings();
    render();
  }

  function updateWalking() {
    const walk = state.walking;
    if (!walk) return;
    const map = game.$gameMap;
    const player = game.$gamePlayer;
    const mapId = Number(map.mapId());
    if (mapId !== walk.mapId) {
      state.walking = null;
      state.route = null;
      statusText.textContent =
        mapId === walk.toMapId
          ? "Arrived on Map " + mapId + "."
          : "Walking stopped after an unexpected map transfer.";
      return;
    }
    if (Date.now() - walk.startedAt > 180000) {
      state.walking = null;
      statusText.textContent = "Walking stopped: transfer did not complete.";
      return;
    }
    if (
      (typeof map.isEventRunning === "function" && map.isEventRunning()) ||
      (typeof player.isMoving === "function" && player.isMoving())
    )
      return;
    if (walk.waiting) return;
    if (walk.index < walk.directions.length) {
      player.moveStraight(walk.directions[walk.index]);
      if (
        typeof player.isMovementSucceeded === "function" &&
        !player.isMovementSucceeded()
      ) {
        state.walking = null;
        statusText.textContent = "Walking stopped: the route became blocked.";
        return;
      }
      walk.index += 1;
      return;
    }
    if (walk.trigger === 0) {
      player.setDirection(walk.goal.activateDirection);
      if (
        typeof player.triggerButtonAction !== "function" ||
        !player.triggerButtonAction()
      ) {
        state.walking = null;
        statusText.textContent = "Could not activate the transfer event.";
        return;
      }
    }
    walk.waiting = true;
  }

  function bitmapImage(bitmap) {
    try {
      if (!bitmap || (bitmap.isReady && !bitmap.isReady())) return null;
      return bitmap.canvas || bitmap._canvas || bitmap._image || null;
    } catch (_) {
      return null;
    }
  }

  function createLocalTilePainter(entry, ctx, scale) {
    const proto = game.Tilemap && game.Tilemap.prototype;
    if (!proto || (!proto._drawTile && !proto._addTile)) return null;
    const painter = Object.create(proto);
    const tileWidth =
      typeof game.$gameMap.tileWidth === "function"
        ? game.$gameMap.tileWidth()
        : 48;
    const tileHeight =
      typeof game.$gameMap.tileHeight === "function"
        ? game.$gameMap.tileHeight()
        : 48;
    Object.defineProperties(painter, {
      tileWidth: { value: tileWidth },
      tileHeight: { value: tileHeight },
      _tileWidth: { value: tileWidth },
      _tileHeight: { value: tileHeight },
    });
    painter.bitmaps = entry.bitmaps;
    painter.flags = entry.flags;
    const fill = (x, y, width, height, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(
        (x * scale) / tileWidth,
        (y * scale) / tileHeight,
        (width * scale) / tileWidth,
        (height * scale) / tileHeight,
      );
    };
    const blit = (source, sx, sy, sw, sh, dx, dy, dw, dh) => {
      const image = bitmapImage(source);
      if (image)
        ctx.drawImage(
          image,
          sx,
          sy,
          sw,
          sh,
          (dx * scale) / tileWidth,
          (dy * scale) / tileHeight,
          (dw * scale) / tileWidth,
          (dh * scale) / tileHeight,
        );
    };
    const target = {
      bltImage: blit,
      blt: blit,
      fillRect: fill,
      addRect(set, sx, sy, dx, dy, width, height) {
        if (set < 0) fill(dx, dy, width, height, "rgba(0,0,0,.5)");
        else blit(entry.bitmaps[set], sx, sy, width, height, dx, dy, width, height);
      },
    };
    const drawTileMethod = (mv, mz, value, x, y) => {
      const method = painter[mv] || painter[mz];
      if (method) method.call(painter, target, value, x, y);
    };
    return {
      cell(mapData, x, y, frame, layers) {
        painter.animationFrame = frame;
        const width = mapData.width;
        const height = mapData.height;
        const read = (z, row) => {
          if (row < 0) {
            row =
              mapData.scrollType === 1 || mapData.scrollType === 3
                ? height - 1
                : -1;
          }
          return row < 0
            ? 0
            : mapData.data[(z * height + row) * width + x] || 0;
        };
        const ids = [read(0, y), read(1, y), read(2, y), read(3, y)];
        const upper = [];
        const dx = x * tileWidth;
        const dy = y * tileHeight;
        const tile = (id) => {
          if (painter.flags[id] & 0x10) upper.push(id);
          else drawTileMethod("_drawTile", "_addTile", id, dx, dy);
        };
        ctx.clearRect(x * scale, y * scale, scale, scale);
        fill(dx, dy, tileWidth, tileHeight, "#0a0a12");
        tile(ids[0]);
        tile(ids[1]);
        if (layers.shadows !== false)
          drawTileMethod("_drawShadow", "_addShadow", read(4, y), dx, dy);
        const above = read(1, y - 1);
        if (
          painter.flags[above] & 0x80 &&
          !(painter.flags[ids[1]] & 0x80) &&
          !(game.Tilemap.isShadowingTile &&
            game.Tilemap.isShadowingTile(ids[0]))
        )
          drawTileMethod("_drawTableEdge", "_addTableEdge", above, dx, dy);
        tile(ids[2]);
        tile(ids[3]);
        if (layers.upperTiles !== false)
          upper.forEach((id) =>
            drawTileMethod("_drawTile", "_addTile", id, dx, dy),
          );
        return ids.some((id) => id >= 2048 && id < 2816);
      },
    };
  }

  let localArtworkCache = null;
  function renderLocalArtwork(mapData) {
    const map = game.$gameMap;
    if (
      !mapData ||
      !mapData.data ||
      !mapData.width ||
      !mapData.height ||
      !game.ImageManager ||
      typeof game.ImageManager.loadTileset !== "function"
    )
      return null;
    const tilesetId = mapData.tilesetId;
    const tileset = game.$dataTilesets && game.$dataTilesets[tilesetId];
    if (!tileset) return null;
    const names = tileset.tilesetNames || tileset.tileset_names || [];
    const bitmaps = names.map((name) => {
      if (!name) return null;
      try {
        return game.ImageManager.loadTileset(name);
      } catch (_) {
        return null;
      }
    });
    const images = bitmaps.map(bitmapImage);
    if (!images.some(Boolean)) return null;
    const width = mapData.width;
    const height = mapData.height;
    const tileWidth =
      typeof map.tileWidth === "function" ? map.tileWidth() : 48;
    const tileHeight =
      typeof map.tileHeight === "function" ? map.tileHeight() : 48;
    const bundleScale = Math.min(
      24,
      Math.floor(2048 / Math.max(width, height)),
    );
    const scale =
      state.artworkResolution === "mv-bundle"
        ? Math.max(bundleScale - (bundleScale % 2), 2)
        : Math.max(
            1,
            Math.min(
              48,
              Math.floor(4096 / Math.max(width, height)),
              Math.floor(Math.sqrt(8388608 / (width * height))),
            ),
          );
    const cacheKey = [
      tilesetId,
      width,
      height,
      tileWidth,
      tileHeight,
      scale,
      state.layers.shadows !== false,
      state.layers.upperTiles !== false,
      images.map(Boolean).join(),
    ].join(":");
    if (
      !localArtworkCache ||
      localArtworkCache.map !== mapData ||
      localArtworkCache.tiles !== mapData.data ||
      localArtworkCache.key !== cacheKey ||
      localArtworkCache.flags !== tileset.flags
    ) {
      const art = document.createElement("canvas");
      art.width = width * scale;
      art.height = height * scale;
      const artContext = art.getContext("2d");
      if (!artContext) return null;
      artContext.imageSmoothingEnabled = false;
      const entry = { bitmaps, flags: tileset.flags || [] };
      const painter = createLocalTilePainter(entry, artContext, scale);
      if (!painter) return null;
      const frame = Math.floor(
        ((game.Graphics && game.Graphics.frameCount) || 0) / 30,
      );
      const animated = [];
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (painter.cell(mapData, x, y, frame, state.layers))
            animated.push({ x, y });
      localArtworkCache = {
        map: mapData,
        tiles: mapData.data,
        flags: tileset.flags,
        key: cacheKey,
        canvas: art,
        painter,
        animated,
        frame,
      };
    } else {
      const frame = Math.floor(
        ((game.Graphics && game.Graphics.frameCount) || 0) / 30,
      );
      if (frame !== localArtworkCache.frame) {
        localArtworkCache.animated.forEach(({ x, y }) =>
          localArtworkCache.painter.cell(mapData, x, y, frame, state.layers),
        );
        localArtworkCache.frame = frame;
      }
    }
    return localArtworkCache.canvas;
  }

  function getArtwork(mapData, liveMap) {
    if (!state.layers.background || state.mode !== "realistic") return null;
    const localArtwork = renderLocalArtwork(mapData);
    if (localArtwork) return localArtwork;
    if (!liveMap) return null;
    const renderer = game.__cheatMapArtwork;
    if (renderer && typeof renderer.render === "function") {
      try {
        const image = renderer.render();
        if (image) return image;
      } catch (_) {
        // Fall through to the standalone Tilemap renderer.
      }
    }
    return null;
  }

  function render() {
    if (!root.isConnected) return;
    const mapId = state.previewMapId || currentMapId();
    const liveMap = mapId === currentMapId();
    if (
      liveMap &&
      state.frame &&
      state.frame.liveMap &&
      state.frame.mapId !== mapId
    )
      refreshMapSelector();
    const map = liveMap ? game.$dataMap : state.previewMaps[mapId];
    const playerObject = game.$gamePlayer;
    if (!map || !playerObject) {
      statusText.textContent = "No active map";
      return;
    }
    if (!liveMap && !map.data) {
      statusText.textContent = "Map data is unavailable.";
      return;
    }
    const rect = mapWrap.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const player = liveMap ? {
      x: Number.isFinite(playerObject._realX)
        ? playerObject._realX
        : Number(playerObject.x) || 0,
      y: Number.isFinite(playerObject._realY)
        ? playerObject._realY
        : Number(playerObject.y) || 0,
      direction:
        typeof playerObject.direction === "function"
          ? playerObject.direction()
          : playerObject._direction || 2,
    } : {
      x: map.width / 2,
      y: map.height / 2,
      direction: 2,
    };
    if (lastMapIdentity !== map) {
      lastMapIdentity = map;
      state.center = null;
      state.selection = null;
    }
    state.frame = {
      map,
      mapId,
      liveMap,
      player,
      markers: getMarkers(map, liveMap),
    };
    const view = cameraFor(width, height, map, player);
    state.camera = view;

    context.clearRect(0, 0, width, height);
    context.fillStyle = "#101923";
    context.fillRect(0, 0, width, height);
    const base = getArtwork(map, liveMap);
    if (base) {
      context.imageSmoothingEnabled = false;
      context.drawImage(
        base,
        view.ox,
        view.oy,
        view.mapWidth * view.unit,
        view.mapHeight * view.unit,
      );
    } else if (state.layers.background && liveMap) {
      drawRadar(view);
    }
    if (liveMap) drawBlockedCells(view);
    drawGrid(view);
    if (liveMap) drawRoute(view);
    drawEventCells(view, state.frame.markers);
    const sprites =
      liveMap &&
      state.showFigures &&
      state.layers.sprites &&
      game.SceneManager &&
      game.SceneManager._scene &&
      game.SceneManager._scene._spriteset &&
      game.SceneManager._scene._spriteset._characterSprites;
    state.frame.markers.forEach((marker) => {
      const x = view.ox + (marker.x + 0.5) * view.unit;
      const y = view.oy + (marker.y + 0.5) * view.unit;
      if (x < -40 || y < -64 || x > width + 40 || y > height + 64) return;
      let drawn = false;
      const sprite =
        sprites &&
        sprites.find((candidate) => candidate && candidate._character === marker.source);
      const image =
        sprite &&
        sprite.bitmap &&
        (sprite.bitmap.canvas || sprite.bitmap._canvas || sprite.bitmap._image);
      const frame = sprite && sprite._frame;
      if (
        image &&
        frame &&
        frame.width > 0 &&
        frame.height > 0 &&
        marker.source._opacity !== 0
      ) {
        try {
          drawn = drawCharacterSprite(
            sprite,
            x,
            y,
            view.unit,
            view.unit * 0.15,
            frozenEventFrame(sprite),
          );
        } catch (_) {
          context.globalAlpha = 1;
        }
      }
      if (!drawn) drawBadge(marker, x, y, Math.max(0.65, Math.min(1.2, view.unit / 24)));
      if (state.layers.labels) {
        const label = marker.name + " #" + marker.id;
        context.font = "11px sans-serif";
        context.fillStyle = "#0f172ae8";
        context.fillRect(x + 10, y - 22, Math.min(220, label.length * 7 + 10), 18);
        context.fillStyle = "#fff";
        context.fillText(label, x + 15, y - 8, 210);
      }
    });
    if (state.selection) {
      context.strokeStyle = "#fff";
      context.lineWidth = 2;
      context.strokeRect(
        view.ox + state.selection.x * view.unit,
        view.oy + state.selection.y * view.unit,
        view.unit,
        view.unit,
      );
    }
    if (liveMap) drawPlayer(view, player, sprites || []);
    mapName.textContent = getMapName(mapId);
    statusText.textContent =
      (liveMap
        ? "You · X " + Math.floor(player.x) + " · Y " + Math.floor(player.y) + " · "
        : "Map preview · ") +
      (state.walking
        ? "Walking to transfer on Map " + state.walking.mapId
        : state.route
          ? "Route to " + state.route.marker.name + " (Map " + state.route.marker.toMapId + ")"
          : base ? "Map artwork" : liveMap ? "Passability radar" : "Artwork unavailable");
    zoomText.textContent = Math.round(view.zoom * 100) + "%";
    followButton.classList.toggle("active", state.follow);
    eventsButton.classList.toggle("active", state.showEvents);
    figuresButton.classList.toggle("active", state.showFigures);
    blockedButton.classList.toggle("active", state.dimBlocked);
    modeButton.textContent = base ? "Game artwork" : "Radar / passability";
    savePickedButton.disabled = !state.selection;
    routeButton.disabled = !liveMap || !selectedTransfer();
    walkButton.disabled = !state.walking && (!liveMap || !selectedTransfer());
    nextMapButton.disabled = !selectedTransfer();
    availableRoutesButton.classList.toggle(
      "active",
      state.routeMode === "available",
    );
    allRoutesButton.classList.toggle("active", state.routeMode === "all");
    walkButton.textContent = state.walking ? "Stop walking" : "Walk route";
    routeButton.classList.toggle("active", !!state.route);
    walkButton.classList.toggle("active", !!state.walking);
  }

  function addDrawer(name) {
    closeDrawer();
    state.drawer = name;
    const drawer = node(
      "aside",
      "mm-drawer",
    );
    drawer.setAttribute(
      "aria-label",
      name === "find"
        ? "Find on map"
        : name === "layers"
          ? "Map layers"
          : "Map settings",
    );
    const drawerTitle =
      name === "find"
        ? "Find on map"
        : name === "layers"
          ? "Layers & markers"
          : "Map settings";
    const drawerHeader = node("header", "mm-drawer-head");
    const close = node("button", "mm-button", "×");
    close.setAttribute("aria-label", "Close map settings");
    close.addEventListener("click", closeDrawer);
    drawerHeader.append(node("strong", "", drawerTitle), close);
    drawer.append(drawerHeader);
    if (name === "find") {
      const input = node("input", "mm-input");
      input.type = "search";
      input.placeholder = "Name or event ID";
      input.setAttribute("aria-label", "Name or event ID");
      input.value = state.search;
      const results = node("div", "mm-list");
      input.addEventListener("input", () => {
        state.search = input.value;
        renderSearch(results);
      });
      drawer.append(input, results);
      renderSearch(results);
    } else if (name === "layers") {
      Object.keys(layerLabels).forEach((key) => {
        const label = node("label", "mm-toggle");
        const input = node("input");
        input.type = "checkbox";
        input.checked = state.layers[key] !== false;
        input.addEventListener("change", () => {
          state.layers[key] = input.checked;
          render();
        });
        row.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") row.click();
        });
        label.append(input, node("span", "", layerLabels[key]));
        drawer.append(label);
      });
      drawer.append(
        node(
          "p",
          "mm-help",
          "Layers affect the standalone preview only. The game itself is unchanged.",
        ),
      );
    } else {
      const mode = node("select", "mm-input");
      mode.setAttribute("aria-label", "Map display");
      [
        ["realistic", "Game artwork"],
        ["radar", "Radar / passability"],
      ].forEach(([value, label]) => {
        const option = node("option", "", label);
        option.value = value;
        mode.appendChild(option);
      });
      mode.value = state.mode;
      mode.addEventListener("change", () => {
        state.mode = mode.value;
        saveSettings();
        render();
      });
      drawer.append(node("label", "mm-toggle", "Map display"), mode);
      const resolution = node("select", "mm-input");
      resolution.setAttribute("aria-label", "Artwork resolution");
      [
        ["high", "High resolution (up to 48 px per tile)"],
        ["mv-bundle", "MV bundle sizing (2–24 px per tile)"],
      ].forEach(([value, label]) => {
        const option = node("option", "", label);
        option.value = value;
        resolution.appendChild(option);
      });
      resolution.value = state.artworkResolution;
      resolution.addEventListener("change", () => {
        state.artworkResolution = resolution.value;
        localArtworkCache = null;
        saveSettings();
        render();
      });
      drawer.append(
        node("label", "mm-toggle", "Artwork resolution"),
        resolution,
        node(
          "p",
          "mm-help",
          "MV bundle sizing caps the artwork canvas at about 2,048 px per side. This compares resolution sizing; the standalone renderer does not copy the bundle's progressive row scheduler.",
        ),
      );
      const legendToggle = node("button", "mm-button", "Toggle marker legend");
      legendToggle.addEventListener("click", () => {
        state.showLegend = !state.showLegend;
        renderLegend();
      });
      drawer.append(legendToggle);
      drawer.append(node("strong", "mm-help", "Saved DevTools tiles"));
      const savedList = node("div", "mm-list");
      if (!state.savedTiles.length) {
        savedList.append(
          node("div", "mm-empty", "No tiles saved from this preview yet."),
        );
      } else {
        state.savedTiles.forEach((tile, index) => {
          const row = node("div", "mm-result");
          row.setAttribute("role", "button");
          row.tabIndex = 0;
          row.append(
            node("span", "mm-result-name", tile.mapName || "Map " + tile.mapId),
            node("small", "mm-result-meta", "X " + tile.x + " · Y " + tile.y),
          );
          row.addEventListener("click", () => {
            if (tile.mapId !== game.$gameMap.mapId()) {
              statusText.textContent =
                "Saved tile belongs to map " + tile.mapId + ".";
              return;
            }
            state.selection = { x: tile.x, y: tile.y, marker: null };
            state.follow = false;
            state.fitView = false;
            state.center = { x: tile.x + 0.5, y: tile.y + 0.5 };
            state.zoom = Math.max(state.zoom, 2);
            closeDrawer();
            renderSelection();
            render();
          });
          const remove = node("button", "mm-button", "×");
          remove.setAttribute("aria-label", "Remove saved tile");
          remove.addEventListener("click", (event) => {
            event.stopPropagation();
            state.savedTiles.splice(index, 1);
            saveSettings();
            addDrawer("settings");
          });
          row.appendChild(remove);
          savedList.appendChild(row);
        });
      }
      drawer.appendChild(savedList);
      drawer.append(
        node(
          "p",
          "mm-help",
          "Saved tiles are local to this DevTools preview; they do not modify the game's Saved Locations.",
        ),
      );
    }
    main.appendChild(drawer);
    [findButton, layersButton, settingsButton].forEach((button) =>
      button.classList.toggle(
        "active",
        (name === "find" && button === findButton) ||
          (name === "layers" && button === layersButton) ||
          (name === "settings" && button === settingsButton),
      ),
    );
  }

  function closeDrawer() {
    const drawer = main.querySelector(".mm-drawer");
    if (drawer) drawer.remove();
    state.drawer = "";
    [findButton, layersButton, settingsButton].forEach((button) =>
      button.classList.remove("active"),
    );
  }

  function renderSearch(results) {
    results.replaceChildren();
    const query = state.search.trim().toLowerCase();
    const rows = (state.frame ? state.frame.markers : [])
      .filter(
        (marker) =>
          !query ||
          (marker.name + " #" + marker.id).toLowerCase().includes(query),
      )
      .slice(0, 40);
    if (!rows.length) {
      results.append(node("div", "mm-empty", "No visible events match."));
      return;
    }
    rows.forEach((marker) => {
      const button = node("button", "mm-result");
      button.type = "button";
      const kind = node("span", "mm-result-kind", marker.kind);
      kind.style.color = colors[marker.kind] || colors.event;
      button.append(
        kind,
        node("span", "mm-result-name", marker.name),
        node(
          "small",
          "mm-result-meta",
          "#" + marker.id + " · " + Math.floor(marker.x) + ", " + Math.floor(marker.y),
        ),
      );
      button.addEventListener("click", () => {
        state.selection = { x: Math.floor(marker.x), y: Math.floor(marker.y), marker };
        state.follow = false;
        state.fitView = false;
        state.center = { x: marker.x + 0.5, y: marker.y + 0.5 };
        state.zoom = Math.max(state.zoom, 2);
        closeDrawer();
        renderSelection();
        render();
      });
      results.appendChild(button);
    });
  }

  function renderLegend() {
    const existing = mapWrap.querySelector(".mm-legend");
    if (existing) existing.remove();
    if (!state.showLegend) return;
    const legend = node("aside", "mm-legend");
    [
      ["player", "Player", "#38bdf8", "▶"],
      ["npc", "NPC", colors.npc, glyphs.npc],
      ["enemy", "Enemy", colors.enemy, glyphs.enemy],
      ["treasure", "Treasure", colors.treasure, glyphs.treasure],
      ["event", "Event", colors.event, glyphs.event],
      ["transfer", "Map transfer", colors.transfer, glyphs.transfer],
    ].forEach(([, label, color, glyph]) => {
      const row = node("div", "mm-legend-row");
      const dot = node("span", "mm-legend-dot", glyph);
      dot.style.background = color;
      row.append(dot, node("span", "", label));
      legend.appendChild(row);
    });
    mapWrap.appendChild(legend);
  }

  function renderSelection() {
    const old = mapWrap.querySelector(".mm-selection");
    if (old) old.remove();
    if (!state.selection) return;
    const { x, y, marker } = state.selection;
    const card = node("div", "mm-selection");
    const kind = marker ? marker.kind : "location";
    const label = marker ? marker.name : "Selected location";
    const kindLine = node("span", "mm-selection-kind", kind);
    kindLine.style.color = colors[kind] || "#cbd5e1";
    card.append(
      kindLine,
      node("strong", "", label),
      node(
        "small",
        "",
        "X " +
          x +
          " · Y " +
          y +
          (marker ? " · #" + marker.id : "") +
          (marker && marker.toMapId ? " · → Map " + marker.toMapId : "") +
          (marker && marker.active === false ? " · inactive page" : ""),
      ),
    );
    const actions = node("div", "mm-selection-actions");
    if (marker && marker.kind === "transfer") {
      const routeAction = node("button", "mm-button", "Route");
      routeAction.disabled = !state.frame.liveMap || marker.active === false;
      routeAction.addEventListener("click", () => routeButton.click());
      const walkAction = node("button", "mm-button", "Walk");
      walkAction.disabled = !state.frame.liveMap || marker.active === false;
      walkAction.addEventListener("click", () => walkButton.click());
      actions.append(routeAction, walkAction);
    }
    const saveButton = node("button", "mm-button", "Save tile");
    saveButton.addEventListener("click", savePickedTile);
    actions.append(saveButton);
    card.appendChild(actions);
    mapWrap.appendChild(card);
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function selectAt(event) {
    if (!state.camera || !state.frame || Date.now() < state.suppressClickUntil)
      return;
    const p = point(event);
    const view = state.camera;
    const x = (p.x - view.ox) / view.unit;
    const y = (p.y - view.oy) / view.unit;
    const transfers = (state.frame.markers || []).filter(
      (row) => row.kind === "transfer",
    );
    const onTile = transfers.filter(
      (row) =>
        Math.floor(row.x) === Math.floor(x) &&
        Math.floor(row.y) === Math.floor(y),
    );
    const hitRadius = Math.max(12, Math.min(20, view.unit * 0.65));
    const marker =
      onTile
        .map((row) => ({
          row,
          distance: Math.hypot(
            p.x - (view.ox + (row.x + 0.5) * view.unit),
            p.y - (view.oy + (row.y + 0.5) * view.unit),
          ),
        }))
        .sort((a, b) => a.distance - b.distance)[0]?.row ||
      transfers
        .map((row) => ({
          row,
          distance: Math.hypot(
            p.x - (view.ox + (row.x + 0.5) * view.unit),
            p.y - (view.oy + (row.y + 0.5) * view.unit),
          ),
        }))
        .filter((hit) => hit.distance <= hitRadius)
        .sort((a, b) => a.distance - b.distance)[0]?.row;
    if (!marker) return;
    state.selection = {
      x: Math.floor(marker.x),
      y: Math.floor(marker.y),
      marker,
    };
    state.route =
      state.frame.liveMap && marker.active !== false
        ? buildRoute(marker)
        : null;
    closeDrawer();
    renderSelection();
    render();
  }

  function savePickedTile() {
    if (!state.selection) return;
    const mapId =
      state.frame ? state.frame.mapId : currentMapId();
    state.savedTiles.push({
      name: "",
      mapId,
      mapName: getMapName(mapId),
      x: state.selection.x,
      y: state.selection.y,
    });
    saveSettings();
    statusText.textContent =
      "Saved tile X " +
      state.selection.x +
      " · Y " +
      state.selection.y +
      " to this DevTools preview.";
  }

  function zoomBy(factor) {
    state.follow = false;
    state.fitView = false;
    state.zoom = Math.max(1, Math.min(64, state.zoom * factor));
    saveSettings();
    render();
  }
  function fitMap() {
    state.zoom = 1.06;
    state.follow = false;
    state.center = null;
    state.fitView = true;
    saveSettings();
    render();
  }
  function followPlayer() {
    state.follow = true;
    state.fitView = false;
    state.center = null;
    saveSettings();
    render();
  }
  function keyDown(event) {
    if (event.key === "Escape") {
      close();
      return;
    }
    if (event.target && /INPUT|SELECT|TEXTAREA/.test(event.target.tagName))
      return;
    if (event.key === "+" || event.key === "=") zoomBy(1.3);
    else if (event.key === "-") zoomBy(1 / 1.3);
    else if (event.key === "0") fitMap();
    else if (event.key.toLowerCase() === "f") followPlayer();
    else if (state.camera && /^Arrow/.test(event.key)) {
      event.preventDefault();
      state.follow = false;
      state.fitView = false;
      const step = Math.max(1, 24 / state.camera.unit);
      const direction = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[event.key];
      const current = state.center || {
        x: state.frame.player.x + 0.5,
        y: state.frame.player.y + 0.5,
      };
      state.center = { x: current.x + direction[0], y: current.y + direction[1] };
      render();
    }
  }
  function close() {
    clearInterval(timer);
    window.clearTimeout(geometrySaveTimer);
    window.removeEventListener("keydown", keyDown, true);
    window.removeEventListener("resize", resize);
    if (resizeObserver) resizeObserver.disconnect();
    root.remove();
    delete window[key];
  }

  findButton.addEventListener("click", () =>
    state.drawer === "find" ? closeDrawer() : addDrawer("find"),
  );
  layersButton.addEventListener("click", () =>
    state.drawer === "layers" ? closeDrawer() : addDrawer("layers"),
  );
  settingsButton.addEventListener("click", () =>
    state.drawer === "settings" ? closeDrawer() : addDrawer("settings"),
  );
  closeButton.addEventListener("click", close);
  modeButton.addEventListener("click", () => {
    state.mode = state.mode === "realistic" ? "radar" : "realistic";
    saveSettings();
    render();
  });
  availableRoutesButton.addEventListener("click", () => {
    state.routeMode = "available";
    if (state.selection && state.selection.marker.active === false) {
      state.selection = null;
      state.route = null;
      renderSelection();
    }
    render();
  });
  allRoutesButton.addEventListener("click", () => {
    state.routeMode = "all";
    render();
  });
  eventsButton.addEventListener("click", () => {
    state.showEvents = !state.showEvents;
    saveSettings();
    render();
  });
  figuresButton.addEventListener("click", () => {
    state.showFigures = !state.showFigures;
    saveSettings();
    render();
  });
  blockedButton.addEventListener("click", () => {
    state.dimBlocked = !state.dimBlocked;
    saveSettings();
    render();
  });
  legendButton.addEventListener("click", () => {
    state.showLegend = !state.showLegend;
    renderLegend();
  });
  zoomIn.addEventListener("click", () => zoomBy(1.3));
  zoomOut.addEventListener("click", () => zoomBy(1 / 1.3));
  followButton.addEventListener("click", followPlayer);
  fitButton.addEventListener("click", fitMap);
  savePickedButton.addEventListener("click", savePickedTile);
  showMapButton.addEventListener("click", () => loadPreviewMap(mapSelector.value));
  routeButton.addEventListener("click", () => {
    const route = buildRoute(selectedTransfer());
    if (!route) {
      statusText.textContent = "No walkable route to the selected transfer event.";
      return;
    }
    state.route = route;
    state.walking = null;
    statusText.textContent =
      "Route to Map " + route.marker.toMapId + " via Event " + route.marker.id + ".";
    render();
  });
  nextMapButton.addEventListener("click", () => {
    const marker = selectedTransfer();
    if (!marker) {
      statusText.textContent = "Select an active transfer event first.";
      return;
    }
    mapSelector.value = String(marker.toMapId);
    loadPreviewMap(marker.toMapId);
  });
  walkButton.addEventListener("click", startWalking);
  [
    "pointerdown",
    "pointerup",
    "pointermove",
    "pointercancel",
    "mousedown",
    "mouseup",
    "mousemove",
    "touchstart",
    "touchend",
    "touchmove",
    "touchcancel",
    "click",
    "dblclick",
    "auxclick",
    "contextmenu",
  ].forEach((type) => {
    canvas.addEventListener(
      type,
      (event) => {
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
  });
  canvas.addEventListener("click", selectAt);
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15);
    },
    { passive: false },
  );
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !state.camera) return;
    state.drag = { x: event.clientX, y: event.clientY, center: state.center, follow: state.follow };
    clickStartedAt = Date.now();
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!state.drag || !state.camera) return;
    const dx = event.clientX - state.drag.x;
    const dy = event.clientY - state.drag.y;
    if (Math.abs(dx) + Math.abs(dy) < 4 && Date.now() - clickStartedAt < 500)
      return;
    const origin = state.drag.center || {
      x: state.frame.player.x + 0.5,
      y: state.frame.player.y + 0.5,
    };
    state.follow = false;
    state.center = {
      x: origin.x - dx / state.camera.unit,
      y: origin.y - dy / state.camera.unit,
    };
    render();
  });
  canvas.addEventListener("pointerup", (event) => {
    if (state.drag) {
      const moved =
        Math.abs(event.clientX - state.drag.x) +
          Math.abs(event.clientY - state.drag.y) >=
        4;
      if (moved) state.suppressClickUntil = Date.now() + 300;
    }
    state.drag = null;
  });
  window.addEventListener("keydown", keyDown, true);
  window.addEventListener("resize", resize);
  window.addEventListener("resize", saveGeometry);
  root.addEventListener("pointerdown", (event) => {
    if (
      !event.target.closest(".mm-header") ||
      event.target.closest("button") ||
      event.button !== 0
    )
      return;
    const rect = root.getBoundingClientRect();
    state.windowDrag = {
      x: event.clientX,
      y: event.clientY,
      left: rect.left,
      top: rect.top,
    };
    root.setPointerCapture(event.pointerId);
  });
  root.addEventListener("pointermove", (event) => {
    if (!state.windowDrag) return;
    root.style.left =
      Math.max(
        0,
        Math.min(
          window.innerWidth - root.offsetWidth,
          state.windowDrag.left + event.clientX - state.windowDrag.x,
        ),
      ) + "px";
    root.style.top =
      Math.max(
        0,
        Math.min(
          window.innerHeight - root.offsetHeight,
          state.windowDrag.top + event.clientY - state.windowDrag.y,
        ),
      ) + "px";
    resize();
  });
  root.addEventListener("pointerup", () => {
    if (state.windowDrag) saveGeometry();
    state.windowDrag = null;
  });
  if (window.ResizeObserver) {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mapWrap);
  }
  refreshMapSelector();
  applyGeometry();
  window[key] = close;
  resize();
  render();
  timer = setInterval(() => {
    updateWalking();
    if (state.drawer === "find" && state.frame) {
      const results = main.querySelector(".mm-list");
      if (results) renderSearch(results);
    }
    render();
  }, 250);
})();
