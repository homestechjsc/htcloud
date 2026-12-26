(function (global) {
  function getRtdb() {
    if (global.__pmsRtdb && global.__pmsRtdb.db) return { mode: "v10", rt: global.__pmsRtdb };
    if (typeof db !== "undefined" && db && typeof db.ref === "function") return { mode: "v8", db };
    if (global.db && typeof global.db.ref === "function") return { mode: "v8", db: global.db };
    return null;
  }

  async function dbRead(path) {
    const ctx = getRtdb();
    if (!ctx) return null;
    if (ctx.mode === "v10") {
      const { db, ref, get } = ctx.rt;
      const snap = await get(ref(db, path));
      return snap.exists() ? snap.val() : null;
    }
    const snap = await ctx.db.ref(path).once("value");
    return snap.val();
  }

  async function dbWrite(path, val) {
    const ctx = getRtdb();
    if (!ctx) throw new Error("Chưa kết nối Firebase Realtime Database");
    if (ctx.mode === "v10") {
      const { db, ref, set, remove } = ctx.rt;
      if (val === null || val === undefined) return remove(ref(db, path));
      return set(ref(db, path), val);
    }
    if (val === null || val === undefined) return ctx.db.ref(path).remove();
    return ctx.db.ref(path).set(val);
  }

  async function dbPush(path, val) {
    const ctx = getRtdb();
    if (!ctx) return;
    if (ctx.mode === "v10") {
      const { db, ref, push, set } = ctx.rt;
      const r = push(ref(db, path));
      return set(r, val);
    }
    return ctx.db.ref(path).push(val);
  }

  function normalizeConfig(raw) {
    const cfg = raw || {};
    return {
      enabled: Boolean(cfg.enabled),
      proxyUrl: String(cfg.proxyUrl || "").trim().replace(/\/+$/, ""),
      proxyToken: String(cfg.proxyToken || "").trim(),
      defaultPinLength: Number(cfg.defaultPinLength) || 6,
      autoGenerateOnCheckIn: cfg.autoGenerateOnCheckIn !== false,
      autoDeleteOnCheckOut: cfg.autoDeleteOnCheckOut !== false,
      lockMappings: cfg.lockMappings && typeof cfg.lockMappings === "object" ? cfg.lockMappings : {}
    };
  }

  global.TTLockConfig = {
    async loadConfig() {
      const val = await dbRead("pms/settings/ttlock");
      return normalizeConfig(val);
    },
    async saveConfig(patch) {
      const current = await this.loadConfig();
      const next = normalizeConfig({ ...current, ...patch });
      await dbWrite("pms/settings/ttlock", next);
      return next;
    },
    async setRoomMapping(roomId, mapping) {
      const path = `pms/settings/ttlock/lockMappings/${roomId}`;
      if (!mapping || !mapping.lockId) {
        await dbWrite(path, null);
        return null;
      }
      const clean = {
        lockId: String(mapping.lockId).trim(),
        lockAlias: String(mapping.lockAlias || "").trim(),
        hasGateway: Boolean(mapping.hasGateway)
      };
      await dbWrite(path, clean);
      return clean;
    },
    async callProxy(action, payload, overrideCfg) {
      const cfg = normalizeConfig(overrideCfg || (await this.loadConfig()));
      if (!cfg.proxyUrl) throw new Error("Chưa cấu hình Proxy URL cho TTLock");
      const res = await fetch(`${cfg.proxyUrl}/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cfg.proxyToken ? { Authorization: `Bearer ${cfg.proxyToken}` } : {})
        },
        body: JSON.stringify(payload || {})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.message || `TTLock proxy lỗi (${res.status})`);
      return data;
    },
    async testConnection(overrideCfg) {
      return this.callProxy("health", {}, overrideCfg);
    },
    async issueForStay({ roomId, roomNumber, guestName, checkInAt, checkOutAt }, settingsOverride) {
      const cfg = normalizeConfig(settingsOverride || (await this.loadConfig()));
      const mapping = cfg.lockMappings[roomId];
      if (!cfg.enabled || !cfg.autoGenerateOnCheckIn || !mapping?.lockId) return null;
      const data = await this.callProxy("passcode/create", {
        lockId: mapping.lockId, roomId, roomNumber, guestName,
        startDate: new Date(checkInAt).getTime(),
        endDate: new Date(checkOutAt).getTime(),
        pinLength: cfg.defaultPinLength,
        addType: mapping.hasGateway ? 2 : 1
      }, cfg);
      const record = {
        keyboardPwdId: data.keyboardPwdId || "",
        passcode: data.passcode || data.keyboardPwd || "",
        startDate: checkInAt, endDate: checkOutAt,
        status: mapping.hasGateway ? "active" : "pending_sync",
        issuedAt: new Date().toISOString()
      };
      await dbWrite(`pms/rooms/${roomId}/currentStay/ttlockPasscode`, record);
      await dbPush("pms/ttlockLogs", { action: "create", roomId, roomNumber, lockId: mapping.lockId, keyboardPwdId: record.keyboardPwdId, at: record.issuedAt });
      return record;
    },
    async revokeForRoom(roomId, currentStay, settingsOverride) {
      const cfg = normalizeConfig(settingsOverride || (await this.loadConfig()));
      const mapping = cfg.lockMappings[roomId];
      const pass = currentStay?.ttlockPasscode;
      if (!cfg.enabled || !cfg.autoDeleteOnCheckOut || !mapping?.lockId || !pass?.keyboardPwdId) return;
      await this.callProxy("passcode/delete", {
        lockId: mapping.lockId,
        keyboardPwdId: pass.keyboardPwdId,
        deleteType: mapping.hasGateway ? 2 : 1
      }, cfg);
      await dbWrite(`pms/rooms/${roomId}/currentStay/ttlockPasscode/status`, "revoked");
      await dbPush("pms/ttlockLogs", { action: "delete", roomId, lockId: mapping.lockId, keyboardPwdId: pass.keyboardPwdId, at: new Date().toISOString() });
    }
  };
})(window);