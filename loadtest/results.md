# k6 load test results

Script: `loadtest/smoke.js` — `ramping-arrival-rate`, `startRate: 100`,
stages ramp 100→500/s (20s) → 2000/s (30s) → 5000/s (30s), and for the 10k runs
continued with hold 5000/s (60s) → 10000/s (30s) → hold 10000/s (60s) (6 stages,
3m50s). `preAllocatedVUs: 100`, `maxVUs: 2000`. Run from the laptop against
`http://localhost:30080` (`__ENV.BASE_URL`).
Metrics recorded in `http_req_duration` / `http_request_duration_seconds`
(server-side `reply.elapsedTime`). Thresholds: `p(95)<100` ms, `http_req_failed<1%`.

## Comparison (2026-12-24 runs — k8s NodePort, load-balanced)

| Case | Target path | iterations | rate | p50 | p90 | p95 | avg | max | failed | dropped | VUs max |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 5. CACHE · k8s NodePort #1 | Redis | 148,455 | 1856/s | 287µs | 546µs | **758µs** ✓ | 416µs | 87.63ms | 0% | 40 | 112 / 100 |
| 6. CACHE · k8s NodePort #2 | Redis | 148,495 | 1856/s | 295µs | 546µs | **764µs** ✓ | 393µs | 72.62ms | 0% | 0 | 100 / 100 |
| 7. CACHE · k8s NodePort #3 | Redis | 148,496 | 1856/s | 298µs | 576µs | **792µs** ✓ | 392µs | 28.94ms | 0% | 0 | 100 / 100 |
| 8. NOCACHE · k8s NodePort | Postgres | 148,496 | 1856/s | 343µs | 577µs | **796µs** ✓ | 459µs | 66.18ms | 0% | 0 | 100 / 100 |
| 9. CACHE · k8s NodePort · 10k | Redis | 1,272,831 | 5534/s | 336µs | 868µs | **1.6ms** ✓ | 806µs | 88.01ms | 0% | 658 (0.05%) | 91 / 294 |
| 10. NOCACHE · k8s NodePort · 10k | Postgres | 1,077,325 | 4676/s | 2.78ms | 329.64ms | **381.78ms** ✗ | 125.72ms | 777.74ms | 0% | 196,109 (15.4%) | 2000 / 2000 |

Cases 5–9 pass both thresholds; case 10 fails `p(95)<100`.

**Key finding 1 (path):** the 2026-12-23 NOCACHE failure
(p95 814ms, 19% dropped) was **not Postgres saturation** — it was
`kubectl port-forward` (single-pod tunnel, itself the bottleneck). Through the
NodePort path with load spread across replicas, NOCACHE at 5k dropped from 814ms
to **0.8ms** with zero dropped iterations.

**Key finding 2 (10k, CACHE vs NOCACHE):** at 5k the two paths are nearly
identical (avg 392–416µs vs 459µs; the ~50–70µs gap is the Postgres round-trip
on a trivial query). At 10k they diverge sharply: **CACHE passes** (p95 1.6ms,
0.05% dropped, ~2.5 cores total across 10 pods) while **NOCACHE fails**
(p95 382ms, 15.4% dropped, VU cap exhausted, peak avg ~3.9 cores across 10
pods with HPA pinned at maxReplicas 10). At 10k/s the DB-backed path is the
first to saturate the app's CPU budget. Suspected mechanism (unproven): load
landed unevenly on 3 of 10 pods (only those were busy in `kubectl top`), those
pods hit their 500m CPU limit and got throttled, latency spiked, k6 ran out of
VUs and dropped 15% of iterations. See case 10 notes for details and next tests.

### Test conditions (2026-12-24)

- kind cluster `app` recreated with `kind/kind.yml` (`extraPortMappings`:
  host 30080 → node 30080). Same manifests reapplied. New Service
  `app-nodeport` (`NodePort`, port 3000 → nodePort 30080, selector `app=app`).
- Path: k6 (laptop) → `http://localhost:30080` → kind port mapping → kube-proxy
  NodePort → **both** app replicas (verified: `endpoints app-nodeport` lists two
  pod IPs). No port-forward.
