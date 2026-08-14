# URL Shortener — Load Test Analysis

This report analyzes two `autocannon`-based load test runs against the URL shortener
API. The two files use **different connection counts as their primary test
parameter**, so they are analyzed independently first, then compared across files
with explicit caveats about what is and isn't a controlled comparison.

| File                    | Target route      | Primary GET test concurrency                       |
| ----------------------- | ----------------- | -------------------------------------------------- |
| `loadtest-results.txt`  | `/api/v1/0635426` | **100** connections                                |
| `loadtest-results1.txt` | `/api/v1/3401626` | **10** connections (plus two extra 100-conn tests) |

---

## 1. File 1 (`loadtest-results.txt`) — internal comparison, 100 connections

| Test                      | Req/sec avg | p50           | p97.5   | p99     | Max     | Total reqs |
| ------------------------- | ----------- | ------------- | ------- | ------- | ------- | ---------- |
| Cold (single request)     | —           | **633.11 ms** | —       | —       | —       | 1          |
| Warm, all 3 replicas      | 3450.07     | 15 ms         | 60 ms   | —       | —       | 51,746     |
| Warm, 1 replica only      | 3047.8      | 21 ms         | 211 ms  | —       | —       | 45,712     |
| Warm, 3 replicas          | 3084.8      | 16 ms         | 100 ms  | —       | —       | 46,271     |
| POST `/shorten` (50 conn) | 102.3       | 122 ms        | 1291 ms | 2066 ms | 3115 ms | 1,000      |

**What this tells us, internally:**

- **Cache is doing real work.** A cold single request (633 ms) vs. a warm p50
  under 100-connection load (15 ms) is a ~42x drop. This is the single biggest
  win in the whole test suite.
- **Replicas mainly buy you tail-latency protection, not raw throughput.**
  1→3 replicas moved req/sec by only **+1.2%** (3047.8 → 3084.8), but cut
  p97.5 latency by **~53%** (211 ms → 100 ms). Throughput staying flat while
  concurrency triples is a signal that something _other_ than app CPU/replica
  count is the ceiling (see Section 4).
- **The write path is the outlier.** POST `/shorten` is ~34x lower throughput
  than the warm GET path (102 vs. 3450 req/s) and has a **wildly unstable**
  tail: stdev (476 ms) is larger than the average (466 ms), p99 is 2 seconds,
  and max hits 3.1 seconds. Note this ran at 50 connections, not 100, so it's
  even more concerning that it's this much slower under _lighter_ load.

---

## 2. File 2 (`loadtest-results1.txt`) — internal comparison

### 2a. Low concurrency (10 connections, 10s) — baseline read path

| Test                  | Req/sec avg | p50          | p97.5 | Total reqs |
| --------------------- | ----------- | ------------ | ----- | ---------- |
| Cold (single request) | —           | **99.19 ms** | —     | 1          |
| Warm, all 3 replicas  | 2805.4      | 6 ms         | 14 ms | 28,048     |
| Warm, 1 replica only  | 2304.6      | 6 ms         | 14 ms | 23,044     |
| Warm, 3 replicas      | 2436.6      | 6 ms         | 16 ms | 24,360     |

- Cold vs. warm: 99.19 ms → 6 ms p50 is a ~16x improvement — smaller than
  File 1's cold delta, but still substantial, and consistent with "cache
  hit is fast" being true regardless of key.
- 1 vs. 3 replicas at low concurrency: p50 is **identical** (6 ms) and p97.5
  is basically flat (14 ms vs. 16 ms). At only 10 connections, there isn't
  enough contention for replica count to matter — this is expected and not a
  red flag, it's just a low-stress test.

### 2b. High concurrency, cold-cache scenario (100 connections, 15s)

| Test           | Req/sec avg | p50   | p97.5 | p99    | Max         | Total reqs |
| -------------- | ----------- | ----- | ----- | ------ | ----------- | ---------- |
| 3 replicas     | 3898.34     | 18 ms | 65 ms | 84 ms  | **400 ms**  | 59,000     |
| 1 replica only | 2984.4      | 20 ms | 62 ms | 279 ms | **6596 ms** | 45,000     |

- **This is the most important pair of numbers in the whole dataset.**
  Dropping to 1 replica under real concurrency + cold cache doesn't just
  slow things down modestly — the **max latency balloons from 400 ms to
  6.6 seconds** (16.5x), and p99 nearly quadruples (84 ms → 279 ms).
  Meanwhile req/sec drops ~23% (3898 → 2984).
- **A subtler finding:** even the "good" 3-replica run shows req/sec at the
  1st and 2.5th percentile of **0** — meaning at least one full second during
  that test had zero completed requests. That's a stall, not just slowness,
  and it's happening even with all replicas up. Worth investigating (GC
  pause? connection pool exhaustion? cache stampede right after flush?).

---

## 3. Cross-file comparison (with caveats stated up front)

### Valid comparisons (same concurrency, so worth comparing)

File 1's warm-cache 100-conn test and File 2's cold-cache 100-conn tests both
ran at 100 connections, so concurrency is matched — though one is warm and the
other cold/mixed, so this is still not a clean A/B:

