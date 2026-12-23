# k6 load test results

Script: `loadtest/smoke.js` — `ramping-arrival-rate`, `startRate: 100`,
stages 500/s (20s) → 2000/s (30s) → 5000/s (30s), `preAllocatedVUs: 100`,
`maxVUs: 2000`, total ~80s. Run from the laptop.
Metrics recorded in `http_req_duration` / `http_request_duration_seconds`
(server-side `reply.elapsedTime`). Thresholds: `p(95)<100` ms, `http_req_failed<1%`.

## Comparison (2026-12-23 runs)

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
