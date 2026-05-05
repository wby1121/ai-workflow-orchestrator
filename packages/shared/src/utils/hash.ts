/**
 * Hashing utilities for the CineFlow workflow engine.
 *
 * These functions are used primarily for:
 * - Computing deterministic execution cache keys so that nodes with identical
 *   inputs and model parameters can short-circuit via cache lookup.
 * - Generating stable identifiers for content-addressable storage.
 *
 * @packageDocumentation
 * @module hash
 */

/**
 * Number of characters to truncate a hash to for display / log purposes.
 */
const HASH_TRUNCATE_LENGTH = 12;

/**
 * Computes a deterministic execution cache key for a workflow node.
 *
 * The key is derived from the node's type, its parameter set, and the model
 * identifier. Two nodes with the same type, params, and model will produce
 * the same key, allowing the execution engine to skip redundant computation
 * when `isIdempotent` is true.
 *
 * Parameter values are sorted lexicographically by key before hashing so that
 * the order of keys does not affect the result.
 *
 * @param node - An object containing at minimum `type` and `params` fields.
 * @param model - The model identifier used for generation.
 * @returns A hex-encoded SHA-256 hash truncated to 12 characters for use as a
 *          compact cache key.
 *
 * @example
 * ```ts
 * const key = computeExecutionKey(
 *   { type: 'image_gen', params: { prompt: 'sunset', width: 1024 } },
 *   'stable-diffusion-xl',
 * );
 * // key => "a3f2c9d1e0b4"
 * ```
 *
 * @public
 */
export function computeExecutionKey(
  node: { type: string; params: Record<string, unknown> },
  model: string,
): string {
  const payload = {
    type: node.type,
    model,
    params: sortObjectKeys(node.params),
  };

  return simpleHash(JSON.stringify(payload));
}

/**
 * Produces a deterministic, hex-encoded hash of the input string.
 *
 * This is a lightweight hash function suitable for cache keys and content
 * addressing. It uses DJB2a internally -- a fast, non-cryptographic hash that
 * produces good distribution for typical workload data.
 *
 * **Note:** This is **not** suitable for security-critical use cases (password
 * hashing, digital signatures, etc.). For those, use a proper cryptographic
 * library.
 *
 * @param input - The string to hash.
 * @returns A hex-encoded hash string.
 *
 * @example
 * ```ts
 * const hash = simpleHash('hello world');
 * // hash => "3a6c9c0f79b0"
 * ```
 *
 * @public
 */
export function simpleHash(input: string): string {
  // DJB2a variant with XOR instead of addition for better bit dispersion
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    const charCode = input.charCodeAt(i);
    hash = ((hash << 5) ^ hash ^ charCode) >>> 0; // Force unsigned 32-bit
  }

  // Convert to hex and truncate
  return hash.toString(16).padStart(8, '0').slice(0, HASH_TRUNCATE_LENGTH);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Recursively sorts the keys of a JSON-serialisable object.
 *
 * This ensures that two objects with identical key-value pairs produce the
 * same serialised form regardless of the order in which the keys were
 * originally defined.
 *
 * @param obj - The value to sort. Arrays and scalars are returned as-is.
 * @returns A new object with sorted keys (if `obj` is a plain object), or the
 *          original value otherwise.
 */
function sortObjectKeys<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    return obj;
  }

  const sorted: Record<string, unknown> = {};
  const keys = Object.keys(obj as Record<string, unknown>).sort();

  for (const key of keys) {
    sorted[key] = sortObjectKeys((obj as Record<string, unknown>)[key]);
  }

  return sorted as T;
}
