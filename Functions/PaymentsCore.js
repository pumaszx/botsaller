const axios = require('axios');

const PaymentStatus = Object.freeze({
    PENDING:    'pending',
    PROCESSING: 'processing',
    PAID:       'paid',
    FAILED:     'failed',
    EXPIRED:    'expired',
});

const DeliverStatus = Object.freeze({
    PENDING_DELIVERY: 'pending_delivery',
    DELIVERING:       'delivering',
    DELIVERED:        'delivered',
    FAILED:           'delivery_failed',
});

const CONFIG = {
    MAX_CONCURRENT_VERIFY:   Number(process.env.MAX_CONCURRENT_VERIFY   || 15),
    MAX_CONCURRENT_DELIVER:  Number(process.env.MAX_CONCURRENT_DELIVER  || 10),
    VERIFY_INTERVAL_MS:      Number(process.env.VERIFY_INTERVAL_MS      || 10000),
    DELIVER_INTERVAL_MS:     Number(process.env.DELIVER_INTERVAL_MS     || 8000),
    PAYMENT_TIMEOUT_MS:      Number(process.env.PAYMENT_TIMEOUT_MS      || 10 * 60 * 1000),
    PAYMENT_IMAP_TIMEOUT_MS: Number(process.env.PAYMENT_IMAP_TIMEOUT_MS || 45 * 60 * 1000),
    LOCK_TTL_MS:             Number(process.env.LOCK_TTL_MS             || 90000),
    STUCK_PROCESSING_MS:     Number(process.env.STUCK_PROCESSING_MS     || 5 * 60 * 1000),
    HTTP_TIMEOUT_MS:         Number(process.env.HTTP_TIMEOUT_MS         || 15000),
    HTTP_MAX_RETRIES:        Number(process.env.HTTP_MAX_RETRIES        || 3),
    HTTP_BACKOFF_BASE_MS:    Number(process.env.HTTP_BACKOFF_BASE_MS    || 800),
};

class LockManager {
    constructor(ttlMs = CONFIG.LOCK_TTL_MS) {
        this._locks = new Map();
        this._ttl = ttlMs;
    }
    tryAcquire(key, workerId = 'worker') {
        const now = Date.now();
        const cur = this._locks.get(key);
        if (cur) {
            if (now - cur.acquiredAt < this._ttl) return false;
            this._locks.delete(key);
        }
        this._locks.set(key, { workerId, acquiredAt: now });
        return true;
    }
    release(key) { this._locks.delete(key); }
    isLocked(key) {
        const cur = this._locks.get(key);
        if (!cur) return false;
        if (Date.now() - cur.acquiredAt >= this._ttl) { this._locks.delete(key); return false; }
        return true;
    }
    async withLock(key, workerId, fn) {
        if (!this.tryAcquire(key, workerId)) return { skipped: true };
        try { return { skipped: false, result: await fn() }; }
        finally { this.release(key); }
    }
}

class KeyMutex {
    constructor() { this._chains = new Map(); }
    async run(key, fn) {
        const prev = this._chains.get(key) || Promise.resolve();
        const next = prev.then(() => fn()).catch((e) => {
            console.error(`[KeyMutex:${key}]`, e && e.message);
        });
        this._chains.set(key, next);
        try { return await next; }
        finally {
            if (this._chains.get(key) === next) this._chains.delete(key);
        }
    }
    isLocked(key) { return this._chains.has(key); }
}

const dbMutex = new KeyMutex();

class Limiter {
    constructor(concurrency) {
        this.concurrency = Math.max(1, concurrency | 0);
        this.active = 0;
        this.queue = [];
    }
    async run(task) {
        if (this.active >= this.concurrency) {
            await new Promise(resolve => this.queue.push(resolve));
        }
        this.active++;
        try { return await task(); }
        finally {
            this.active--;
            const next = this.queue.shift();
            if (next) next();
        }
    }
    async runAll(tasks) { return Promise.all(tasks.map(t => this.run(t))); }
}

class Scheduler {
    constructor(name, intervalMs, fn) {
        this.name = name;
        this.intervalMs = intervalMs;
        this.fn = fn;
        this._running = false;
        this._stopped = true;
        this._timer = null;
    }
    start() { if (this._stopped) { this._stopped = false; this._tick(); } }
    stop() {
        this._stopped = true;
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    }
    async _tick() {
        if (this._stopped) return;
        if (this._running) { this._scheduleNext(); return; }
        this._running = true;
        try { await this.fn(); }
        catch (e) { console.error(`[Scheduler:${this.name}]`, e.message); }
        finally { this._running = false; this._scheduleNext(); }
    }
    _scheduleNext() {
        if (this._stopped) return;
        this._timer = setTimeout(() => this._tick(), this.intervalMs);
        if (this._timer.unref) this._timer.unref();
    }
}

async function httpRequest(config, options = {}) {
    const maxRetries = options.maxRetries ?? CONFIG.HTTP_MAX_RETRIES;
    const backoffBase = options.backoffBase ?? CONFIG.HTTP_BACKOFF_BASE_MS;
    const timeout = options.timeout ?? CONFIG.HTTP_TIMEOUT_MS;
    let lastErr;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try { return await axios({ ...config, timeout }); }
        catch (err) {
            lastErr = err;
            const st = err.response?.status;
            if (st && st >= 400 && st < 500 && st !== 429) throw err;
            if (attempt === maxRetries) break;
            const delay = backoffBase * Math.pow(2, attempt) + Math.random() * 200;
            await new Promise(r => setTimeout(r, delay));
        }
    }
    throw lastErr;
}