|             | File 1, warm, 100 conn | File 2, cold-cache, 3 replicas, 100 conn |
| ----------- | ---------------------- | ---------------------------------------- |
| Req/sec avg | 3450.07                | 3898.34                                  |
| p50         | 15 ms                  | 18 ms                                    |
| p97.5       | 60 ms                  | 65 ms                                    |

These are close enough to suggest the app handles 100-connection load
reasonably consistently across both routes/keys, which is a mild positive
signal — but see caveat below on why this still isn't proof.

### The qualitative pattern that _does_ replicate across both files

Even though absolute numbers aren't comparable, the **shape** of the
replica-scaling effect is consistent in both files:

> Adding replicas barely moves throughput, but substantially shrinks the tail
> (p97.5/p99/max). This held at 100 conn in File 1 (p97.5: 211→100 ms) and at
> 100 conn in File 2 (max: 6596→400 ms). Seeing the same _pattern_ emerge
> independently in two different tests, on two different keys, is a much
> stronger claim than either single result alone — this is the one
> genuinely reasonable cross-file conclusion.

### Comparisons that are **not** reasonable to draw, and why

| Tempting comparison                                                                                                             | Why it's invalid                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "File 1 cold request (633 ms) is way slower than File 2's (99 ms), so key `0635426` is a slow path"                             | Different keys, different first-touch state (DB index warmth, connection pool state at time of test, possibly different long-URL payload size). No isolation of variables — could just be run-to-run noise or environment state, not a code issue. |
| "File 2's 10-conn throughput (2805 req/s) is lower than File 1's 100-conn throughput (3450 req/s), so File 1's setup is faster" | Different connection counts. Lower concurrency naturally caps throughput below what higher concurrency can reach — this is a concurrency artifact, not a performance difference.                                                                   |
| "POST is worse than GET" (true) but comparing exact multiples                                                                   | POST ran at 50 connections vs. GET's 100 — the throughput gap would need to be re-measured at matched concurrency to state a precise multiplier with confidence.                                                                                   |

---

## 4. Bottlenecks identified

1. **Write path (`POST /shorten`) is the primary bottleneck.** ~34x lower
   throughput than reads, with a highly unstable tail (p99 2s, max 3.1s,
   stdev > mean). Likely causes: synchronous uniqueness/collision check
   against the DB before insert, synchronous cache invalidation on write, or
   lock contention on a shared counter/sequence.
2. **Single-replica failure mode is severe under real concurrency.** At 100
   connections with a cold cache, 1 replica produced a 6.6-second max latency
   vs. 400 ms with 3 replicas. If replica count ever drops in production
   (deploy rollout, autoscaler lag, an instance crash), users could see
   multi-second stalls.
3. **Throughput doesn't scale with replica count.** Only +1–30% throughput
   gain going 1→3 replicas despite 3x the compute, across both files. This
   points to a **shared downstream bottleneck** (Redis, DB connection pool,
   or the load balancer/network path) rather than app-tier CPU as the
   limiting factor.
4. **Full-second stalls even with all replicas up** (0 req/sec at low
   percentiles in the File 2 100-conn/3-replica test). This suggests brief
   total blocking events — GC pauses, connection pool exhaustion, or a cache
   stampede right after a flush — independent of replica count.
5. **Unexplained cold-latency variance between keys** (633 ms vs. 99 ms).
   Not yet root-caused; could be legitimate (different payload/redirect
   target) or could indicate an inconsistent code path for certain keys.

## 5. Strengths / plus points

1. **Cache hit path is fast and reliable.** Sub-20ms p50 under load in every
   warm-cache test, in both files.
2. **Replica scaling meaningfully protects worst-case latency**, even when it
   doesn't linearly scale throughput — that's a real reliability/SLA win
   (protects your p99, which is usually what users and on-call actually feel).
3. **No crashes or non-200s reported** across any test — the system stayed
   up and correct under load, including at 100 connections cold.
4. **The pattern replicated across two independent test runs**, which is
   more convincing evidence than a single test, even with the concurrency
   mismatch.

## 6. Future improvements

- **Profile and fix `/shorten`.** Trace the write path end-to-end (DB insert,
  uniqueness check, cache invalidation) to find where the 400–3000ms is
  going; consider making cache invalidation async and generating short codes
  without a blocking collision-check round trip.
- **Re-run with a controlled test matrix**: fix connection count and
  duration, vary only cache-state or replica-count one at a time, and use the
  _same_ target key across comparable tests. This turns "directional" results
  into defensible ones.
- **Investigate the zero-throughput stall seconds** with APM/tracing
  (OpenTelemetry, or simple GC/connection-pool metrics) to find out if it's
  GC, pool exhaustion, or a cache stampede.
- **Find the real throughput ceiling.** Since replicas aren't scaling
  throughput, profile Redis and the DB connection pool under the 100-conn
  test to see which one saturates first; consider Redis read replicas or a
  larger connection pool if that's the cap.
- **Add a bound on write-path latency** — timeouts/circuit breakers so a
  slow write can't tail out to 3+ seconds; fail fast and retry instead.
- **Add longer soak tests** (5–10 minutes, not 10–15s) to catch degradation
  or memory growth that short bursts won't reveal.
- **Standardize test setup** (same key, same payload size, same warm-up
  procedure) so cold-cache numbers are comparable run over run.
- **Consider cache pre-warming** for high-traffic short codes to reduce how
  often the cold path is hit at all in production.
