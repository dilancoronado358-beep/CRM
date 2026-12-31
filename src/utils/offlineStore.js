// Almacenamiento persistente Offline-First (IndexedDB) + Cola de Sincronización Automática
// Aislado estrictamente por organización y usuario; se limpia al cerrar sesión.

const DB_NAME = "ensing_crm_offline_v1";
const DB_VERSION = 1;
const STORE_SNAPSHOTS = "snapshots";
const STORE_QUEUE = "sync_queue";

const LS_QUEUE_FALLBACK = "ensing_crm_offline_queue_v1";

let dbPromise = null;
let persistRequested = false;

export function requestPersistentDeviceStorage() {
  if (persistRequested || typeof navigator === "undefined" || !navigator.storage?.persist) return;
  persistRequested = true;
  navigator.storage.persist().catch(() => {});
}

function openOfflineDb() {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  requestPersistentDeviceStorage();
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          const qs = db.createObjectStore(STORE_QUEUE, { keyPath: "qid" });
          qs.createIndex("org_id", "org_id", { unique: false });
          qs.createIndex("createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch (_) {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

const snapshotKey = (orgId, userId) =>
  `${String(orgId || "default").toLowerCase()}__${String(userId || "anon").toLowerCase()}`;

function readLsQueue() {
  try {
    const raw = localStorage.getItem(LS_QUEUE_FALLBACK);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeLsQueue(list) {
  try {
    localStorage.setItem(LS_QUEUE_FALLBACK, JSON.stringify(Array.isArray(list) ? list : []));
  } catch (_) {}
}

/**
 * Guarda una instantánea completa del estado del CRM en IndexedDB
 * para abrir y trabajar completamente sin internet incluso tras reiniciar la app.
 */
export async function saveOfflineSnapshot(orgId, userId, dataMap) {
  if (!orgId || !dataMap || typeof dataMap !== "object") return false;
  const db = await openOfflineDb();
  if (!db) return false;

  // Guardar TODAS las tablas y configuraciones serializables del CRM en IndexedDB local
  const cleanData = {};
  for (const [k, v] of Object.entries(dataMap)) {
    if (Array.isArray(v) || k === "usuario" || k === "empresaConfigs" || k === "cuentaEmail") {
      cleanData[k] = v;
    }
  }

  return new Promise((resolve) => {
    try {
      const nowTs = Date.now();
      const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
      tx.objectStore(STORE_SNAPSHOTS).put({
        key: snapshotKey(orgId, userId),
        org_id: String(orgId).toLowerCase(),
        user_id: String(userId || "anon").toLowerCase(),
        data: cleanData,
        updatedAt: nowTs
      });
      tx.oncomplete = () => {
        try { localStorage.setItem("crm_last_local_snapshot_ts", String(nowTs)); } catch (_) {}
        resolve(true);
      };
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

/**
 * Carga la última instantánea offline persistida para la organización y usuario activos.
 * Si la clave exacta no coincide (p. ej. cambio entre auth UID y usuariosApp ID),
 * recupera automáticamente el respaldo más reciente de la misma organización.
 */
export async function loadOfflineSnapshot(orgId, userId) {
  if (!orgId) return null;
  const db = await openOfflineDb();
  if (!db) return null;
  const normOrg = String(orgId).toLowerCase();

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const req = store.get(snapshotKey(orgId, userId));
      req.onsuccess = () => {
        if (req.result) return resolve(req.result);
        // Respaldo por org_id más reciente para no perder nunca la caché local del equipo
        try {
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const list = (Array.isArray(allReq.result) ? allReq.result : [])
              .filter(item => item && String(item.org_id || "").toLowerCase() === normOrg)
              .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            resolve(list[0] || null);
          };
          allReq.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

/**
 * Obtiene todas las operaciones pendientes de subir para una organización, en orden FIFO.
 */
export async function getOfflineQueue(orgId) {
  const normOrg = String(orgId || "").toLowerCase();
  const db = await openOfflineDb();
  if (!db) {
    return readLsQueue()
      .filter(op => !normOrg || String(op.org_id || "").toLowerCase() === normOrg)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, "readonly");
      const store = tx.objectStore(STORE_QUEUE);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = Array.isArray(req.result) ? req.result : [];
        const filtered = all
          .filter(op => !normOrg || String(op.org_id || "").toLowerCase() === normOrg)
          .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        resolve(filtered);
      };
      req.onerror = () => resolve([]);
    } catch (_) {
      resolve([]);
    }
  });
}

/**
 * Encola una operación offline (upsert o delete) con compactación automática:
 * - Varias ediciones offline al mismo registro se fusionan en una sola subida.
 * - Si se elimina un registro que tenía edición pendiente, prevalece la eliminación.
 * - Soporta arreglos (batch) dividiéndolos por registro individual.
 */
export async function enqueueOfflineOp({ org_id, user_id = null, action, tabla, recordId, record = null }) {
  if (!org_id || !tabla || !action) return [];
  const normOrg = String(org_id).toLowerCase();

  // Expandir batch en operaciones individuales para compactación exacta
  const items = action === "upsert" && Array.isArray(record)
    ? record.filter(r => r && r.id).map(r => ({
        org_id: normOrg,
        user_id: user_id || null,
        action: "upsert",
        tabla,
        recordId: String(r.id),
        record: r
      }))
    : [{
        org_id: normOrg,
        user_id: user_id || null,
        action,
        tabla,
        recordId: String(recordId ?? record?.id ?? ""),
        record: action === "upsert" ? record : null
      }].filter(x => x.recordId);

  if (items.length === 0) return await getOfflineQueue(normOrg);

  const existing = await getOfflineQueue(normOrg);
  const db = await openOfflineDb();

  if (!db) {
    let list = readLsQueue();
    for (const item of items) {
      const idx = list.findIndex(
        op => String(op.org_id || "").toLowerCase() === normOrg && op.tabla === item.tabla && String(op.recordId) === item.recordId
      );
      const prev = idx >= 0 ? list[idx] : null;
      const mergedOp = {
        qid: prev?.qid || `q_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        org_id: normOrg,
        user_id: item.user_id || prev?.user_id || null,
        action: item.action,
        tabla: item.tabla,
        recordId: item.recordId,
        record: item.action === "upsert"
          ? (prev?.action === "upsert" && prev?.record ? { ...prev.record, ...item.record } : item.record)
          : null,
        createdAt: prev?.createdAt || Date.now(),
        updatedAt: Date.now(),
        retries: 0,
        lastError: null
      };
      if (idx >= 0) list[idx] = mergedOp;
      else list.push(mergedOp);
    }
    writeLsQueue(list);
    return list.filter(op => String(op.org_id || "").toLowerCase() === normOrg).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_QUEUE);
      const byKey = new Map(existing.map(op => [`${op.tabla}::${op.recordId}`, op]));

      for (const item of items) {
        const key = `${item.tabla}::${item.recordId}`;
        const prev = byKey.get(key);
        const mergedOp = {
          qid: prev?.qid || `q_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          org_id: normOrg,
          user_id: item.user_id || prev?.user_id || null,
          action: item.action,
          tabla: item.tabla,
          recordId: item.recordId,
          record: item.action === "upsert"
            ? (prev?.action === "upsert" && prev?.record ? { ...prev.record, ...item.record } : item.record)
            : null,
          createdAt: prev?.createdAt || Date.now(),
          updatedAt: Date.now(),
          retries: 0,
          lastError: null
        };
        byKey.set(key, mergedOp);
        store.put(mergedOp);
      }

      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });

  return await getOfflineQueue(normOrg);
}

/**
 * Elimina una operación ya sincronizada exitosamente de la cola.
 */
export async function removeOfflineOp(qid) {
  if (!qid) return;
  const db = await openOfflineDb();
  if (!db) {
    writeLsQueue(readLsQueue().filter(op => op.qid !== qid));
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, "readwrite");
      tx.objectStore(STORE_QUEUE).delete(qid);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

/**
 * Registra un reintento fallido en una operación pendiente.
 */
export async function updateOfflineOpRetry(qid, errorMsg = "") {
  if (!qid) return 0;
  const db = await openOfflineDb();
  if (!db) {
    let nextRetries = 1;
    const list = readLsQueue().map(op => {
      if (op.qid !== qid) return op;
      nextRetries = (op.retries || 0) + 1;
      return { ...op, retries: nextRetries, lastError: String(errorMsg || ""), updatedAt: Date.now() };
    });
    writeLsQueue(list);
    return nextRetries;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_QUEUE);
      const getReq = store.get(qid);
      getReq.onsuccess = () => {
        const cur = getReq.result;
        if (!cur) return resolve(0);
        const nextRetries = (cur.retries || 0) + 1;
        store.put({ ...cur, retries: nextRetries, lastError: String(errorMsg || ""), updatedAt: Date.now() });
        tx.oncomplete = () => resolve(nextRetries);
      };
      getReq.onerror = () => resolve(0);
    } catch (_) {
      resolve(0);
    }
  });
}

/**
 * Aplica los cambios locales pendientes (sin subir aún) encima de un estado proveniente del servidor,
 * garantizando que ninguna recarga en segundo plano sobreescriba trabajo offline.
 */
export function applyPendingOpsToState(stateSlice, ops, { createMissingTables = false } = {}) {
  if (!stateSlice || typeof stateSlice !== "object" || !Array.isArray(ops) || ops.length === 0) {
    return stateSlice;
  }
  const out = { ...stateSlice };
  for (const op of ops) {
    if (!op || !op.tabla) continue;
    if (!(op.tabla in out)) {
      if (!createMissingTables) continue;
      out[op.tabla] = [];
    }
    const list = Array.isArray(out[op.tabla]) ? out[op.tabla] : [];
    if (op.action === "upsert" && op.record) {
      const idx = list.findIndex(r => String(r?.id) === String(op.recordId));
      out[op.tabla] = idx >= 0
        ? list.map((r, i) => (i === idx ? { ...r, ...op.record } : r))
        : [op.record, ...list];
    } else if (op.action === "delete") {
      out[op.tabla] = list.filter(r => String(r?.id) !== String(op.recordId));
    }
  }
  return out;
}

/**
 * Limpia todos los snapshots y la cola offline (llamado al cerrar sesión por seguridad multi-tenant).
 */
export async function clearOfflineData() {
  try { localStorage.removeItem(LS_QUEUE_FALLBACK); } catch (_) {}
  const db = await openOfflineDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_SNAPSHOTS, STORE_QUEUE], "readwrite");
      tx.objectStore(STORE_SNAPSHOTS).clear();
      tx.objectStore(STORE_QUEUE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}
