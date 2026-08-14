#!/usr/bin/env node
/**
 * Load test script: cold cache, warm cache, and 1-replica vs 3-replica comparison.
 *
 * Requires: npm install autocannon --save-dev
 * Uses Node's built-in fetch (Node 18+) and child_process for docker-compose/redis-cli.
 *
 * Usage: node loadtest.js <shortcode>
 * Example: node loadtest.js aB3xY9k
 */

const { execSync } = require("child_process");
const fs = require("fs");
const autocannon = require("autocannon");

const shortcode = process.argv[2];
if (!shortcode) {
  console.error("Usage: node loadtest.js <shortcode>");
  console.error("Create one first via POST /api/v1/shorten");
  process.exit(1);
}

const BASE_URL = `http://localhost:8080/api/v1/${shortcode}`;
const CONNECTIONS = 100;
const DURATION = 15; // seconds
const RESULTS_FILE = "loadtest-results.txt";

let resultsLog = "";

function log(line = "") {
  console.log(line);
  resultsLog += line + "\n";
}

function logSection(title) {
  log(`\n===== ${title} =====`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function run(cmd) {
  return execSync(cmd, { stdio: "pipe" }).toString().trim();
}

async function singleRequestLatency(url) {
  const start = performance.now();
  const res = await fetch(url);
  await res.text(); // consume body
  const totalMs = performance.now() - start;
  return { status: res.status, totalMs };
}

function runAutocannon(url) {
  return new Promise((resolve, reject) => {
    const instance = autocannon(
      {
        url,
        connections: CONNECTIONS,
        duration: DURATION,
      },
      (err, result) => {
        if (err) return reject(err);
        resolve(result);
      },
    );
    autocannon.track(instance, { renderProgressBar: true });
  });
}

function summarize(result) {
  return (
    `Req/Sec avg: ${result.requests.average}\n` +
    `Latency p50: ${result.latency.p50}ms\n` +
    `Latency p97.5: ${result.latency.p97_5}ms\n` +
    `Total requests: ${result.requests.total}\n` +
    `Throughput avg: ${(result.throughput.average / 1024 / 1024).toFixed(2)} MB/s`
  );
}

async function main() {
  log(`Target: ${BASE_URL}`);
  log(`Results will be saved to ${RESULTS_FILE}`);

  // -------------------------------------------------------------------
  // 1. COLD CACHE — single-request latency, right after a flush.
  // Only the first request after a flush is a genuine miss, so a
  // sustained load test can't honestly represent "cold" — one clean
  // data point is the more truthful number here.
  // -------------------------------------------------------------------
  logSection("1. Cold cache — single request latency (post-flush)");
  run("docker exec 1340bf8c19f3 redis-cli FLUSHALL");
  log("Redis flushed.");
  const cold = await singleRequestLatency(BASE_URL);
  log(
    `Cold (uncached) request: status ${cold.status}, latency ${cold.totalMs.toFixed(2)}ms`,
  );

  // -------------------------------------------------------------------
  // 2. WARM CACHE — sustained load test, cache already populated by
  // the cold request above.
  // -------------------------------------------------------------------
  logSection("2. Warm cache — sustained load (all replicas up)");
  log(`Running autocannon: ${CONNECTIONS} connections, ${DURATION}s`);
  const warmResult = await runAutocannon(BASE_URL);
  log(summarize(warmResult));

  // -------------------------------------------------------------------
  // 3. REPLICA COMPARISON — same warm-cache test, 1 replica vs 3.
  // Requires docker-compose to be running with services named app2/app3.
  // -------------------------------------------------------------------
  logSection("3a. Warm cache — 1 replica only");
  log("Stopping app2 and app3...");
  run("docker compose stop app2 app3");
  await sleep(2000);
  log("Re-warming cache just in case:");
  await singleRequestLatency(BASE_URL);
  log(
    `Running autocannon against single replica: ${CONNECTIONS} connections, ${DURATION}s`,
  );
  const oneReplicaResult = await runAutocannon(BASE_URL);
  log(summarize(oneReplicaResult));

  logSection("3b. Warm cache — 3 replicas");
  log("Restarting app2 and app3...");
  run("docker compose start app2 app3");
  await sleep(3000);
  log(
    `Running autocannon against 3 replicas: ${CONNECTIONS} connections, ${DURATION}s`,
  );
  const threeReplicaResult = await runAutocannon(BASE_URL);
  log(summarize(threeReplicaResult));

  fs.writeFileSync(RESULTS_FILE, resultsLog);
  log(`\nAll tests complete. Full results saved to ${RESULTS_FILE}`);
  log(
    "Pull the Req/Sec avg and Latency p50/p97.5 lines from each section into your README table.",
  );
}

main().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
