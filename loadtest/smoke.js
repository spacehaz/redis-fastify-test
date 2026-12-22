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
        { target: 500, duration: '20s' },
        { target: 2000, duration: '30s' },
        { target: 5000, duration: '30s' },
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
  const res = http.get(`http://localhost:3000/items/${id}${nocache}`)

  check(res, { 'status is 200': (r) => r.status === 200 });
}