- Runs 5–8 were executed back-to-back without waiting for scale-down, so replica
  counts differ per run (from `kubectl get hpa` history): run 5 started on 2
  replicas and scaled to 3 (CPU 61→97%); run 6 ran on 3; run 7 started on 3
  (64%, 67%) and scaled to 4; run 8 (NOCACHE) ran on 4 replicas (CPU 30–40%).
  **Not a perfectly controlled comparison** — pin replicas or wait for
  scale-down before benchmarking.
- **Case 9 (10k CACHE):** 6-stage script, 3m50s, ramp to 5000 + 60s hold + ramp
  to 10000 + 60s hold. Expected iterations for the stage plan ≈ 1,273,500;
  observed 1,272,831 + 658 dropped — full 10k/s sustained for 60s. Started from
  2 replicas; HPA stepped 2 → 4 → 5 → 6 → 8 → 10 (CPU 93%, 72%, 69%, 96%, 106%,
  125% of the 200m request) and then sat at **maxReplicas: 10** (it would have
  wanted ~21 at 125%). ~250m CPU/pod average × 10 ≈ 2.5 CPU cores total for the
  app; the 500m limit was not hit (no throttling signature in p95).
  (Originally mislabeled NOCACHE here — corrected: this is the CACHE run.)
- **Case 10 (10k NOCACHE — FAILED):** same 6-stage script. 1,077,325 completed
  + 196,109 dropped = 1,273,434 ≈ the full plan, so load was offered for the
  whole 3m50s. `p(95)` 381.78ms ✗; `http_req_failed` 0% (all 200s); median
  2.78ms vs p90 329.64ms (bimodal — a subset of requests stuck); max 777.74ms.
  k6 hit its VU ceiling: `Insufficient VUs, reached 2000 active VUs` (vus_max
  2000/2000). At 125ms avg latency 10k/s needs ~1,250 VUs, and spikes need
  ~3,800, so the 2,000-VU cap converted slowness into 15.4% dropped iterations.
  HPA stepped 2 → 4 → 6 → 10 (165%, 109%, 132% → capped), then 193%, 156%,
  124%, 123%, 102% — pinned at maxReplicas 10. Peak average pod CPU 193% of
  200m = ~386m vs the 500m limit. `kubectl top` snapshot during/after the run:
  only **3 of 10 pods busy** — pqlkq 322m/56Mi, 9pzxk 194m/56Mi, 559bb
  163m/42Mi; other pods 5–13m/37–42Mi; total app CPU ~730m (node nowhere near
  saturated); postgres-0 68m/40Mi, redis 11m/9Mi (idle baseline).
  **Suspected cause (not proven):** HTTP keep-alive connections are pinned by
  kube-proxy DNAT at connect time — VUs created early in the run stay on the
  pods that existed then; pods added by HPA mid-run get little traffic. The
  busy pods hit the 500m CPU limit → CFS throttling → hundreds-of-ms latency
  spikes → k6 VU pool exhausts → dropped load. Newer pods sit idle at 37–42Mi.
  Not yet measured: per-pod throttling counters (`cpu.stat`), during-run CPU
  for redis/postgres, laptop CPU (k6 at 2000 VUs shares the machine with the
  Docker Desktop VM running kind). First test to run: pre-scale app to 10
  replicas (patch HPA minReplicas=10) so all pods exist before the ramp.
- Runs 5–8 used a *linear ramp* plan (100→500→2000→5000) with no hold stage:
  avg arrival rate ~1856/s and 5000/s only touched at the very end, so their
  aggregate p95 reflects mostly low-rate stages. Case 9 added explicit holds
  (5000 for 60s, 10000 for 60s), so its numbers include sustained peak rates.
- `postgres-0` CPU during a run was not captured (only `kubectl top` snapshots
  around the runs: case 5–8 postgres 30Mi, app pods ~6m CPU / 38–53Mi; case 9
  postgres 3m CPU / 39Mi, app pods 5–19m CPU / 39–52Mi; case 10 postgres
  68m CPU / 40Mi, redis 11m / 9Mi, app pods 5–322m CPU / 37–56Mi).

### Raw outputs (2026-12-24)

#### 5. CACHE · k8s NodePort #1

```
checks_total.......: 148455  1855.648091/s
checks_succeeded...: 100.00% 148455 out of 148455
http_req_duration..: avg=416.12µs min=135µs    med=287µs   max=87.63ms p(90)=546µs    p(95)=758µs
http_req_failed....: 0.00%  0 out of 148455
dropped_iterations.: 40      0.499989/s
iteration_duration.: avg=449.41µs min=149.41µs med=306.83µs max=87.72ms p(90)=618.98µs p(95)=872.79µs
vus................: 2       min=0 max=9
vus_max............: 112     min=100 max=112
data_received......: 29 MB   359 kB/s
data_sent..........: 12 MB   145 kB/s
THRESHOLDS: both ✓
```

