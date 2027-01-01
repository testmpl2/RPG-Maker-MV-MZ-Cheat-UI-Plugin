/*:
 * @author testrpgpro
 *
 * @help
 * Plugin commands:
 *   MapConnections OPEN
 *   MapConnections CLOSE
 *   MapConnections TOGGLE
 *   MapConnections REBUILD
 */
(function () {
    "use strict";

    var CACHE_FILE = "MapConnections.json";
    var CACHE_VERSION = 5;
    var ACTIVE_ROUTES_FILE = "MapConnectionsActive.json";
    var ACTIVE_ROUTES_VERSION = 1;
    var fs;
    var path;
    var dataDirectory;
    var lastActiveRouteCaptureSignature = null;

    function findDataDirectory() {
        var candidates = [];
        if (window.RPGMAKER_DATA_DIR) {
            candidates.push(path.resolve(window.RPGMAKER_DATA_DIR));
        }
        candidates.push(path.resolve(process.cwd(), "www", "data"));
        candidates.push(path.resolve(process.cwd(), "data"));
        if (process.mainModule && process.mainModule.filename) {
            var mainDirectory = path.dirname(process.mainModule.filename);
            candidates.push(path.resolve(mainDirectory, "..", "data"));
            candidates.push(path.resolve(mainDirectory, "..", "..", "www", "data"));
        }

        for (var i = 0; i < candidates.length; i++) {
            if (fs.existsSync(path.join(candidates[i], "MapInfos.json"))) {
                return candidates[i];
            }
        }
        throw new Error(
            "Could not find MapInfos.json. Set window.RPGMAKER_DATA_DIR to the game's data folder."
        );
    }

    function mapFilesIn(dataDir) {
        return fs
        .readdirSync(dataDir)
        .map(function (file) {
            var match = /^Map(\d+)\.json$/i.exec(file);
            return match ? { file: file, mapId: Number(match[1]) } : null;
        })
        .filter(Boolean)
        .sort(function (a, b) {
            return a.mapId - b.mapId;
        });
    }

    function directionForEvent(event, map) {
        var x = Number(event.x) || 0;
        var y = Number(event.y) || 0;
        var width = Math.max(1, Number(map.width) || 1);
        var height = Math.max(1, Number(map.height) || 1);
        var horizontalDistance = Math.min(x, Math.max(0, width - 1 - x));
        var verticalDistance = Math.min(y, Math.max(0, height - 1 - y));
        if (horizontalDistance < verticalDistance) {
            return x < width / 2 ? "left" : "right";
        }
        return y < height / 2 ? "top" : "bottom";
    }

    function findRoute(fromMapId, toMapId, transfers, maps) {
        function search(allowReverse) {
            var queue = [fromMapId];
            var visited = {};
            var previous = {};
            visited[fromMapId] = true;

            while (queue.length) {
                var currentMapId = queue.shift();
                for (var i = 0; i < transfers.length; i++) {
                    var transfer = transfers[i];
                    var from = Number(transfer.fromMapId);
                    var to = Number(transfer.toMapId);
                    var nextMapId;
                    var followsTransferDirection;
                    if (from === currentMapId) {
                        nextMapId = to;
                        followsTransferDirection = true;
                    } else if (allowReverse && to === currentMapId) {
                        nextMapId = from;
                        followsTransferDirection = false;
                    } else {
                        continue;
                    }
                    if (!maps[nextMapId] || visited[nextMapId]) continue;
                    visited[nextMapId] = true;
                    previous[nextMapId] = {
                        mapId: currentMapId,
                        transfer: transfer,
                        followsTransferDirection: followsTransferDirection,
                    };
                    if (nextMapId === toMapId) {
                        var route = [];
                        var cursor = toMapId;
                        while (cursor !== fromMapId) {
                            var step = previous[cursor];
                            route.unshift({
                                fromMapId: step.mapId,
                                toMapId: cursor,
                                transfer: step.transfer,
                                usable: step.followsTransferDirection,
                            });
                            cursor = step.mapId;
                        }
                        return route;
                    }
                    queue.push(nextMapId);
                }
            }
            return null;
        }

        if (fromMapId === toMapId) return { route: [], exact: true };
        var directedRoute = search(false);
        if (directedRoute) return { route: directedRoute, exact: true };
        var approximateRoute = search(true);
        if (approximateRoute) return { route: approximateRoute, exact: false };

        function reachable(start, reverse) {
            var visited = {};
            var queue = [start];
            visited[start] = true;
            while (queue.length) {
                var mapId = queue.shift();
                transfers.forEach(function (transfer) {
                    var from = Number(transfer.fromMapId);
                    var to = Number(transfer.toMapId);
                    var next = reverse ? (to === mapId ? from : null) : (from === mapId ? to : null);
                    if (next !== null && maps[next] && !visited[next]) {
                        visited[next] = true;
                        queue.push(next);
                    }
                });
            }
            return Object.keys(visited).map(Number);
        }

        return {
            route: null,
            exact: false,
            reachableFromStart: reachable(fromMapId, false),
 canReachTarget: reachable(toMapId, true),
        };
    }

    function mapDistancesFrom(startMapId, transfers, maps) {
        var distances = {};
        var queue = [Number(startMapId)];
        distances[startMapId] = 0;
        while (queue.length) {
            var currentMapId = queue.shift();
            transfers.forEach(function (transfer) {
                var fromMapId = Number(transfer.fromMapId);
                var toMapId = Number(transfer.toMapId);
                var nextMapId =
                fromMapId === currentMapId
                ? toMapId
                : toMapId === currentMapId
                ? fromMapId
                : null;
                if (
                    nextMapId !== null &&
                    maps[nextMapId] &&
                    distances[nextMapId] === undefined
                ) {
                    distances[nextMapId] = distances[currentMapId] + 1;
                    queue.push(nextMapId);
                }
            });
        }
        return distances;
    }

    function findWalkPath(startX, startY, goals) {
        var width = $gameMap.width();
        var height = $gameMap.height();
        var queue = [{ x: startX, y: startY }];
        var queueIndex = 0;
        var visited = {};
        var previous = {};
        var directions = [
            { direction: 2, dx: 0, dy: 1 },
            { direction: 4, dx: -1, dy: 0 },
            { direction: 6, dx: 1, dy: 0 },
            { direction: 8, dx: 0, dy: -1 },
        ];
        var goalByKey = {};
        goals.forEach(function (goal) {
            goalByKey[goal.y * width + goal.x] = goal;
        });
        function key(x, y) {
            return y * width + x;
        }

        visited[key(startX, startY)] = true;
        while (queueIndex < queue.length) {
            var current = queue[queueIndex++];
            var currentKey = key(current.x, current.y);
            if (goalByKey[currentKey]) {
                var directionsToGoal = [];
                var cursor = currentKey;
                while (previous[cursor]) {
                    directionsToGoal.unshift(previous[cursor].direction);
                    cursor = previous[cursor].fromKey;
                }
                return {
                    directions: directionsToGoal,
                    goal: goalByKey[currentKey],
                };
            }

            directions.forEach(function (move) {
                var nextX = current.x + move.dx;
                var nextY = current.y + move.dy;
                var nextKey = key(nextX, nextY);
                if (
                    nextX < 0 ||
                    nextY < 0 ||
                    nextX >= width ||
                    nextY >= height ||
                    visited[nextKey] ||
                    !$gamePlayer.canPass(current.x, current.y, move.direction)
                ) {
                    return;
                }
                visited[nextKey] = true;
                previous[nextKey] = {
                    fromKey: currentKey,
                    direction: move.direction,
                };
                queue.push({ x: nextX, y: nextY });
            });
        }
        return null;
    }

    function walkingGoalsForEvent(event, trigger) {
        if (trigger === 0) {
            var actionEventsAtExit = $gameMap.eventsXy(event.x, event.y).filter(
                function (exitEvent) {
                    return Number(exitEvent._trigger) === 0;
                }
            );
            if (actionEventsAtExit.length !== 1 || actionEventsAtExit[0] !== event) {
                return [];
            }
        }
        if (trigger === 0 || trigger === 1) {
            return [
                { direction: 2, dx: 0, dy: -1 },
                { direction: 4, dx: 1, dy: 0 },
                { direction: 6, dx: -1, dy: 0 },
                { direction: 8, dx: 0, dy: 1 },
            ]
            .map(function (adjacent) {
                var x = event.x + adjacent.dx;
                var y = event.y + adjacent.dy;
                return $gameMap.isValid(x, y)
                ? {
                    x: x,
                    y: y,
                    activateDirection: adjacent.direction,
                }
                : null;
            })
            .filter(Boolean);
        }
        return [];
    }

    function pointsForWalkPath(startX, startY, directions) {
        var points = [{ x: startX, y: startY }];
        var deltas = {
            2: { x: 0, y: 1 },
            4: { x: -1, y: 0 },
            6: { x: 1, y: 0 },
            8: { x: 0, y: -1 },
        };
        directions.forEach(function (direction) {
            var delta = deltas[direction];
            var previous = points[points.length - 1];
            points.push({ x: previous.x + delta.x, y: previous.y + delta.y });
        });
        return points;
    }

    function pathToActiveTransfer(route) {
        if (Number(route.fromMapId) !== Number($gameMap.mapId())) return null;
        var events = $gameMap.events();
        for (var i = 0; i < events.length; i++) {
            var event = events[i];
            if (
                !event ||
                Number(event.eventId ? event.eventId() : event._eventId) !==
                Number(route.eventId) ||
                !event.page
            ) {
                continue;
            }
            var page = event.page();
            if (!page || !Array.isArray(page.list)) continue;
            var hasTransfer = page.list.some(function (command) {
                var parameters = command && command.parameters;
                return (
                    command &&
                    command.code === 201 &&
                    Number(parameters && parameters[0]) === 0 &&
                    Number(parameters[1]) === Number(route.toMapId)
                );
            });
            if (!hasTransfer) continue;
            var path = findWalkPath(
                $gamePlayer.x,
                $gamePlayer.y,
                walkingGoalsForEvent(event, Number(event._trigger))
            );
            if (!path) continue;
            return {
                mapId: $gameMap.mapId(),
 eventId: Number(route.eventId),
 toMapId: Number(route.toMapId),
 eventName: route.eventName,
 points: pointsForWalkPath(
     Number($gamePlayer.x),
                           Number($gamePlayer.y),
                           path.directions
 ),
 goal: path.goal,
            };
        }
        return null;
    }

    function planWalkingStep(state) {
        var candidates = [];
        $gameMap.events().forEach(function (event) {
            if (!event || !event.page || !event.list) return;
            var activePage = event.page();
            if (!activePage || !Array.isArray(activePage.list)) return;
            var list = activePage.list;
            var transfersToStepTarget = (list || []).some(function (command) {
                var parameters = command && command.parameters;
                return (
                    command &&
                    command.code === 201 &&
                    Number(parameters && parameters[0]) === 0 &&
                    Number(parameters[1]) === Number(state.step.toMapId)
                );
            });
            if (!transfersToStepTarget) return;

            var trigger = Number(event._trigger);
            var goals = walkingGoalsForEvent(event, trigger);
            if (!goals.length) return;

            var path = findWalkPath($gamePlayer.x, $gamePlayer.y, goals);
            if (path) {
                candidates.push({
                    path: path,
                    event: event,
                    trigger: trigger,
                });
            }
        });

        candidates.sort(function (a, b) {
            return a.path.directions.length - b.path.directions.length;
        });
        if (!candidates.length) return false;
        state.path = candidates[0].path.directions;
        state.pathIndex = 0;
        state.goal = candidates[0].path.goal;
        state.event = candidates[0].event;
        state.trigger = candidates[0].trigger;
        return true;
    }

    function updateWalkingRoute() {
        var panel = window.MapConnectionsPanel;
        var state = panel.walkState;
        if (!state) return;

        var currentMapId = $gameMap.mapId();
        if (currentMapId !== state.mapId) {
            if (currentMapId === state.targetMapId) {
                panel.stopWalkingRoute("Arrived at the selected map.");
                return;
            }
            var routeResult = findRoute(
                currentMapId,
                state.targetMapId,
                window.$dataMapConnections.transfers,
                window.$dataMapConnections.maps
            );
            if (!routeResult.exact || !routeResult.route.length) {
                panel.stopWalkingRoute("The next map has no usable route to the destination.");
                return;
            }
            state.mapId = currentMapId;
            state.step = routeResult.route[0];
            state.path = null;
            state.pathIndex = 0;
            state.waitFrames = 0;
            state.phase = "walking";
            panel.route = routeResult.route;
            panel.routePreviewIndex = 0;
            panel.routeMessage = "Walking the route...";
            panel.walkMessage = "Reached a map; finding its next exit...";
            var scene = SceneManager._scene;
            if (scene && scene.refreshMapConnectionsMapSelector) {
                scene.refreshMapConnectionsMapSelector();
                scene.refreshMapConnectionsRouteButton();
            }
            if (scene && scene._mapConnectionsWindow) {
                scene._mapConnectionsWindow.refresh();
            }
            return;
        }

        state.waitFrames += 1;
        if (state.waitFrames > 3600) {
            panel.stopWalkingRoute("Stopped: transfer event did not reach the next map.");
            return;
        }
        if ($gameMap.isEventRunning()) return;
        if (state.phase === "waitingTransfer") {
            if (state.waitFrames > 180) {
                panel.stopWalkingRoute("Stopped: transfer event finished without changing maps.");
            }
            return;
        }
        if ($gamePlayer.isMoving()) return;
        if (
            state.expectedPosition &&
            ($gamePlayer.x !== state.expectedPosition.x ||
            $gamePlayer.y !== state.expectedPosition.y)
        ) {
            state.path = null;
            state.expectedPosition = null;
        }

        if (!state.path && !planWalkingStep(state)) {
            panel.stopWalkingRoute(
                "Stopped: no reachable active exit to " +
                (window.$dataMapConnections.maps[state.step.toMapId] || {}).name +
                "."
            );
            return;
        }

        if (state.pathIndex < state.path.length) {
            var direction = state.path[state.pathIndex];
            var previousX = $gamePlayer.x;
            var previousY = $gamePlayer.y;
            $gamePlayer.moveStraight(direction);
            if (!$gamePlayer.isMovementSucceeded()) {
                state.retries += 1;
                state.path = null;
                if (state.retries >= 3) {
                    panel.stopWalkingRoute("Stopped: the path is blocked.");
                }
                return;
            }
            state.pathIndex += 1;
            state.retries = 0;
            var delta = {
                2: { x: 0, y: 1 },
                4: { x: -1, y: 0 },
                6: { x: 1, y: 0 },
                8: { x: 0, y: -1 },
            }[direction];
            state.expectedPosition = {
                x: previousX + delta.x,
                y: previousY + delta.y,
            };
            return;
        }

        if (state.trigger === 0) {
            $gamePlayer.setDirection(state.goal.activateDirection);
            if (!$gamePlayer.triggerButtonAction()) {
                panel.stopWalkingRoute("Stopped: could not activate the map exit.");
                return;
            }
        } else if (state.trigger === 1) {
            $gamePlayer.setDirection(state.goal.activateDirection);
            $gamePlayer.moveStraight(state.goal.activateDirection);
        }
        state.phase = "waitingTransfer";
        state.waitFrames = 0;
        panel.walkMessage = "At exit " + (state.event.eventName || state.event.eventId) + "...";
    }

    function scanMaps(dataDir) {
        function readJson(file) {
            return JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8"));
        }

        var mapInfos = readJson("MapInfos.json");
        var files = mapFilesIn(dataDir);
        var existingMaps = {};
        var maps = {};
        var transfers = [];
        var variableTransfers = [];
        files.forEach(function (entry) {
            existingMaps[entry.mapId] = true;
        });

        files.forEach(function (entry) {
            var map = readJson(entry.file);
            var info = mapInfos[entry.mapId];
            maps[entry.mapId] = {
                name: (info && info.name) || "Map " + entry.mapId,
                      width: Number(map.width) || 0,
                      height: Number(map.height) || 0,
            };

            (map.events || []).forEach(function (event) {
                if (!event) return;
                (event.pages || []).forEach(function (page, pageIndex) {
                    (page.list || []).forEach(function (command, commandIndex) {
                        if (!command || command.code !== 201) return;
                        var parameters = command.parameters || [];
                        var designation = Number(parameters[0]);
                        var source = {
                            sourceMapId: entry.mapId,
                            sourceMap: maps[entry.mapId].name,
                            eventId: event.id,
                            eventName: event.name || "",
                            x: Number(event.x) || 0,
                                              y: Number(event.y) || 0,
                                              page: pageIndex + 1,
                                              commandIndex: commandIndex,
                        };

                        if (designation === 0) {
                            var targetMapId = Number(parameters[1]);
                            var targetInfo = mapInfos[targetMapId];
                            transfers.push({
                                fromMapId: entry.mapId,
                                toMapId: targetMapId,
                                sourceMap: source.sourceMap,
                                targetName: (targetInfo && targetInfo.name) || "Map " + targetMapId,
                                           direction: directionForEvent(event, map),
                                           eventId: source.eventId,
                                           eventName: source.eventName,
                                           x: source.x,
                                           y: source.y,
                                           page: source.page,
                                           commandIndex: source.commandIndex,
                                           targetExists: Boolean(existingMaps[targetMapId]),
                            });
                        } else if (designation === 1) {
                            variableTransfers.push({
                                sourceMapId: source.sourceMapId,
                                sourceMap: source.sourceMap,
                                eventId: source.eventId,
                                eventName: source.eventName,
                                x: source.x,
                                y: source.y,
                                page: source.page,
                                commandIndex: source.commandIndex,
                                targetMapVariableId: Number(parameters[1]),
                            });
                        }
                    });
                });
            });
        });

        return {
            version: CACHE_VERSION,
            maps: maps,
            transfers: transfers,
            variableTransfers: variableTransfers,
        };
    }

    function sourceFingerprint(dataDir, files) {
        var inputs = ["MapInfos.json"].concat(
            files.map(function (entry) {
                return entry.file;
            })
        );
        var fingerprint = {};
        inputs.forEach(function (file) {
            var stat = fs.statSync(path.join(dataDir, file));
            fingerprint[file] = {
                modifiedAt: stat.mtime.getTime(),
                       size: stat.size,
            };
        });
        return fingerprint;
    }

    function cacheIsCurrent(cachePath, files) {
        if (!fs.existsSync(cachePath)) return false;
        var cache;
        try {
            cache = JSON.parse(fs.readFileSync(cachePath, "utf8"));
        } catch (error) {
            console.warn("[MapConnectionsPanel] Invalid cache; rebuilding it.", error);
            return false;
        }
        if (
            !cache ||
            cache.version !== CACHE_VERSION ||
            !cache.maps ||
            !Array.isArray(cache.transfers) ||
            !cache.sourceFiles
        ) {
            return false;
        }

        return (
            JSON.stringify(cache.sourceFiles) ===
            JSON.stringify(sourceFingerprint(dataDirectory, files))
        );
    }

    function loadOrBuildCache() {
        var cachePath = path.join(dataDirectory, CACHE_FILE);
        var mapFiles = mapFilesIn(dataDirectory);
        if (cacheIsCurrent(cachePath, mapFiles)) {
            return JSON.parse(fs.readFileSync(cachePath, "utf8"));
        }
        var cache = scanMaps(dataDirectory);
        cache.sourceFiles = sourceFingerprint(dataDirectory, mapFiles);
        fs.writeFileSync(cachePath, JSON.stringify(cache), "utf8");
        console.info(
            "[MapConnectionsPanel] Scanned " +
            Object.keys(cache.maps).length +
            " maps; saved " +
            cache.transfers.length +
            " fixed transfers to " +
            cachePath
        );
        if (cache.variableTransfers.length) {
            console.info(
                "[MapConnectionsPanel] " +
                cache.variableTransfers.length +
                " variable-destination transfer(s) are marked on the map; their targets cannot be determined statically."
            );
        }
        return cache;
    }

    function loadActiveRoutes() {
        var file = path.join(dataDirectory, ACTIVE_ROUTES_FILE);
        if (!fs.existsSync(file)) {
            return { version: ACTIVE_ROUTES_VERSION, routes: [] };
        }
        try {
            var saved = JSON.parse(fs.readFileSync(file, "utf8"));
            if (
                saved &&
                saved.version === ACTIVE_ROUTES_VERSION &&
                Array.isArray(saved.routes)
            ) {
                return saved;
            }
            console.warn("[MapConnectionsPanel] Invalid active-route file; starting a new one.");
        } catch (error) {
            console.warn("[MapConnectionsPanel] Could not read active-route file; starting a new one.", error);
        }
        return { version: ACTIVE_ROUTES_VERSION, routes: [] };
    }

    function saveActiveRoutes() {
        if (!dataDirectory) {
            throw new Error("Map data directory is unavailable; cannot save active routes.");
        }
        var activeData = window.$dataMapConnectionsActive;
        if (!activeData) {
            activeData = { version: ACTIVE_ROUTES_VERSION, routes: [] };
            window.$dataMapConnectionsActive = activeData;
        }
        fs.writeFileSync(
            path.join(dataDirectory, ACTIVE_ROUTES_FILE),
                         JSON.stringify(activeData),
                         "utf8"
        );
        return activeData;
    }

    function captureActiveRoutes(forceSave) {
        if (!dataDirectory || !$gameMap || !$gameMap.events) return false;
        var activeData = window.$dataMapConnectionsActive;
        if (!activeData) {
            activeData = { version: ACTIVE_ROUTES_VERSION, routes: [] };
            window.$dataMapConnectionsActive = activeData;
        }
        var mapId = Number($gameMap.mapId());
        var map = window.$dataMapConnections && window.$dataMapConnections.maps[mapId];
        var currentRoutes = [];
        var events = $gameMap.events();
        var signature = [
            mapId,
            Number($gamePlayer.x),
 Number($gamePlayer.y),
        ].concat(
            events.map(function (event) {
                return event
                ? [
                    Number(event.eventId ? event.eventId() : event._eventId) || 0,
                       Number(event._pageIndex),
                       Number(event.x),
                       Number(event.y),
                       Number(event._trigger),
                       event.isThrough
                       ? Number(event.isThrough())
                       : Number(event._through),
                ].join(":")
                : "null";
            })
        ).join("|");
        if (!forceSave && signature === lastActiveRouteCaptureSignature) return false;
        lastActiveRouteCaptureSignature = signature;
        events.forEach(function (event) {
            if (!event || !event.page) return;
            var page = event.page();
            if (!page || !Array.isArray(page.list)) return;
            var transferCommands = page.list.filter(function (command) {
                return (
                    command &&
                    command.code === 201 &&
                    Number(command.parameters && command.parameters[0]) === 0 &&
                    Number(command.parameters && command.parameters[1]) > 0
                );
            });
            if (!transferCommands.length) return;
            var eventId = Number(event.eventId ? event.eventId() : event._eventId) || 0;
            var eventData = event.event ? event.event() : event._eventData;
            var trigger = Number(event._trigger);
            var goals = walkingGoalsForEvent(event, trigger);
            if (!goals.length || !findWalkPath($gamePlayer.x, $gamePlayer.y, goals)) {
                return;
            }
            transferCommands.forEach(function (command) {
                var parameters = command.parameters || [];
                var targetMapId = Number(parameters[1]);
                var pageNumber = Number(event._pageIndex);
                var knownTransfer =
                map &&
                (window.$dataMapConnections.transfers || []).filter(function (transfer) {
                    return (
                        Number(transfer.fromMapId) === mapId &&
                        Number(transfer.toMapId) === targetMapId &&
                        Number(transfer.eventId) === eventId
                    );
                })[0];
                var route = {
                    fromMapId: mapId,
                    toMapId: targetMapId,
                    sourceName: (map && map.name) || "Map " + mapId,
                                     targetName:
                                     (window.$dataMapConnections &&
                                     window.$dataMapConnections.maps[targetMapId] &&
                                     window.$dataMapConnections.maps[targetMapId].name) ||
                                     "Map " + targetMapId,
                                     eventId: eventId,
                                     eventName: (eventData && eventData.name) || "",
                                     x: Number(event.x) || 0,
                                     y: Number(event.y) || 0,
                                     page: pageNumber >= 0 ? pageNumber + 1 : 1,
                                     direction: knownTransfer ? knownTransfer.direction : "unknown",
                };
                currentRoutes.push(route);
            });
        });
        var previousRoutes = activeData.routes.filter(function (item) {
            return Number(item.fromMapId) === mapId;
        });
        var changed =
        JSON.stringify(previousRoutes) !== JSON.stringify(currentRoutes) ||
        Boolean(activeData.blockers);
        activeData.routes = activeData.routes.filter(function (item) {
            return Number(item.fromMapId) !== mapId;
        }).concat(currentRoutes);
        if (activeData.blockers) delete activeData.blockers;
        if (changed || forceSave) saveActiveRoutes();
        return changed;
    }

    try {
        fs = require("fs");
        path = require("path");
        dataDirectory = findDataDirectory();
        window.$dataMapConnections = loadOrBuildCache();
        window.$dataMapConnectionsActive = loadActiveRoutes();
        window.RPGMAKER_MAP_TRANSFER_REPORT = {
            dataDir: dataDirectory,
            mapsScanned: Object.keys(window.$dataMapConnections.maps).length,
 transfers: window.$dataMapConnections.transfers,
 variableTransfers: window.$dataMapConnections.variableTransfers || [],
        };
        console.info(
            "[MapConnectionsPanel] Map transfer report is available as RPGMAKER_MAP_TRANSFER_REPORT."
        );
        if (console.table) {
            console.table(window.RPGMAKER_MAP_TRANSFER_REPORT.transfers);
            if (window.RPGMAKER_MAP_TRANSFER_REPORT.variableTransfers.length) {
                console.table(window.RPGMAKER_MAP_TRANSFER_REPORT.variableTransfers);
            }
        }
    } catch (error) {
        window.$dataMapConnections = null;
        window.RPGMAKER_MAP_TRANSFER_REPORT = null;
        console.error("[MapConnectionsPanel] Could not load or build map data.", error);
    }
    console.info("[MapConnectionsPanel] Plugin loaded.");

    window.MapConnectionsPanel = {
        routeTargetId: null,
        route: null,
        routeApproximate: false,
        routeDetails: null,
        routeMessage: "",
        routePreviewIndex: 0,
        routeMode: "active",
        selectedActiveRoute: null,
        activeRoutePreviewOnly: false,
        mapPreviewId: null,
        availableRoutePath: null,
        walkState: null,
        walkMessage: "",
        selectedTransferMessage: "",
        panelOpen: false,
        drawRoute: function (targetMapId) {
            var cache = window.$dataMapConnections;
            var currentMapId = $gameMap.mapId();
            var target = Number(targetMapId);
            if (!cache || !cache.maps || !cache.maps[target]) {
                this.route = null;
                this.routeApproximate = false;
                this.routeDetails = null;
                this.routeMessage = "Select a valid destination map.";
                return null;
            }
            this.routeTargetId = target;
            var activeTransfers =
            window.$dataMapConnectionsActive &&
            window.$dataMapConnectionsActive.routes
            ? window.$dataMapConnectionsActive.routes
            : [];
            var transfers = this.routeMode === "active"
            ? activeTransfers
            : cache.transfers;
            var result = findRoute(
                currentMapId,
                target,
                transfers,
                cache.maps
            );
            this.route = result.route;
            this.routeApproximate = !result.exact && !!result.route;
            this.routeDetails = result;
            this.routePreviewIndex = 0;
            this.activeRoutePreviewOnly = false;
            this.routeMessage =
            this.route === null
            ? "No transfer-link chain to " + cache.maps[target].name + "."
            : this.route.length === 0
            ? "You are already on " + cache.maps[target].name + "."
            : (this.routeMode === "active"
            ? "Observed active route to "
            : this.routeApproximate
            ? "Approximate links to "
            : "Route to ") +
            cache.maps[target].name +
            ": " +
            this.route.length +
            " map link(s)." +
            (this.routeApproximate ? " Some transfers may be one-way." : "");
            return this.route;
        },
        showAvailableRoutes: function () {
            captureActiveRoutes(true);
            this.routeMode = "active";
            this.selectedActiveRoute = null;
            this.availableRoutePath = null;
            this.activeRoutePreviewOnly = false;
            if (this.routeTargetId !== null) {
                this.drawRoute(this.routeTargetId);
            } else {
                this.routeMessage =
                "Showing active-page routes observed on visited maps.";
            }
            return window.$dataMapConnectionsActive.routes;
        },
        showAllRoutes: function () {
            this.routeMode = "all";
            this.selectedActiveRoute = null;
            this.availableRoutePath = null;
            this.activeRoutePreviewOnly = false;
            if (this.routeTargetId !== null) {
                this.drawRoute(this.routeTargetId);
            } else {
                this.routeMessage = "Showing all transfer routes, regardless of page conditions.";
            }
            return (window.$dataMapConnections && window.$dataMapConnections.transfers) || [];
        },
        selectActiveRoute: function (route) {
            this.routeMode = "active";
            this.selectedActiveRoute = route;
            this.mapPreviewId = null;
            this.availableRoutePath = pathToActiveTransfer(route);
            this.routeTargetId = Number(route.toMapId);
            var selectedRoute = this.drawRoute(this.routeTargetId);
            var routeIndex = -1;
            if (selectedRoute) {
                routeIndex = selectedRoute.findIndex(function (step) {
                    return (
                        Number(step.fromMapId) === Number(route.fromMapId) &&
                        Number(step.toMapId) === Number(route.toMapId) &&
                        Number(step.transfer.eventId) === Number(route.eventId)
                    );
                });
            }
            this.routePreviewIndex = routeIndex >= 0 ? routeIndex : 0;
            this.activeRoutePreviewOnly = routeIndex < 0;
            this.routeMessage = this.availableRoutePath
            ? "Route to " +
            (route.targetName || "Map " + route.toMapId) +
            " via " +
            (route.eventName || "Event " + route.eventId) +
            "."
            : "No walkable path to the active transfer event.";
            if (!this.route) {
                this.routeMessage =
                "No observed active route from this map to " + route.targetName + ".";
            }
            return this.route;
        },
        selectAllRoute: function (route) {
            this.routeMode = "all";
            this.selectedActiveRoute = route;
            this.mapPreviewId = null;
            this.availableRoutePath = null;
            this.routeTargetId = Number(route.toMapId);
            this.drawRoute(this.routeTargetId);
            this.activeRoutePreviewOnly = true;
            return this.route;
        },
        showNextRouteMap: function () {
            if (!this.route || !this.route.length) {
                this.routeMessage = "Draw a route first to preview its maps.";
                return false;
            }
            this.mapPreviewId = null;
            this.activeRoutePreviewOnly = false;
            this.routePreviewIndex =
            (this.routePreviewIndex + 1) % (this.route.length + 1);
            return true;
        },
        previewSelectedMap: function (mapId) {
            var target = Number(mapId);
            if (
                !window.$dataMapConnections ||
                !window.$dataMapConnections.maps[target]
            ) {
                return false;
            }
            this.selectedActiveRoute = null;
            this.activeRoutePreviewOnly = false;
            this.availableRoutePath = null;
            this.mapPreviewId = target;
            var route = this.drawRoute(target);
            if (route && route.length) {
                this.routePreviewIndex = route.length;
            }
            return true;
        },
        startWalkingRoute: function () {
            var targetMapId = Number(this.routeTargetId);
            if (
                !window.$dataMapConnections ||
                !targetMapId ||
                !window.$dataMapConnections.maps[targetMapId]
            ) {
                this.walkMessage = "Choose a destination and draw a route first.";
                return false;
            }
            var result = findRoute(
                $gameMap.mapId(),
                                   targetMapId,
                                   window.$dataMapConnections.transfers,
                                   window.$dataMapConnections.maps
            );
            if (!result.route || !result.route.length || !result.exact) {
                this.walkMessage =
                result.route && result.route.length === 0
                ? "You are already at the selected map."
                : "No fully walkable fixed-transfer route is available.";
                return false;
            }
            this.route = result.route;
            this.routeApproximate = false;
            this.routeDetails = result;
            this.routePreviewIndex = 0;
            this.walkState = {
                targetMapId: targetMapId,
                mapId: $gameMap.mapId(),
 step: result.route[0],
 path: null,
 pathIndex: 0,
 goal: null,
 event: null,
 retries: 0,
 waitFrames: 0,
 phase: "walking",
            };
            this.walkMessage = "Walking to the next transfer event...";
            return true;
        },
        stopWalkingRoute: function (message) {
            this.walkState = null;
            this.walkMessage = message || "Route walking stopped.";
        },
        rebuild: function () {
            if (!dataDirectory) {
                throw new Error("Map data directory is unavailable; see the console error.");
            }
            window.$dataMapConnections = scanMaps(dataDirectory);
            window.$dataMapConnections.sourceFiles = sourceFingerprint(
                dataDirectory,
                mapFilesIn(dataDirectory)
            );
            fs.writeFileSync(
                path.join(dataDirectory, CACHE_FILE),
                             JSON.stringify(window.$dataMapConnections),
                             "utf8"
            );
            window.RPGMAKER_MAP_TRANSFER_REPORT = {
                dataDir: dataDirectory,
                mapsScanned: Object.keys(window.$dataMapConnections.maps).length,
 transfers: window.$dataMapConnections.transfers,
 variableTransfers: window.$dataMapConnections.variableTransfers,
            };
            return window.RPGMAKER_MAP_TRANSFER_REPORT;
        },
    };

    if (typeof Input !== "undefined" && Input.keyMapper && !Input.keyMapper[77]) {
        Input.keyMapper[77] = "mapConnections";
    }

    function MapConnectionsWindow() {
        this.initialize.apply(this, arguments);
    }

    MapConnectionsWindow.prototype = Object.create(Window_Base.prototype);
    MapConnectionsWindow.prototype.constructor = MapConnectionsWindow;

    MapConnectionsWindow.prototype.initialize = function (x, y, width, height) {
        Window_Base.prototype.initialize.call(this, x, y, width, height);
        this.hide();
        if (window.MapConnectionsPanel.panelOpen) this.show();
        this.refresh();
    };

    MapConnectionsWindow.prototype.refresh = function () {
        this.contents.clear();
        var cache = window.$dataMapConnections;
        if (!cache || !cache.maps || !cache.transfers) {
            this.drawText("Map connection data is unavailable.", 0, 0, this.contentsWidth());
            this.drawRoutesButton(this.contentsWidth() - 262, this.contentsHeight() - 48, 126, 38, "ALL ROUTES");
            this.drawRoutesButton(this.contentsWidth() - 132, this.contentsHeight() - 48, 126, 38, "AVAILABLE ROUTES");
            return;
        }

        var mapId = $gameMap.mapId();
        var current = cache.maps[mapId];
        if (!current) {
            this.drawText(
                "No cached map data for Map " + mapId + ". Rebuild the map cache.",
                0,
                0,
                this.contentsWidth()
            );
            this.drawRoutesButton(this.contentsWidth() - 262, this.contentsHeight() - 48, 126, 38, "ALL ROUTES");
            this.drawRoutesButton(this.contentsWidth() - 132, this.contentsHeight() - 48, 126, 38, "AVAILABLE ROUTES");
            return;
        }

        var route = window.MapConnectionsPanel.route;
        if (
            !window.MapConnectionsPanel.activeRoutePreviewOnly &&
            window.MapConnectionsPanel.mapPreviewId === null &&
            window.MapConnectionsPanel.routeTargetId !== null &&
            (!route || !route.length || Number(route[0].fromMapId) !== mapId)
        ) {
            window.MapConnectionsPanel.drawRoute(
                window.MapConnectionsPanel.routeTargetId
            );
            route = window.MapConnectionsPanel.route;
        }
        var previewIndex = window.MapConnectionsPanel.routePreviewIndex || 0;
        if (previewIndex > (route ? route.length : 0)) {
            previewIndex = 0;
            window.MapConnectionsPanel.routePreviewIndex = 0;
        }
        var previewStep =
        route && route.length && !window.MapConnectionsPanel.activeRoutePreviewOnly
        ? route[previewIndex]
        : null;
        var displayMapId = window.MapConnectionsPanel.mapPreviewId !== null
        ? Number(window.MapConnectionsPanel.mapPreviewId)
        : previewStep
        ? Number(previewStep.fromMapId)
        : window.MapConnectionsPanel.selectedActiveRoute &&
        window.MapConnectionsPanel.activeRoutePreviewOnly
        ? Number(window.MapConnectionsPanel.selectedActiveRoute.fromMapId)
        : route && route.length && previewIndex === route.length
        ? Number(route[route.length - 1].toMapId)
        : mapId;
        var displayMap = cache.maps[displayMapId] || current;
        var mapTransfers = [];
        var displayTransfers =
        window.MapConnectionsPanel.routeMode === "active"
        ? (window.$dataMapConnectionsActive.routes || []).filter(function (transfer) {
            return Number(transfer.fromMapId) === displayMapId;
        })
        : cache.transfers.filter(function (transfer) {
            return Number(transfer.fromMapId) === displayMapId;
        });
        displayTransfers.forEach(function (transfer) {
            if (Number(transfer.fromMapId) !== displayMapId) return;
            var targetMapId = Number(transfer.toMapId);
            var target = cache.maps[targetMapId];
            mapTransfers.push({
                x: Number(transfer.x) || 0,
                              y: Number(transfer.y) || 0,
                              eventId: transfer.eventId,
                              toMapId: targetMapId,
                              destinationId: targetMapId,
                              destination:
                              (target && target.name) || transfer.targetName || "Map " + targetMapId,
                              variable: false,
            });
        });
        (cache.variableTransfers || []).forEach(function (transfer) {
            if (Number(transfer.sourceMapId) !== displayMapId) return;
            mapTransfers.push({
                x: Number(transfer.x) || 0,
                              y: Number(transfer.y) || 0,
                              eventId: transfer.eventId,
                              eventName: transfer.eventName,
                              destinationId: null,
                              destination: "Variable #" + transfer.targetMapVariableId,
                              variable: true,
            });
        });
        mapTransfers.sort(function (a, b) {
            return Number(a.eventId) - Number(b.eventId);
        });

        var previewTransfer = previewStep ? previewStep.transfer : null;
        var selectedActiveRoute = window.MapConnectionsPanel.selectedActiveRoute;
        if (
            selectedActiveRoute &&
            Number(selectedActiveRoute.fromMapId) === displayMapId
        ) {
            previewTransfer = selectedActiveRoute;
        }
        var routeStart;
        if (displayMapId === mapId) {
            routeStart = { x: Number($gamePlayer.x), y: Number($gamePlayer.y) };
        } else if (window.MapConnectionsPanel.mapPreviewId !== null) {
            routeStart = {
                x: Math.floor((Number(displayMap.width) || 1) / 2),
 y: Math.floor((Number(displayMap.height) || 1) / 2),
            };
        } else if (previewStep) {
            var previousStep =
            previewIndex > 0 ? route[previewIndex - 1] : null;
            var returnTransfer = previousStep
            ? cache.transfers.filter(function (transfer) {
                return (
                    Number(transfer.fromMapId) === displayMapId &&
                    Number(transfer.toMapId) === Number(previousStep.fromMapId)
                );
            })[0]
            : null;
            routeStart = returnTransfer
            ? { x: Number(returnTransfer.x) || 0, y: Number(returnTransfer.y) || 0 }
            : {
                x: Math.floor((Number(displayMap.width) || 1) / 2),
 y: Math.floor((Number(displayMap.height) || 1) / 2),
            };
        } else if (
            selectedActiveRoute &&
            Number(selectedActiveRoute.fromMapId) === displayMapId
        ) {
            routeStart = {
                x: Math.floor((Number(displayMap.width) || 1) / 2),
 y: Math.floor((Number(displayMap.height) || 1) / 2),
            };
        }
        this.drawCurrentMap(
            displayMap,
            displayMapId,
            mapId,
            routeStart,
            mapTransfers,
            previewTransfer,
            window.MapConnectionsPanel.routeMessage,
            route,
            previewIndex,
            window.MapConnectionsPanel.walkMessage,
            window.MapConnectionsPanel.availableRoutePath
        );
        this._lastPlayerLocation =
        mapId + ":" + Number($gamePlayer.x) + ":" + Number($gamePlayer.y);
    };

    MapConnectionsWindow.prototype.drawCurrentMap = function (
        map,
        displayMapId,
        actualMapId,
        routeStart,
        transfers,
        routeTransfer,
        routeMessage,
        route,
        previewIndex,
        walkMessage,
        availableRoutePath
    ) {
        var width = this.contentsWidth();
        var height = this.contentsHeight();
        var graphHeight = height - 54;
        var mapWidth = Math.max(1, Number(map.width) || 1);
        var mapHeight = Math.max(1, Number(map.height) || 1);
        var mapAreaWidth = width - 30;
        var mapX = 10;
        var mapY = 62;
        var mapAreaHeight = Math.max(
            80,
            Math.min(240, graphHeight - mapY - 8)
        );
        var scale = Math.min(mapAreaWidth / mapWidth, mapAreaHeight / mapHeight);
        var drawnWidth = mapWidth * scale;
        var drawnHeight = mapHeight * scale;
        var originX = mapX + Math.floor((mapAreaWidth - drawnWidth) / 2);
        var originY = mapY + Math.floor((mapAreaHeight - drawnHeight) / 2);

        this.resetFontSettings();
        this.contents.fontSize = 18;
        this.drawText(
            map.name + " (#" + displayMapId + ") - " + mapWidth + " x " + mapHeight,
                      0,
                      0,
                      mapAreaWidth,
                      "center"
        );
        if (window.MapConnectionsPanel.mapPreviewId !== null) {
            this.contents.fontSize = 12;
            this.drawText("Selected map preview", 0, 22, mapAreaWidth, "center");
        } else if (route && route.length) {
            this.contents.fontSize = 12;
            this.drawText(
                "Route preview map " + (previewIndex + 1) + " of " + (route.length + 1),
                          0,
                          22,
                          mapAreaWidth,
                          "center"
            );
        }
        var statusMessage =
        window.MapConnectionsPanel.selectedTransferMessage ||
        walkMessage ||
        routeMessage;
        if (statusMessage) {
            this.contents.fontSize = 12;
            this.drawText(statusMessage, 0, 38, mapAreaWidth, "center");
        }
        this.contents.fillRect(mapX, mapY, mapAreaWidth, mapAreaHeight, "#080c17");
        this.contents.fillRect(
            mapX + 2,
            mapY + 2,
            mapAreaWidth - 4,
            mapAreaHeight - 4,
            "#111a28"
        );

        for (var y = 0; y < mapHeight; y++) {
            for (var x = 0; x < mapWidth; x++) {
                var passable = displayMapId !== actualMapId ||
                $gameMap.isPassable(x, y, 2) ||
                $gameMap.isPassable(x, y, 4) ||
                $gameMap.isPassable(x, y, 6) ||
                $gameMap.isPassable(x, y, 8);
                var terrain =
                displayMapId === actualMapId && $gameMap.terrainTag
                ? $gameMap.terrainTag(x, y)
                : 0;
                var colors = ["#263b3b", "#344631", "#4a3d32", "#293b4b"];
                var tileColor = passable ? colors[terrain % colors.length] : "#171e2b";
                var tileX = originX + Math.floor(x * scale);
                var tileY = originY + Math.floor(y * scale);
                var tileRight = originX + Math.ceil((x + 1) * scale);
                var tileBottom = originY + Math.ceil((y + 1) * scale);
                this.contents.fillRect(
                    tileX,
                    tileY,
                    Math.max(1, tileRight - tileX),
                                       Math.max(1, tileBottom - tileY),
                                       tileColor
                );
            }
        }

        if (scale >= 2) {
            var gridTileStep = 8;
            for (
                var gridColumn = gridTileStep;
            gridColumn < mapWidth;
            gridColumn += gridTileStep
            ) {
                var gridX = originX + Math.floor(gridColumn * scale);
                this.contents.fillRect(
                    gridX,
                    originY,
                    1,
                    drawnHeight,
                    "rgba(160, 178, 222, 0.12)"
                );
            }
            for (
                var gridRow = gridTileStep;
            gridRow < mapHeight;
            gridRow += gridTileStep
            ) {
                var gridY = originY + Math.floor(gridRow * scale);
                this.contents.fillRect(
                    originX,
                    gridY,
                    drawnWidth,
                    1,
                    "rgba(160, 178, 222, 0.12)"
                );
            }
        }

        var playerX = routeStart
        ? Math.max(0, Math.min(mapWidth - 1, Number(routeStart.x) || 0))
        : null;
        var playerY = routeStart
        ? Math.max(0, Math.min(mapHeight - 1, Number(routeStart.y) || 0))
        : null;
        var markerSize = Math.max(6, Math.min(14, scale * 0.8));
        if (
            availableRoutePath &&
            Number(availableRoutePath.mapId) === Number(displayMapId)
        ) {
            this.drawWalkPath(
                originX,
                originY,
                scale,
                availableRoutePath.points
            );
        } else if (routeTransfer && routeStart) {
            this.drawRouteLine(
                originX,
                originY,
                scale,
                playerX,
                playerY,
                Number(routeTransfer.x) || 0,
                               Number(routeTransfer.y) || 0
            );
        }
        if (routeStart) {
            var playerMarkerX = originX + (playerX + 0.5) * scale;
            var playerMarkerY = originY + (playerY + 0.5) * scale;
            var playerMarkerColor =
            displayMapId === actualMapId ? "#45b8ff" : "#b6c8ff";
            this.drawMapMarker(
                playerMarkerX,
                playerMarkerY,
                markerSize,
                playerMarkerColor
            );
            this._playerMarkerHitRect =
            displayMapId === actualMapId
            ? {
                x: playerMarkerX - markerSize / 2 - 2,
                y: playerMarkerY - markerSize / 2 - 2,
                width: markerSize + 4,
                height: markerSize + 4,
            }
            : null;
        } else {
            this._playerMarkerHitRect = null;
        }

        this._transferMarkerHitRects = [];
        transfers.forEach(
            function (transfer) {
                var eventX = Math.max(0, Math.min(mapWidth - 1, transfer.x));
                var eventY = Math.max(0, Math.min(mapHeight - 1, transfer.y));
                var eventSize = Math.max(6, Math.min(13, scale * 0.72));
                var markerColor = transfer.variable
                ? "#ffe05c"
                : routeTransfer &&
                Number(routeTransfer.eventId) === Number(transfer.eventId)
                ? "#49e0a1"
                : "#ff934d";
                var markerCenterX = originX + (eventX + 0.5) * scale;
                var markerCenterY = originY + (eventY + 0.5) * scale;
                this.drawMapMarker(
                    markerCenterX,
                    markerCenterY,
                    eventSize,
                    markerColor
                );
                if (markerColor === "#ff934d") {
                    this._transferMarkerHitRects.push({
                        x: markerCenterX - eventSize / 2 - 2,
                        y: markerCenterY - eventSize / 2 - 2,
                        width: eventSize + 4,
                        height: eventSize + 4,
                        toMapId: transfer.toMapId,
                        fromMapId: displayMapId,
                        eventId: transfer.eventId,
                        label:
                        (transfer.destination || "Map " + transfer.toMapId) +
                        " (Event " + transfer.eventId + ")",
                    });
                }
                if (scale >= 12) {
                    this.resetFontSettings();
                    this.contents.fontSize = 12;
                    var markerLabel = transfer.destinationId
                    ? "#" + transfer.destinationId + " " + transfer.destination
                    : transfer.destination;
                    this.drawText(
                        markerLabel,
                        originX + eventX * scale + eventSize / 2 + 2,
                        originY + eventY * scale - 8,
                        mapAreaWidth,
                        "left"
                    );
                }
            }.bind(this)
        );

        this.contents.fillRect(mapX, mapY, mapAreaWidth, 1, "#66779f");
        this.contents.fillRect(
            mapX,
            mapY + mapAreaHeight - 1,
            mapAreaWidth,
            1,
            "#66779f"
        );
        this.contents.fillRect(mapX, mapY, 1, mapAreaHeight, "#66779f");
        this.contents.fillRect(
            mapX + mapAreaWidth - 1,
            mapY,
            1,
            mapAreaHeight,
            "#66779f"
        );

        this.drawRoutesButton(width - 262, graphHeight + 6, 126, 38, "ALL ROUTES");
        this.drawRoutesButton(width - 132, graphHeight + 6, 126, 38, "AVAILABLE ROUTES");
    };

    MapConnectionsWindow.prototype.drawRouteLine = function (
        originX,
        originY,
        scale,
        fromX,
        fromY,
        toX,
        toY
    ) {
        var distance = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
        var steps = Math.max(1, distance * 4);
        var dotSize = Math.max(2, Math.min(6, scale * 0.35));
        for (var i = 0; i <= steps; i++) {
            var ratio = i / steps;
            var tileX = fromX + (toX - fromX) * ratio;
            var tileY = fromY + (toY - fromY) * ratio;
            this.contents.fillRect(
                Math.round(originX + (tileX + 0.5) * scale - dotSize / 2),
                                   Math.round(originY + (tileY + 0.5) * scale - dotSize / 2),
                                   dotSize,
                                   dotSize,
                                   "#49e0a1"
            );
        }
    };

    MapConnectionsWindow.prototype.drawWalkPath = function (
        originX,
        originY,
        scale,
        points
    ) {
        for (var i = 1; i < points.length; i++) {
            this.drawRouteLine(
                originX,
                originY,
                scale,
                points[i - 1].x,
                points[i - 1].y,
                points[i].x,
                points[i].y
            );
        }
    };

    MapConnectionsWindow.prototype.drawMapMarker = function (centerX, centerY, size, color) {
        var x = Math.round(centerX - size / 2);
        var y = Math.round(centerY - size / 2);
        this.contents.fillRect(x - 2, y - 2, size + 4, size + 4, "#0e1325");
        this.contents.fillRect(x, y, size, size, color);
    };

    MapConnectionsWindow.prototype.drawRoutesButton = function (
        x,
        y,
        width,
        height,
        label
    ) {
        var rect = { x: x, y: y, width: width, height: height };
        if (label === "ALL ROUTES") {
            this._allRoutesRect = rect;
        } else {
            this._activeRoutesRect = rect;
        }
        this.contents.fillRect(x, y, width, height, "#293a52");
        this.contents.fillRect(x, y, width, 2, "#9bb9df");
        this.contents.fillRect(x, y + height - 2, width, 2, "#9bb9df");
        this.contents.fillRect(x, y, 2, height, "#9bb9df");
        this.contents.fillRect(x + width - 2, y, 2, height, "#9bb9df");
        this.resetFontSettings();
        this.contents.fontSize = 13;
        this.drawText(label, x + 2, y + 1, width - 4, "center");
    };

    Scene_Map.prototype.createMapConnectionsInterface = function () {
        if (this._mapConnectionsWindow) return;
        if (!window.MapConnectionsPanel.activeRoutesInitialized) {
            try {
                window.MapConnectionsPanel.showAvailableRoutes();
                window.MapConnectionsPanel.activeRoutesInitialized = true;
            } catch (error) {
                console.error("[MapConnectionsPanel] Could not initialize available routes.", error);
                window.MapConnectionsPanel.routeMessage =
                "Could not save active routes; see the console.";
            }
        }
        var width = Math.floor(Graphics.boxWidth * 0.92);
        var height = Math.floor(Graphics.boxHeight * 0.78);
        var x = Math.floor((Graphics.boxWidth - width) / 2);
        var y = Math.floor((Graphics.boxHeight - height) / 2);
        this._mapConnectionsWindow = new MapConnectionsWindow(x, y, width, height);
        this.addWindow(this._mapConnectionsWindow);
        var scene = this;
        var button = document.createElement("button");
        button.type = "button";
        button.textContent = "OPEN MAP";
        button.setAttribute("aria-label", "Open map connections");
        button.style.position = "fixed";
        button.style.display = "block";
        button.style.visibility = "visible";
        button.style.opacity = "1";
        button.style.pointerEvents = "auto";
        button.style.top = "56px";
        button.style.right = "12px";
        button.style.zIndex = "99999";
        button.style.padding = "10px 16px";
        button.style.color = "#ffffff";
        button.style.background = "rgba(18, 27, 40, 0.94)";
        button.style.border = "2px solid #9bb9df";
        button.style.borderRadius = "4px";
        button.style.font = "bold 16px sans-serif";
        button.style.cursor = "pointer";
        button.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            scene.toggleMapConnectionsPanel();
        });
        ["pointerdown", "mousedown", "touchstart"].forEach(function (eventName) {
            button.addEventListener(eventName, function (event) {
                event.stopPropagation();
            });
        });
        document.body.appendChild(button);
        this._mapConnectionsToggleButton = button;

        var controls = document.createElement("div");
        controls.style.position = "fixed";
        controls.style.display = "none";
        controls.style.zIndex = "100000";
        controls.style.flexDirection = "column";
        controls.style.gap = "3px";

        var mapSelector = document.createElement("select");
        mapSelector.setAttribute("aria-label", "Select map to show or route to");
        mapSelector.style.boxSizing = "border-box";
        mapSelector.style.height = "32px";
        mapSelector.style.padding = "4px";
        mapSelector.style.color = "#ffffff";
        mapSelector.style.background = "rgba(18, 27, 40, 0.96)";
        mapSelector.style.border = "1px solid #9bb9df";
        mapSelector.style.font = "12px sans-serif";
        ["pointerdown", "mousedown", "touchstart"].forEach(function (eventName) {
            mapSelector.addEventListener(eventName, function (event) {
                event.stopPropagation();
            });
        });
        var showMapButton = document.createElement("button");
        showMapButton.type = "button";
        showMapButton.textContent = "SHOW MAP";
        showMapButton.setAttribute("aria-label", "Show selected map");
        showMapButton.style.boxSizing = "border-box";
        showMapButton.style.height = "32px";
        showMapButton.style.padding = "3px";
        showMapButton.style.color = "#ffffff";
        showMapButton.style.background = "rgba(18, 27, 40, 0.96)";
        showMapButton.style.border = "1px solid #d5b75c";
        showMapButton.style.borderRadius = "3px";
        showMapButton.style.font = "bold 11px sans-serif";
        showMapButton.style.cursor = "pointer";
        showMapButton.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            if (window.MapConnectionsPanel.previewSelectedMap(mapSelector.value)) {
                scene._mapConnectionsWindow.refresh();
                scene.refreshMapConnectionsRouteButton();
            }
        });
        ["pointerdown", "mousedown", "touchstart"].forEach(function (eventName) {
            showMapButton.addEventListener(eventName, function (event) {
                event.stopPropagation();
            });
        });

        var actionRow = document.createElement("div");
        actionRow.style.display = "flex";
        actionRow.style.gap = "4px";
        var routeButton = document.createElement("button");
        routeButton.type = "button";
        routeButton.textContent = "DRAW ROUTE";
        routeButton.setAttribute("aria-label", "Draw route to selected map");
        routeButton.style.boxSizing = "border-box";
        routeButton.style.height = "32px";
        routeButton.style.padding = "3px";
        routeButton.style.color = "#ffffff";
        routeButton.style.background = "rgba(18, 27, 40, 0.96)";
        routeButton.style.border = "1px solid #49e0a1";
        routeButton.style.borderRadius = "3px";
        routeButton.style.font = "bold 10px sans-serif";
        routeButton.style.cursor = "pointer";
        routeButton.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            window.MapConnectionsPanel.selectedActiveRoute = null;
            window.MapConnectionsPanel.activeRoutePreviewOnly = false;
            window.MapConnectionsPanel.availableRoutePath = null;
            window.MapConnectionsPanel.mapPreviewId = null;
            window.MapConnectionsPanel.drawRoute(mapSelector.value);
            scene._mapConnectionsWindow.refresh();
            scene.refreshMapConnectionsRouteButton();
        });
        ["pointerdown", "mousedown", "touchstart"].forEach(function (eventName) {
            routeButton.addEventListener(eventName, function (event) {
                event.stopPropagation();
            });
        });
        actionRow.appendChild(routeButton);

        var nextMapButton = document.createElement("button");
        nextMapButton.type = "button";
        nextMapButton.textContent = "NEXT MAP";
        nextMapButton.setAttribute("aria-label", "Preview next route map");
        nextMapButton.style.boxSizing = "border-box";
        nextMapButton.style.height = "32px";
        nextMapButton.style.padding = "3px";
        nextMapButton.style.color = "#ffffff";
        nextMapButton.style.background = "rgba(18, 27, 40, 0.96)";
        nextMapButton.style.border = "1px solid #d5b75c";
        nextMapButton.style.borderRadius = "3px";
        nextMapButton.style.font = "bold 10px sans-serif";
        nextMapButton.style.cursor = "pointer";
        nextMapButton.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            window.MapConnectionsPanel.showNextRouteMap();
            scene._mapConnectionsWindow.refresh();
            scene.refreshMapConnectionsRouteButton();
        });
        ["pointerdown", "mousedown", "touchstart"].forEach(function (eventName) {
            nextMapButton.addEventListener(eventName, function (event) {
                event.stopPropagation();
            });
        });
        actionRow.appendChild(nextMapButton);

        var walkRouteButton = document.createElement("button");
        walkRouteButton.type = "button";
        walkRouteButton.textContent = "WALK ROUTE";
        walkRouteButton.setAttribute(
            "aria-label",
            "Walk along the selected route without teleporting"
        );
        walkRouteButton.style.boxSizing = "border-box";
        walkRouteButton.style.height = "30px";
        walkRouteButton.style.padding = "3px";
        walkRouteButton.style.color = "#ffffff";
        walkRouteButton.style.background = "rgba(18, 27, 40, 0.96)";
        walkRouteButton.style.border = "1px solid #45b8ff";
        walkRouteButton.style.borderRadius = "3px";
        walkRouteButton.style.font = "bold 11px sans-serif";
        walkRouteButton.style.cursor = "pointer";
        walkRouteButton.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();
            if (window.MapConnectionsPanel.walkState) {
                window.MapConnectionsPanel.stopWalkingRoute(
                    "Route walking stopped by player."
                );
            } else {
                window.MapConnectionsPanel.startWalkingRoute();
            }
            scene._mapConnectionsWindow.refresh();
            scene.refreshMapConnectionsRouteButton();
        });
        ["pointerdown", "mousedown", "touchstart"].forEach(function (eventName) {
            walkRouteButton.addEventListener(eventName, function (event) {
                event.stopPropagation();
            });
        });
        controls.appendChild(mapSelector);
        controls.appendChild(showMapButton);
        controls.appendChild(actionRow);
        controls.appendChild(walkRouteButton);
        document.body.appendChild(controls);
        this._mapConnectionsControls = controls;
        this._mapConnectionsMapSelector = mapSelector;
        this._mapConnectionsShowMapButton = showMapButton;
        this._mapConnectionsRouteButton = routeButton;
        this._mapConnectionsNextMapButton = nextMapButton;
        this._mapConnectionsWalkRouteButton = walkRouteButton;
        this.refreshMapConnectionsMapSelector();
        this._mapConnectionsWindow._mapSelector = mapSelector;
        this._mapConnectionsWindow._drawRouteButton = routeButton;
        this._mapConnectionsWindow._nextMapButton = nextMapButton;
        this._mapConnectionsWindow._walkRouteButton = walkRouteButton;

        this.refreshMapConnectionsToggleButton();
        this.positionMapConnectionsControls();
    };

    var _Scene_Map_createDisplayObjects = Scene_Map.prototype.createDisplayObjects;
    Scene_Map.prototype.createDisplayObjects = function () {
        _Scene_Map_createDisplayObjects.call(this);
        this.createMapConnectionsInterface();
    };

    Scene_Map.prototype.refreshMapConnectionsToggleButton = function () {
        if (!this._mapConnectionsToggleButton) return;
        var label =
        this._mapConnectionsWindow && this._mapConnectionsWindow.visible
        ? "CLOSE MAP"
        : "OPEN MAP";
        this._mapConnectionsToggleButton.textContent = label;
        this._mapConnectionsToggleButton.setAttribute(
            "aria-label",
            this._mapConnectionsWindow && this._mapConnectionsWindow.visible
            ? "Close map connections"
            : "Open map connections"
        );
        var visible = !!(
            this._mapConnectionsWindow && this._mapConnectionsWindow.visible
        );
        if (this._mapConnectionsControls) {
            this._mapConnectionsControls.style.display = visible ? "flex" : "none";
        }
        this.refreshMapConnectionsRouteButton();
        this.positionMapConnectionsControls();
    };

    Scene_Map.prototype.positionMapConnectionsControls = function () {
        var controls = this._mapConnectionsControls;
        var panel = this._mapConnectionsWindow;
        if (!controls || !panel) return;
        var canvas =
        Graphics._canvas ||
        (document.getElementById && document.getElementById("GameCanvas"));
        if (!canvas || !canvas.getBoundingClientRect) return;
        var rect = canvas.getBoundingClientRect();
        var scaleX = rect.width / Graphics.width;
        var scaleY = rect.height / Graphics.height;
        var railWidth = Math.min(
            220,
            Math.floor(panel.contentsWidth() * 0.29)
        );
        var contentX =
        panel.x + panel.padding + panel.contentsWidth() - railWidth - 8;
        var contentY = panel.y + panel.padding + 4;
        var selectorWidth = railWidth;
        var actionWidth = Math.floor((railWidth - 4) / 2);
        controls.style.left = rect.left + contentX * scaleX + "px";
        controls.style.top = rect.top + contentY * scaleY + "px";
        controls.style.width = railWidth * scaleX + "px";
        controls.style.height = 135 * scaleY + "px";
        if (this._mapConnectionsMapSelector) {
            this._mapConnectionsMapSelector.style.width = selectorWidth * scaleX + "px";
            this._mapConnectionsMapSelector.style.height = 32 * scaleY + "px";
        }
        if (this._mapConnectionsShowMapButton) {
            this._mapConnectionsShowMapButton.style.width = railWidth * scaleX + "px";
            this._mapConnectionsShowMapButton.style.height = 32 * scaleY + "px";
        }
        if (controls.children[2]) {
            controls.children[2].style.width = railWidth * scaleX + "px";
            controls.children[2].style.height = 32 * scaleY + "px";
        }
        if (this._mapConnectionsRouteButton) {
            this._mapConnectionsRouteButton.style.width = actionWidth * scaleX + "px";
            this._mapConnectionsRouteButton.style.height = 32 * scaleY + "px";
        }
        if (this._mapConnectionsNextMapButton) {
            this._mapConnectionsNextMapButton.style.width = actionWidth * scaleX + "px";
            this._mapConnectionsNextMapButton.style.height = 32 * scaleY + "px";
        }
        if (this._mapConnectionsWalkRouteButton) {
            this._mapConnectionsWalkRouteButton.style.width = railWidth * scaleX + "px";
            this._mapConnectionsWalkRouteButton.style.height = 30 * scaleY + "px";
        }
    };

    Scene_Map.prototype.refreshMapConnectionsRouteButton = function () {
        var button = this._mapConnectionsNextMapButton;
        var route = window.MapConnectionsPanel.route;
        if (button && (!route || !route.length)) {
            button.textContent = "NEXT MAP";
            button.disabled = true;
        } else if (button) {
            var totalMaps = route.length + 1;
            var previewIndex = window.MapConnectionsPanel.routePreviewIndex || 0;
            button.textContent =
            "MAP " + (previewIndex + 1) + "/" + totalMaps + " >";
            button.disabled = false;
        }
        var walkButton = this._mapConnectionsWalkRouteButton;
        var isWalking = !!window.MapConnectionsPanel.walkState;
        if (walkButton) {
            walkButton.textContent = isWalking ? "STOP WALK" : "WALK ROUTE";
            walkButton.disabled =
            !isWalking &&
            (!route || !route.length || window.MapConnectionsPanel.routeApproximate);
        }
        if (this._mapConnectionsMapSelector) {
            this._mapConnectionsMapSelector.disabled = isWalking;
        }
        if (this._mapConnectionsShowMapButton) {
            this._mapConnectionsShowMapButton.disabled = isWalking;
        }
        if (this._mapConnectionsRouteButton) {
            this._mapConnectionsRouteButton.disabled = isWalking;
        }
        if (this._mapConnectionsNextMapButton) {
            this._mapConnectionsNextMapButton.disabled =
            isWalking || !route || !route.length;
        }
    };

    Scene_Map.prototype.refreshMapConnectionsMapSelector = function () {
        var selector = this._mapConnectionsMapSelector;
        var cache = window.$dataMapConnections;
        if (!selector || !cache || !cache.maps) return;
        var selected = selector.value || String($gameMap.mapId());
        var activeRoutes =
        (window.$dataMapConnectionsActive &&
        window.$dataMapConnectionsActive.routes) ||
        [];
        var allDistances = mapDistancesFrom(
            $gameMap.mapId(),
                                            cache.transfers || [],
                                            cache.maps
        );
        var activeDistances = mapDistancesFrom(
            $gameMap.mapId(),
                                               activeRoutes,
                                               cache.maps
        );
        var distances =
        window.MapConnectionsPanel.routeMode === "active"
        ? activeDistances
        : allDistances;
        var originalMapOrder = Object.keys(cache.maps)
        .map(Number)
        .sort(function (a, b) {
            return a - b;
        });
        while (selector.firstChild) {
            selector.removeChild(selector.firstChild);
        }
        originalMapOrder
        .slice()
        .sort(function (a, b) {
            var distanceA =
            distances[a] === undefined ? Number.POSITIVE_INFINITY : distances[a];
            var distanceB =
            distances[b] === undefined ? Number.POSITIVE_INFINITY : distances[b];
            return distanceA - distanceB || a - b;
        })
        .forEach(function (mapId) {
            var option = document.createElement("option");
            option.value = String(mapId);
            var originalIndex = originalMapOrder.indexOf(mapId) + 1;
            var distance = distances[mapId];
            var proximity =
            distance === undefined
            ? "unconnected"
            : distance === 0
            ? "current"
            : (window.MapConnectionsPanel.routeMode === "active"
            ? "active, "
            : "") +
            distance +
            (distance === 1 ? " link" : " links");
            option.textContent =
            originalIndex +
            ". " +
            cache.maps[mapId].name +
            " (#" +
            mapId +
            ") [" +
            proximity +
            "]";
        selector.appendChild(option);
        });
        selector.value = cache.maps[selected]
        ? selected
        : String($gameMap.mapId());
    };

    Scene_Map.prototype.isMapConnectionsUiTouch = function () {
        if (!TouchInput.isTriggered() && !TouchInput.isPressed()) return false;
        var x = TouchInput.x;
        var y = TouchInput.y;
        var panel = this._mapConnectionsWindow;
        if (panel && panel.visible) {
            var allRoutes = panel._allRoutesRect;
            var activeRoutes = panel._activeRoutesRect;
            function contains(rect) {
                return rect &&
                x >= panel.x + panel.padding + rect.x &&
                x < panel.x + panel.padding + rect.x + rect.width &&
                y >= panel.y + panel.padding + rect.y &&
                y < panel.y + panel.padding + rect.y + rect.height;
            }
            if (contains(allRoutes) || contains(activeRoutes)) {
                return true;
            }
            if (x >= panel.x && x < panel.x + panel.width && y >= panel.y && y < panel.y + panel.height) {
                return true;
            }
        }
        return false;
    };

    var _Scene_Map_processMapTouch = Scene_Map.prototype.processMapTouch;
    Scene_Map.prototype.processMapTouch = function () {
        if (this.isMapConnectionsUiTouch()) return;
        _Scene_Map_processMapTouch.call(this);
    };

    var _Scene_Map_terminate = Scene_Map.prototype.terminate;
    Scene_Map.prototype.terminate = function () {
        window.MapConnectionsPanel.panelOpen = !!(
            this._mapConnectionsWindow && this._mapConnectionsWindow.visible
        );
        if (
            this._mapConnectionsToggleButton &&
            this._mapConnectionsToggleButton.parentNode
        ) {
            this._mapConnectionsToggleButton.parentNode.removeChild(
                this._mapConnectionsToggleButton
            );
        }
        var controls = this._mapConnectionsControls;
        if (controls && controls.parentNode) {
            controls.parentNode.removeChild(controls);
        }
        _Scene_Map_terminate.call(this);
    };

    var _Scene_Map_update = Scene_Map.prototype.update;
    Scene_Map.prototype.update = function () {
        _Scene_Map_update.call(this);
        if (window.MapConnectionsPanel.walkState) {
            var previousWalkMessage = window.MapConnectionsPanel.walkMessage;
            updateWalkingRoute();
            if (
                previousWalkMessage !== window.MapConnectionsPanel.walkMessage &&
                this._mapConnectionsWindow &&
                this._mapConnectionsWindow.visible
            ) {
                this._mapConnectionsWindow.refresh();
            }
        }
        if (
            TouchInput.isTriggered() &&
            this._mapConnectionsWindow &&
            this._mapConnectionsWindow.visible &&
            this._mapConnectionsWindow._allRoutesRect
        ) {
            var panel = this._mapConnectionsWindow;
            function wasClicked(rect) {
                if (!rect) return false;
                var left = panel.x + panel.padding + rect.x;
                var top = panel.y + panel.padding + rect.y;
                return (
                    TouchInput.x >= left &&
                    TouchInput.x < left + rect.width &&
                    TouchInput.y >= top &&
                    TouchInput.y < top + rect.height
                );
            }
            if (
                wasClicked(panel._allRoutesRect) ||
                wasClicked(panel._activeRoutesRect)
            ) {
                try {
                    if (wasClicked(panel._activeRoutesRect)) {
                        window.MapConnectionsPanel.showAvailableRoutes();
                    } else {
                        window.MapConnectionsPanel.showAllRoutes();
                    }
                    this.refreshMapConnectionsMapSelector();
                    if (window.MapConnectionsPanel.routeTargetId !== null) {
                        this._mapConnectionsMapSelector.value = String(
                            window.MapConnectionsPanel.routeTargetId
                        );
                    }
                } catch (error) {
                    console.error("[MapConnectionsPanel] Could not switch route view.", error);
                    window.MapConnectionsPanel.routeMessage =
                    "Could not save active routes; see the console.";
                }
                panel.refresh();
                this.refreshMapConnectionsRouteButton();
            } else {
                var localX = TouchInput.x - panel.x - panel.padding;
                var localY = TouchInput.y - panel.y - panel.padding;
                var playerMarker = panel._playerMarkerHitRect;
                if (
                    playerMarker &&
                    localX >= playerMarker.x &&
                    localX < playerMarker.x + playerMarker.width &&
                    localY >= playerMarker.y &&
                    localY < playerMarker.y + playerMarker.height
                ) {
                    var mapPanel = window.MapConnectionsPanel;
                    mapPanel.routeTargetId = null;
                    mapPanel.route = null;
                    mapPanel.routeApproximate = false;
                    mapPanel.routeDetails = null;
                    mapPanel.routePreviewIndex = 0;
                    mapPanel.selectedActiveRoute = null;
                    mapPanel.activeRoutePreviewOnly = false;
                    mapPanel.mapPreviewId = null;
                    mapPanel.availableRoutePath = null;
                    mapPanel.walkState = null;
                    mapPanel.walkMessage = "";
                    mapPanel.selectedTransferMessage = "Routes cleared.";
                    if (this._mapConnectionsMapSelector) {
                        this._mapConnectionsMapSelector.value =
                        String($gameMap.mapId());
                    }
                    panel.refresh();
                    this.refreshMapConnectionsRouteButton();
                } else {
                    var markers = panel._transferMarkerHitRects || [];
                    for (var i = 0; i < markers.length; i++) {
                        var marker = markers[i];
                        if (
                            localX >= marker.x && localX < marker.x + marker.width &&
                            localY >= marker.y && localY < marker.y + marker.height
                        ) {
                            window.MapConnectionsPanel.selectedActiveRoute = null;
                            window.MapConnectionsPanel.activeRoutePreviewOnly = false;
                            window.MapConnectionsPanel.mapPreviewId = null;
                            window.MapConnectionsPanel.availableRoutePath = null;
                            window.MapConnectionsPanel.drawRoute(marker.toMapId);
                            if (
                                this._mapConnectionsMapSelector &&
                                window.$dataMapConnections.maps[marker.toMapId]
                            ) {
                                this._mapConnectionsMapSelector.value =
                                String(marker.toMapId);
                            }
                            window.MapConnectionsPanel.selectedTransferMessage =
                            marker.label;
                            panel.refresh();
                            this.refreshMapConnectionsRouteButton();
                            break;
                        }
                    }
                }
            }
        }
        if (Input.isTriggered("mapConnections")) {
            this.toggleMapConnectionsPanel();
        }
        var panel = this._mapConnectionsWindow;
        if (panel && panel.visible && $gamePlayer) {
            var playerLocation =
            $gameMap.mapId() + ":" + Number($gamePlayer.x) + ":" + Number($gamePlayer.y);
            var currentMapId = String($gameMap.mapId());
            if (panel._lastSelectorMapId !== currentMapId) {
                this.refreshMapConnectionsMapSelector();
                panel._lastSelectorMapId = currentMapId;
            }
            if (panel._lastPlayerLocation !== playerLocation) {
                if (window.MapConnectionsPanel.routeMode === "active") {
                    this.refreshMapConnectionsMapSelector();
                }
                panel.refresh();
                this.refreshMapConnectionsRouteButton();
            }
        }
        this.refreshMapConnectionsRouteButton();
    };

    Scene_Map.prototype.toggleMapConnectionsPanel = function () {
        if (!this._mapConnectionsWindow) return;
        window.MapConnectionsPanel.panelOpen = !this._mapConnectionsWindow.visible;
        if (!window.MapConnectionsPanel.panelOpen) {
            this._mapConnectionsWindow.hide();
        } else {
            this._mapConnectionsWindow.refresh();
            this._mapConnectionsWindow.show();
        }
        this.refreshMapConnectionsToggleButton();
    };


    var _Game_Interpreter_pluginCommand = Game_Interpreter.prototype.pluginCommand;
    Game_Interpreter.prototype.pluginCommand = function (command, args) {
        _Game_Interpreter_pluginCommand.call(this, command, args);
        if (String(command).toLowerCase() !== "mapconnections") return;
        var scene = SceneManager._scene;
        if (!(scene instanceof Scene_Map) || !scene._mapConnectionsWindow) return;
        var action = String((args || [])[0] || "TOGGLE").toUpperCase();
        if (action === "REBUILD") {
            window.MapConnectionsPanel.rebuild();
            scene.refreshMapConnectionsMapSelector();
            if (window.MapConnectionsPanel.routeTargetId !== null) {
                window.MapConnectionsPanel.drawRoute(
                    window.MapConnectionsPanel.routeTargetId
                );
            }
            scene._mapConnectionsWindow.refresh();
            scene.refreshMapConnectionsRouteButton();
        } else if (action === "OPEN" || action === "SHOW") {
            window.MapConnectionsPanel.panelOpen = true;
            scene._mapConnectionsWindow.refresh();
            scene._mapConnectionsWindow.show();
        } else if (action === "CLOSE" || action === "HIDE") {
            window.MapConnectionsPanel.panelOpen = false;
            scene._mapConnectionsWindow.hide();
        } else if (action === "TOGGLE") {
            scene.toggleMapConnectionsPanel();
        }
        scene.refreshMapConnectionsToggleButton();
    };

    if (SceneManager._scene instanceof Scene_Map) {
        SceneManager._scene.createMapConnectionsInterface();
    }
})();
