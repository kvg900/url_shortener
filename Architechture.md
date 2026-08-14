# Architecture — URL Shortener

A MERN-based URL shortener built to demonstrate distributed-systems fundamentals — caching correctness, coordination-free ID generation, horizontal scaling, and load balancing — validated with real, measured load-test data rather than assumed behavior.

---

## 1. System Overview

**Stack:** Node.js/Express · MongoDB Atlas · Redis (single instance) · Nginx (reverse proxy, `least_conn`) · Docker Compose · 3 horizontally-scaled app replicas.

**Endpoints:**

- `POST /api/v1/shorten` — generates a random base62 short code, persists `{shortCode, originalUrl}` in MongoDB with a unique index on `shortCode`.
- `GET /api/v1/:shortCode` — Redis cache-aside lookup in front of MongoDB.

```
Client → Nginx (least_conn) → [app1 | app2 | app3] → Redis (cache) → MongoDB Atlas (source of truth)
```

---

## 2. Design at Target Scale

The system is _designed_ against the following back-of-envelope targets, used to justify architectural choices (not yet validated at this scale — see §5):

- 100M URLs written/day → **~1,160 writes/sec**
- 10:1 read:write ratio → **~11,600 reads/sec**
- 10-year horizon → **~365B records**, ~100 bytes/URL → **~36.5 TB** storage

---

## 3. Key Decisions

| Decision                                                     | Alternative Considered                               | Rationale                                                                                                                                             |
| ------------------------------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Random base62 code + Mongo unique index + retry-on-collision | Coordinated ID generation (e.g. ZooKeeper)           | 62⁷ keyspace makes collisions negligible at target scale; a coordination service adds a stateful dependency to solve a problem that doesn't yet exist |
| Single Redis instance                                        | Sharded Redis (consistent hashing)                   | Working set fits comfortably in one instance; sharding adds operational complexity (rebalancing, node-failure handling) with no current benefit       |
| Cache-aside, lazy population                                 | Write-through cache                                  | Writes touch only the source of truth; cache fills on read demand, avoiding wasted writes for links that are never read                               |
| MongoDB Atlas (managed)                                      | Dockerized Mongo                                     | Fewer containers to operate locally; closer to a realistic production setup                                                                           |
| No Mongo replica set                                         | 3-node replica set w/ primary-secondary read routing | Valuable, but out of scope for a weekend build; flagged as a v2 addition                                                                              |

---

## 5. Scope & Limitations

This is a portfolio-scale build, and the load tests reflect that honestly:

- **Single machine, shared resources.** All 3 app replicas, Redis, and Nginx run as containers on one host, sharing CPU/network. This tests whether splitting work across processes on one box helps — it does **not** test true multi-node horizontal scaling or network-partition behavior.
- **Measured throughput (~3,900 req/s) is well below the design target (~11,600 req/s).** The target scale in §2 motivates the architecture; it is not (yet) demonstrated by these tests.
- **Storage scale is untested.** MongoDB Atlas free tier (M0, 512MB cap) was used — nowhere near the 36.5TB design target. Storage/indexing behavior at that scale is unverified.
- **Read-only load testing so far.** All tests exercise `GET /:shortCode`. The write path (`POST /shorten`, including collision-retry behavior under concurrent writes) has not been load tested, despite being a stated architectural claim.

Framing for discussion: _designed with a specific scale target in mind, demonstrated correctness and scaling behavior at small scale, with an explicit list of what's needed to validate further._

---

## 6. Debugging Journey (real infra failure modes hit along the way)

- **`ECONNREFUSED 127.0.0.1:6379` (local dev)** — Redis wasn't running; also required switching to `node-redis` v4's `socket: { host, port }` config shape.
- **Same error inside Docker** — `127.0.0.1` inside a container refers to the container itself. Fixed via Docker Compose service-name DNS (`REDIS_HOST=redis`).
- **Nginx upstream misconfigured the same way** — fixed by pointing at service names + internal ports (`server app1:3000;`), since host-mapped ports are irrelevant to container-to-container traffic.
- **Empty `access.log`** — the official Nginx image symlinks logs to stdout/stderr; visible via `docker-compose logs -f nginx`, not a file on disk.
- **`499` status codes during replica scale-down** — expected: stopping `app2`/`app3` mid-test dropped in-flight connections faster than clients would wait. Documented as an observed limitation (no graceful shutdown / connection draining implemented) rather than a bug.

---

## 7. Next Steps

1. Root-cause the 6.6s tail-latency spike on single-replica, high-concurrency load (profiling, not just inference).
2. Repeat each benchmark 3–5 times and report mean ± stdev before treating exact percentages as claims.
3. Fill the concurrency gap (test at 25 and 50 connections) to find where replica count starts to matter.
4. Load test the write path, including collision-retry under concurrent writes.
5. Deploy live (Render/Railway/Fly.io free tier) for an end-to-end demo link.
