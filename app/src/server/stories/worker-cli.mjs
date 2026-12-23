/**
 * native story worker CLI(PLAN_ai-story-live-generation §4.8·§11). 의존성 0, 인자 0.
 * 컨테이너 안에서 `node --env-file=<앱 env> src/server/stories/worker-cli.mjs`로 1회 실행하고, 고정 내부 주소의 route를 부른다.
 * - route 호출 한 번이 job 하나다. 결과가 none·closed·failed가 아니면 이어서 부르되, 시작 후 20초가 지나면 새 호출을 시작하지 않는다.
 *   모든 호출이 시작부터 100초인 시한 하나를 함께 쓴다.
 * - 통계는 한 줄로 합친다. expired·enqueued는 합계, result는 실제로 처리한 마지막 job의 결과다(처리한 job이 없으면 none·closed).
 *   중간 호출이 하나라도 실패하면 앞서 처리한 결과가 있어도 전체를 실패로 알린다.
 * - 직접 실행할 때만 process.env·global fetch로 동작한다. import만으로는 아무것도 하지 않는다.
 * - stdout에는 검증한 통계 JSON 한 줄만, 실패는 고정 stderr 한 줄과 exit 1이다. token은 출력하지 않는다.
 */
import { pathToFileURL } from "node:url";

const WORKER_URL = "http://127.0.0.1:3000/internal/story-worker";
const TIMEOUT_MS = 100_000;
const START_WINDOW_MS = 20_000;
const TOKEN = /^[0-9a-f]{64}$/;
const RESULTS = ["closed", "none", "skipped", "failed", "succeeded"];
const FAIL_LINE = "story-worker: unavailable\n";

const count = (value) => Number.isSafeInteger(value) && value >= 0;

/** 정확한 {expired, enqueued, result}만 받는다. */
function parseStats(text) {
  let stats;
  try {
    stats = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof stats !== "object" || stats === null || Array.isArray(stats)) return null;
  const keys = Object.keys(stats);
  if (keys.length !== 3 || !keys.includes("expired") || !keys.includes("enqueued") || !keys.includes("result")) return null;
  if (!count(stats.expired) || !count(stats.enqueued) || !RESULTS.includes(stats.result)) return null;
  return stats;
}

export async function runStoryWorkerCli({ env, request, stdout, stderr, now = () => performance.now() }) {
  const token = env.POD_STORY_WORKER_TOKEN;
  if (typeof token !== "string" || !TOKEN.test(token)) {
    stderr.write(FAIL_LINE);
    return 1;
  }
  try {
    const startedAt = now();
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const total = { expired: 0, enqueued: 0, result: null };
    let idle = false;
    let failed = false;
    do {
      const response = await request(WORKER_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        redirect: "error",
        signal,
      });
      const text = await response.text();
      const stats = response.status === 200 ? parseStats(text) : null;
      if (stats === null) {
        stderr.write(FAIL_LINE);
        return 1;
      }
      total.expired += stats.expired;
      total.enqueued += stats.enqueued;
      idle = stats.result === "none" || stats.result === "closed";
      // 공급자 장애 때 대기 job이 줄줄이 실패해 비용 상한을 채우지 않게 그 회차를 멈춘다.
      failed = stats.result === "failed";
      if (!idle || total.result === null) total.result = stats.result;
    } while (!idle && !failed && now() - startedAt < START_WINDOW_MS);
    stdout.write(`${JSON.stringify(total)}\n`);
    return 0;
  } catch {
    stderr.write(FAIL_LINE);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runStoryWorkerCli({ env: process.env, request: (url, init) => fetch(url, init), stdout: process.stdout, stderr: process.stderr });
}