#### 6. CACHE · k8s NodePort #2

```
checks_total.......: 148495  1856.161143/s
checks_succeeded...: 100.00% 148495 out of 148495
http_req_duration..: avg=393.34µs min=141µs    med=295µs   max=72.62ms p(90)=545.6µs  p(95)=764µs
http_req_failed....: 0.00%  0 out of 148495
iteration_duration.: avg=427.19µs min=156.66µs med=315µs   max=72.69ms p(90)=617.2µs  p(95)=873.84µs
vus................: 14      min=0 max=14
vus_max............: 100     min=100 max=100
data_received......: 29 MB   360 kB/s
data_sent..........: 12 MB   145 kB/s
THRESHOLDS: both ✓
```

#### 7. CACHE · k8s NodePort #3

```
checks_total.......: 148496  1856.185545/s
checks_succeeded...: 100.00% 148496 out of 148496
http_req_duration..: avg=391.8µs  min=141µs    med=298µs   max=28.94ms p(90)=576µs    p(95)=792µs
http_req_failed....: 0.00%  0 out of 148496
iteration_duration.: avg=426.25µs min=155.83µs med=317.91µs max=28.96ms p(90)=665.79µs p(95)=912.04µs
vus................: 2       min=0 max=3
vus_max............: 100     min=100 max=100
data_received......: 29 MB   360 kB/s
data_sent..........: 12 MB   145 kB/s
THRESHOLDS: both ✓
```

#### 8. NOCACHE · k8s NodePort

```
checks_total.......: 148496  1856.182273/s
checks_succeeded...: 100.00% 148496 out of 148496
http_req_duration..: avg=459.42µs min=177µs    med=343µs   max=66.18ms p(90)=577µs    p(95)=796µs
http_req_failed....: 0.00%  0 out of 148496
iteration_duration.: avg=492.8µs  min=192.66µs med=367.2µs max=66.23ms p(90)=646.04µs p(95)=883.16µs
vus................: 3       min=0 max=6
vus_max............: 100     min=100 max=100
data_received......: 29 MB   360 kB/s
data_sent..........: 13 MB   163 kB/s
THRESHOLDS: both ✓
```

#### 9. CACHE · k8s NodePort · 10k (6 stages, 3m50s)

```
checks_total.......: 1272831 5534.07937/s
checks_succeeded...: 100.00% 1272831 out of 1272831
http_req_duration..: avg=806.09µs min=135µs    med=336µs   max=88.01ms p(90)=868µs    p(95)=1.6ms
http_req_failed....: 0.00%  0 out of 1272831
dropped_iterations.: 658     2.860886/s
iteration_duration.: avg=831.9µs  min=148.75µs med=359.79µs max=88.04ms p(90)=904.04µs p(95)=1.64ms
vus................: 7       min=0 max=91
vus_max............: 294     min=100 max=294
data_received......: 247 MB  1.1 MB/s
data_sent..........: 99 MB   432 kB/s
running: 3m50s+ (max duration 4m20s incl. graceful stop)
THRESHOLDS: both ✓
```

At 10k/s the median is unchanged from 5k (336µs) and only the tail grows
(p95 0.8ms → 1.6ms, max 66ms → 88ms); 0 failed, 658 dropped (0.05%) from k6's
VU pool during latency spikes. Bottleneck at 10k is app CPU spread over 10 pods
(HPA at maxReplicas), not Postgres/Redis — see note under test conditions.

#### 10. NOCACHE · k8s NodePort · 10k (6 stages, 3m50s) — FAILED

