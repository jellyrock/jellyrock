import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jellyrockStateHome, privateStateRoot } from './device-state-path.cjs';

const checkoutRoot = fileURLToPath(new URL('../../', import.meta.url));
const processState = Symbol.for('jellyrock.device-lock-trace');
const requestIdPattern = /^[a-f0-9]{4,8}(?::[a-f0-9]{4,16}){3}:[a-f0-9]{8}(?![\s\S])/i;
const shaPattern = /^[a-f0-9]{40}(?![\s\S])/i;
/** Git's null object id: an `updateRefs` write with it as `afterOid` deletes the ref. */
const nullOidPattern = /^0{40}(?![\s\S])/;

/** A one-way fingerprint of an object id, or null when there is no object to point at. */
function fingerprint(sha) {
  return typeof sha === 'string' && shaPattern.test(sha) && !nullOidPattern.test(sha)
    ? createHash('sha256').update(sha.toLowerCase()).digest('hex')
    : null;
}

export function lockTraceEnabled() {
  return process.env.JELLYROCK_DEVICE_LOCK_TRACE === '1' && process.env.GITHUB_ACTIONS !== 'true';
}

function classify(result) {
  if (!result) return 'transport_error';
  if (result.status !== 422) return null;
  const { message, errors } = result.json ?? {};
  if (
    message === 'Reference already exists' ||
    (Array.isArray(errors) && errors.some((error) => error?.code === 'already_exists'))
  ) {
    return 'already_exists';
  }
  return message === 'Validation Failed' ? 'validation_failed' : 'unknown';
}

function append(row) {
  const directory = privateStateRoot(
    path.join(jellyrockStateHome(), 'device-lock-trace'),
    checkoutRoot,
    { create: true },
  );
  const { O_APPEND, O_CREAT, O_NOFOLLOW, O_NONBLOCK, O_WRONLY } = fs.constants;
  const fd = fs.openSync(
    path.join(directory, 'requests.jsonl'),
    O_APPEND | O_CREAT | O_NOFOLLOW | O_NONBLOCK | O_WRONLY,
    0o600,
  );
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.mode & 0o077 || stat.nlink !== 1) {
      throw new Error('Unsafe device lock trace file');
    }
    const line = `${JSON.stringify(row)}\n`;
    if (fs.writeSync(fd, line) !== Buffer.byteLength(line)) {
      throw new Error('Incomplete device lock trace write');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function record({ operation, lockKey }, opts, startedAt, result) {
  const state = (process[processState] ??= {});
  try {
    const finishedAt = new Date().toISOString();
    // A conditional `/graphql` write names the id it expects and the id it writes.
    const refUpdate = opts.body?.variables?.input?.refUpdates?.[0];
    let sha = opts.body?.sha;
    if (operation === 'lookup') sha = result?.json?.object?.sha;
    else if (refUpdate) sha = refUpdate.afterOid;
    const requestId = result?.requestId;
    append({
      startedAt,
      finishedAt,
      traceId: (state.traceId ??= randomUUID()),
      operation,
      lockKey,
      status: Number.isInteger(result?.status) ? result.status : null,
      requestId:
        typeof requestId === 'string' && requestIdPattern.test(requestId) ? requestId : null,
      tagFingerprint: fingerprint(sha),
      expectedFingerprint: fingerprint(refUpdate?.beforeOid),
      classification: classify(result),
    });
  } catch {
    if (!state.warned) {
      state.warned = true;
      console.warn('[device-lock] could not write the private request trace');
    }
  }
}

export async function traceLockRequest(transport, pathname, opts, observation) {
  const startedAt = new Date().toISOString();
  let result;
  try {
    result = await transport(pathname, opts);
    return result;
  } finally {
    record(observation, opts, startedAt, result);
  }
}
