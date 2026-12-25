import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-arrival-rate',
      startRate: 100,
      timeUnit: '1s',
      preAllocatedVUs: 100,
      maxVUs: 2000,
      stages: [
        { target: 500,  duration: '20s' },
        { target: 2000, duration: '30s' },
        { target: 5000, duration: '30s' }, // ramp 2000 → 5000
        { target: 5000, duration: '60s' }, // hold 5000/s
        { target: 10000, duration: '30s' }, // ramp 5000 → 10000
        { target: 10000, duration: '60s' }, // hold 10000/s
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<100'],
  },
};

export default function () {
  const id = (__ITER % 3) + 1; // ids you've created
  const nocache = __ENV.NOCACHE === '1' ? '?nocache=1' : ''
  const base = __ENV.BASE_URL || 'http://localhost:30080';
  const res = http.get(`${base}/items/${id}${nocache}`);

  check(res, { 'status is 200': (r) => r.status === 200 });
}