```
WARN[0162] Insufficient VUs, reached 2000 active VUs and cannot initialize more  executor=ramping-arrival-rate scenario=ramp

checks_total.......: 1077325 4676.306058/s
checks_succeeded...: 100.00% 1077325 out of 1077325
http_req_duration..: avg=125.72ms min=163µs    med=2.78ms   max=777.74ms p(90)=329.64ms p(95)=381.78ms ✗
http_req_failed....: 0.00%  0 out of 1077325
dropped_iterations.: 196109  851.243315/s
iteration_duration.: avg=125.75ms min=178.16µs med=2.84ms   max=777.76ms p(90)=329.67ms p(95)=381.8ms
vus................: 1829    min=0 max=2000
vus_max............: 2000    min=100 max=2000
data_received......: 209 MB  906 kB/s
data_sent..........: 95 MB   412 kB/s
running (3m50.4s), 0000/2000 VUs, 1077325 complete and 0 interrupted
THRESHOLDS: http_req_duration ✗ p(95)=381.78ms ; http_req_failed ✓ 0.00%
```

`kubectl top pods` snapshot around the run (15:36:51):

```
app-69c6f667b8-2742r     5m           56Mi
app-69c6f667b8-559bb     163m         42Mi
app-69c6f667b8-5965t     5m           37Mi
app-69c6f667b8-9pzxk     194m         56Mi
app-69c6f667b8-ccq98     11m          42Mi
app-69c6f667b8-drkkc     6m           37Mi
app-69c6f667b8-pqlkq     322m         56Mi
app-69c6f667b8-tr75t     13m          42Mi
app-69c6f667b8-vfcjd     5m           37Mi
app-69c6f667b8-z5pfj     5m           37Mi
postgres-0               68m          40Mi
redis-6fd5b956db-v8wwr   11m          9Mi
```

HPA history (`kubectl get hpa app` loop): 2 → 4 (165%) → 6 (109%) → 10 (132%),
then 193%, 156%, 124%, 123%, 102% at REPLICAS 10 (maxReplicas). Median 2.78ms
vs p90 330ms = bimodal: most requests fine, a subset queued behind CPU-limited
pods. Only 3 of 10 pods busy; suspected keep-alive DNAT pinning + 500m CPU
limit throttling; k6 VU cap 2000 turned latency spikes into 15.4% dropped.

## Superseded comparison (2026-12-23 runs — port-forward)

> **Warning:** Cases 1 and 3 below were run through `kubectl port-forward
> svc/app`, which pins every request to a **single pod** and is itself a
> throughput/latency bottleneck. They do not measure the service's capacity
> and are kept only as history. The case 1 "Postgres saturation" conclusion was
> wrong — see the 2026-12-24 results above.

| Case | Target path | iterations | rate | p50 | p90 | p95 | avg | max | failed | dropped | VUs max |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1. NOCACHE · k8s | Postgres | 120,178 | 1493/s | 1.03ms | 774.99ms | **814.19ms** ✗ | 277.01ms | 3.31s | 0% | 28,317 (19%) | 2000 / 2000 |
| 2. NOCACHE · compose | Postgres | 148,494 | 1856/s | 309µs | 631µs | **939µs** ✓ | 417.64µs | 19.19ms | 0% | 0 | 39 / 100 |
| 3. CACHE · k8s | Redis | 148,117 | 1851/s | 789µs | 2.06ms | **8.77ms** ✓ | 2.32ms | 132.71ms | 0% | 378 (0.25%) | 365 / 365 |
| 4. CACHE · compose | Redis | 148,494 | 1856/s | 260µs | 580µs | **890µs** ✓ | 369.91µs | 32.21ms | 0% | 0 | 3 / 100 |

Threshold `p(95)<100ms` crossed only in case 1.

## Test conditions

- **k8s (cases 1, 3):** kind cluster `app`, 1 node (`app-control-plane`),
  k8s v1.37, Docker Desktop 8 CPU / 8 GB. 2 app replicas but
  `kubectl port-forward svc/app 3000:3000` pins to **one** pod (other replica
  got no traffic). Limits: app 500m CPU / 512Mi, postgres 1 CPU / 512Mi,
  redis 500m / 256Mi; requests: app 200m/128Mi, postgres 250m/256Mi,
  redis 100m/64Mi. Path: k6 → localhost → port-forward → kube-apiserver →
  Service → pod.
- **compose (cases 2, 4):** `docker compose up`, app + postgres + redis
  containers, no CPU limits, app published on `localhost:3000`. Path:
  k6 → localhost → docker port-proxy → container.

## 1. NOCACHE · k8s

