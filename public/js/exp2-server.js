/**
 * Exp 2's link to the server (user, 2026-12-22: "hook up the backend table recording in
 * mostly the same form of the previous one"). The tables are Exp 2's own (server.js,
 * exp2_*), in the form of Exp 1's: a subject row, one row per logged screen, the element
 * mapping of every block, the reflection after each part, and at the end the bonus, the
 * Workbench action log and the whole session file. Each screen's row carries the
 * Workbench right after it, every box and element with its position (SortTable.layout).
 *
 * Off until start() is called; the runner calls it only for real participants (the
 * config's "participants", which test mode drops). Requests go out one at a time, in
 * order, each tried three times; a failure is logged and the session goes on, as in Exp 1.
 */
const Exp2Server = (() => {
  let pid = null;
  let started = false;
  let startedAt = null;
  let queue = Promise.resolve();

  async function post(path, body, tries = 3) {
    for (let i = 1; i <= tries; i++) {
      try {
        const res = await fetch(`/api/exp2/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          keepalive: path !== "complete",  // the session file can exceed keepalive's 64 KB
        });
        if (res.ok) return res.json();
        throw new Error(`HTTP ${res.status}`);
      } catch (err) {
        if (i === tries) { console.error(`[exp2] could not save ${path}:`, err); return null; }
        await new Promise((r) => setTimeout(r, 500 * i));
      }
    }
    return null;
  }

  /** Queue a request behind the earlier ones (the first is start); resolves when done or failed. */
  function send(path, body) {
    if (!started) return Promise.resolve(null);
    queue = queue.then(() => (pid ? post(path, { pid, ...body }) : null));
    return queue;
  }

  const prolificParams = () => {
    const q = new URLSearchParams(location.search);
    return { PROLIFIC_PID: q.get("PROLIFIC_PID"), STUDY_ID: q.get("STUDY_ID"), SESSION_ID: q.get("SESSION_ID") };
  };

  return {
    /** True from start() on: the runner saves everything after that. */
    get active() { return started; },
    get pid() { return pid; },
    /**
     * Make the subject row (after consent). Doesn't wait: what is saved meanwhile queues
     * behind it. ?pid=test-alice sets the id, as in Exp 1.
     */
    start({ mode, config, blockOrder }) {
      started = true;
      startedAt = Date.now();
      queue = queue.then(async () => {
        const data = await post("start", {
          prolific: prolificParams(),
          forcedPid: new URLSearchParams(location.search).get("pid"),
          mode, config, blockOrder,
          userAgent: navigator.userAgent,
          viewport: `${innerWidth}x${innerHeight}`,
        });
        pid = data?.pid ?? null;
        if (!pid) console.error("[exp2] no session on the server: nothing will be saved");
      });
      return queue;
    },
    /** Resolves once everything queued so far is sent (before leaving for Prolific). */
    flush: () => queue,
    trial: (row) => send("trial", row),
    mappings: (blockNum, blockCondition, mappings) => send("element-mapping", { blockNum, blockCondition, mappings }),
    reflection: (part, reflection) => send("reflection", { part, reflection }),
    complete: ({ terminated, bonus, workbenchEvents, session }) => send("complete", {
      totalTimeMs: startedAt ? Date.now() - startedAt : null, terminated, bonus, workbenchEvents, session,
    }),
    debriefed: () => send("debriefed", {}),
  };
})();
