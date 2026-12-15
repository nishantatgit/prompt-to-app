import { SERVER_AWAY, UNREACHABLE, errorMessage } from "./errors.js";
import { visitorId } from "./visitor.js";

const API_BASE = import.meta.env.VITE_API_URL || "";
const VISITOR = { "X-Vyskar-Visitor": visitorId() };

// An error with `unreachable` set means Vyskar could not be reached for now,
// so asking again later may work, such as when polling a build.
function unreachable(message) {
  const error = new Error(message);
  error.unreachable = true;
  return error;
}

async function request(path, options) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, options);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw unreachable(UNREACHABLE);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = errorMessage(body, res.status);
    throw message === SERVER_AWAY ? unreachable(message) : new Error(message);
  }
  return body;
}

// With app and editKey, changes that app instead of building a new one.
// A new app's response carries its edit_key.
export async function startBuild({ prompt, provider, apiKey, app, editKey, answers }) {
  const body = await request("/api/build", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...VISITOR },
    body: JSON.stringify({
      prompt,
      provider,
      api_key: apiKey || null,
      app: app || null,
      edit_key: editKey || null,
      answers: answers || [],
    }),
  });
  if (!body?.job_id) throw new Error("The server did not return a job id.");
  return body;
}

// How long one look at a build may take. A phone that switches networks or
// wakes from sleep can leave a request hanging with no answer and no error,
// and the build page waits on it before asking again, so the steps would
// freeze with no sign that anything is wrong. After this long the look counts
// as "can't reach Vyskar", and the page says so and asks again.
export const JOB_TIMEOUT_MS = 15000;

export async function getJob(jobId, timeoutMs = JOB_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = await request(`/api/jobs/${encodeURIComponent(jobId)}`, {
      signal: controller.signal,
    });
    // Cut off while reading the answer: request() reads that as an empty body.
    if (controller.signal.aborted) throw unreachable(UNREACHABLE);
    return body;
  } catch (error) {
    if (controller.signal.aborted) throw unreachable(UNREACHABLE);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// The photo of a finished build's live app, or '' when there is none.
export function screenshotUrl(job) {
  return job?.screenshot_url ? `${API_BASE}${job.screenshot_url}` : "";
}

export function cancelJob(jobId) {
  return request(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
}

// Whether free builds are on, and how many this browser has left.
export function getTrial() {
  return request("/api/trial", { headers: VISITOR });
}

// Whether the server turns speech into text (Sarvam).
export function getVoice() {
  return request("/api/voice");
}

// A WAV recording in, English text out.
export function transcribe(wav) {
  return request("/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": "audio/wav" },
    body: wav,
  });
}

// Bought builds: whether buying is on, the packs, and this browser's balance.
export function getCredits() {
  return request("/api/credits", { headers: VISITOR });
}

export function createOrder(pack) {
  return request("/api/credits/order", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...VISITOR },
    body: JSON.stringify({ pack }),
  });
}

// Razorpay's proof of payment; the server checks it before adding builds.
export function verifyPayment(proof) {
  return request("/api/credits/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...VISITOR },
    body: JSON.stringify(proof),
  });
}

// Bring bought builds to this browser with the payment ID from the receipt.
export function restoreBuilds(paymentId) {
  return request("/api/credits/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...VISITOR },
    body: JSON.stringify({ payment_id: paymentId }),
  });
}

// Feedback, optionally about one build. Real feedback on free builds can
// earn more builds once; the reply says how many.
export function sendFeedback({ jobId, rating, message, email }) {
  return request("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...VISITOR },
    body: JSON.stringify({
      job_id: jobId || null,
      rating: rating || null,
      message: message || "",
      email: email || null,
    }),
  });
}

export function joinWaitlist(email) {
  return request("/api/waitlist", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...VISITOR },
    body: JSON.stringify({ email }),
  });
}

// One or two questions worth asking before building, often none. Never
// holds up a build: a slow or failed answer means no questions.
export async function getQuestions({ prompt, provider, apiKey }, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = await request("/api/clarify", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...VISITOR },
      body: JSON.stringify({ prompt, provider, api_key: apiKey || null }),
      signal: controller.signal,
    });
    return Array.isArray(body?.questions) ? body.questions : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// Whether the server sends push notifications, and the key to subscribe with.
export function getPush() {
  return request("/api/push");
}

// Have the server push this browser when the job finishes.
export function watchJobWithPush(jobId, subscription) {
  return request("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ job_id: jobId, subscription }),
  });
}