```
checks_total.......: 120178  1493.205739/s
checks_succeeded...: 100.00% 120178 out of 120178
http_req_duration..: avg=277.01ms min=438µs    med=1.03ms max=3.31s p(90)=774.99ms p(95)=814.19ms
http_req_failed....: 0.00%  0 out of 120178
http_reqs..........: 120178 1493.205739/s
dropped_iterations.: 28317  351.837332/s
iteration_duration.: avg=277.07ms min=459.45µs med=1.1ms  max=3.31s p(90)=775.05ms p(95)=814.23ms
vus................: 1982   min=0 max=2000
vus_max............: 2000   min=100 max=2000
data_received......: 23 MB  289 kB/s
data_sent..........: 11 MB  130 kB/s
running (1m20.5s), 0000/2000 VUs, 120178 complete and 0 interrupted
THRESHOLDS: http_req_duration ✗ p(95)=814.19ms ; http_req_failed ✓ 0.00%
```

Bimodal latency (median 1ms vs p90 775ms) = queueing on the DB path; VU cap
2000 reached → 28,317 dropped iterations.

## 2. NOCACHE · docker compose

```
checks_total.......: 148494  1856.197066/s
checks_succeeded...: 100.00% 148494 out of 148494
http_req_duration..: avg=417.64µs min=163µs    med=309µs   max=19.19ms p(90)=631µs    p(95)=939µs
http_req_failed....: 0.00%  0 out of 148494
http_reqs..........: 148494 1856.197066/s
iteration_duration.: avg=458.63µs min=177.91µs med=332.91µs max=22.52ms p(90)=728.62µs p(95)=1.07ms
vus................: 2      min=0 max=39
vus_max............: 100    min=100 max=100
data_received......: 29 MB  366 kB/s
data_sent..........: 13 MB  162 kB/s
running (1m20.0s), 0000/0100 VUs, 148494 complete and 0 interrupted
THRESHOLDS: both ✓
```

## 3. CACHE · k8s

```
checks_total.......: 148117  1851.068847/s
checks_succeeded...: 100.00% 148117 out of 148117
http_req_duration..: avg=2.32ms min=396µs med=789µs max=132.71ms p(90)=2.06ms p(95)=8.77ms
http_req_failed....: 0.00%  0 out of 148117
http_reqs..........: 148117 1851.068847/s
dropped_iterations.: 378     4.723995/s
iteration_duration.: avg=2.36ms min=413µs med=829.66µs max=132.85ms p(90)=2.13ms p(95)=8.8ms
vus................: 316    min=0 max=316
vus_max............: 365    min=100 max=365
data_received......: 29 MB  359 kB/s
data_sent..........: 11 MB  143 kB/s
running (1m20.0s), 0000/0375 VUs, 148117 complete and 0 interrupted
THRESHOLDS: both ✓
```

## 4. CACHE · docker compose

```
checks_total.......: 148494  1856.202797/s
checks_succeeded...: 100.00% 148494 out of 148494
http_req_duration..: avg=369.91µs min=142µs  med=260µs  max=32.21ms p(90)=580µs    p(95)=890µs
http_req_failed....: 0.00%  0 out of 148494
http_reqs..........: 148494 1856.202797/s
iteration_duration.: avg=408.48µs min=155.54µs med=278.83µs max=33.33ms p(90)=678.36µs p(95)=1.02ms
vus................: 2      min=0 max=3
vus_max............: 100    min=100 max=100
data_received......: 29 MB  366 kB/s
data_sent..........: 11 MB  143 kB/s
running (1m20.0s), 0000/0100 VUs, 148494 complete and 0 interrupted
THRESHOLDS: both ✓
```

## Older baseline (laptop Compose, earlier session, summary only)

- cached: p95 1.03ms, avg 365µs, 0 dropped, 100% ok
- NOCACHE: p95 1.29ms, avg 512µs, max 124ms, 338 dropped (0.23%), 100% ok

## Notes / caveats

- k8s CACHE vs compose CACHE: the gap is mostly the `port-forward` path (k6 →
  kubectl → kube-apiserver → Service → pod) and kind's nested container
  networking; compose goes through Docker's loopback publish directly.
- k8s NOCACHE saturation suspects: postgres CPU limit 1 core; `pg` pool max 10
  per pod; port-forward reaching only one of the two replicas.
- Compose had no CPU limits (all 8 Docker Desktop vCPUs).
- No raw k6 summary exports were saved for these runs; values here are copied
  from the terminal output. For future runs use
  `k6 run --summary-export=results/<name>.json loadtest/smoke.js`.