async function updateState(db, key, mutateFn) {
    return dbMutex.run(`${db.databasePath}::${key}`, async () => {
        const current = db.get(key);
        if (current === null || current === undefined) return null;
        const target = (current.data !== undefined && current.ID !== undefined)
            ? current.data
            : current;
        const abort = await mutateFn(target, current);
        if (abort === false) return null;
        db.set(key, current);
        return current;
    });
}

async function markProcessing(db, key, workerId) {
    return updateState(db, key, (data) => {
        data.status = PaymentStatus.PROCESSING;
        data.lockedAt = Date.now();
        data.lockedBy = workerId;
        data.attempts = (data.attempts || 0) + 1;
        data.lastAttempt = Date.now();
    });
}

async function markPending(db, key) {
    return updateState(db, key, (data) => {
        data.status = PaymentStatus.PENDING;
        delete data.lockedAt;
        delete data.lockedBy;
    });
}

async function markPaid(db, key) {
    return updateState(db, key, (data) => {
        data.status = PaymentStatus.PAID;
        data.statusAt = Date.now();
        delete data.lockedAt;
        delete data.lockedBy;
    });
}

async function markStatus(db, key, status) {
    return updateState(db, key, (data) => {
        data.status = status;
        data.statusAt = Date.now();
        delete data.lockedAt;
        delete data.lockedBy;
    });
}

function recoverStuckPayments(db, label = 'payments') {
    try {
        const all = db.fetchAll();
        let recovered = 0;
        const cutoff = Date.now() - CONFIG.STUCK_PROCESSING_MS;
        for (const entry of all) {
            const w = entry.data;
            if (!w) continue;
            const data = (w.data !== undefined && w.ID !== undefined) ? w.data : w;
            if (!data || typeof data !== 'object') continue;

            const status = data.status;
            const lockedAt = data.lockedAt || 0;

            if (status === PaymentStatus.PROCESSING && (!lockedAt || lockedAt < cutoff)) {
                data.status = PaymentStatus.PENDING;
                delete data.lockedAt;
                delete data.lockedBy;
                db.set(entry.ID, entry.data);
                recovered++;
            } else if (!status) {
                data.status = PaymentStatus.PENDING;
                db.set(entry.ID, entry.data);
            }
        }
        if (recovered > 0) console.log(`[PaymentsCore] recoverStuckPayments(${label}): ${recovered} recuperado(s).`);
    } catch (e) {
        console.error(`[PaymentsCore] recoverStuckPayments(${label}):`, e.message);
    }
}

function recoverStuckOrders(db, label = 'orders') {
    try {
        const all = db.fetchAll();
        let recovered = 0;
        const cutoff = Date.now() - CONFIG.STUCK_PROCESSING_MS;
        for (const entry of all) {
            const w = entry.data;
            if (!w) continue;
            const data = (w.data !== undefined && w.ID !== undefined) ? w.data : w;
            if (!data || typeof data !== 'object') continue;

            const ds = data.deliverStatus;
            const lockedAt = data.deliverLockedAt || 0;

            if (ds === DeliverStatus.DELIVERING && (!lockedAt || lockedAt < cutoff)) {
                data.deliverStatus = DeliverStatus.PENDING_DELIVERY;
                delete data.deliverLockedAt;
                delete data.deliverLockedBy;
                db.set(entry.ID, entry.data);
                recovered++;
            } else if (!ds) {
                data.deliverStatus = data.entregue === true
                    ? DeliverStatus.DELIVERED
                    : DeliverStatus.PENDING_DELIVERY;
                db.set(entry.ID, entry.data);
            }
        }
        if (recovered > 0) console.log(`[PaymentsCore] recoverStuckOrders(${label}): ${recovered} recuperado(s).`);
    } catch (e) {
        console.error(`[PaymentsCore] recoverStuckOrders(${label}):`, e.message);
    }
}

async function markOrderDelivering(db, key, workerId) {
    return updateState(db, key, (data) => {
        data.deliverStatus = DeliverStatus.DELIVERING;
        data.deliverLockedAt = Date.now();
        data.deliverLockedBy = workerId;
        data.deliverAttempts = (data.deliverAttempts || 0) + 1;
    });
}

async function markOrderDelivered(db, key) {
    return updateState(db, key, (data) => {
        data.deliverStatus = DeliverStatus.DELIVERED;
        data.deliveredAt = Date.now();
        data.entregue = true;
        data.entregueEm = Date.now();
        delete data.deliverLockedAt;
        delete data.deliverLockedBy;
    });
}

async function markOrderFailed(db, key, err) {
    return updateState(db, key, (data) => {
        data.deliverStatus = DeliverStatus.PENDING_DELIVERY;
        data.deliverError = String(err || '').slice(0, 500);
        delete data.deliverLockedAt;
        delete data.deliverLockedBy;
    });
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function isDelivered(pedido) {
    if (!pedido) return false;
    const data = (pedido.data !== undefined && pedido.ID !== undefined) ? pedido.data : pedido;
    return data.deliverStatus === DeliverStatus.DELIVERED || data.entregue === true;
}

module.exports = {
    PaymentStatus,
    DeliverStatus,
    CONFIG,
    LockManager,
    KeyMutex,
    Limiter,
    Scheduler,
    httpRequest,
    updateState,
    markProcessing,
    markPending,
    markPaid,
    markStatus,
    recoverStuckPayments,
    markOrderDelivering,
    markOrderDelivered,
    markOrderFailed,
    recoverStuckOrders,
    isDelivered,
    sleep,
    dbMutex,
};